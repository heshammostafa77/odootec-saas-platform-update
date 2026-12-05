#!/usr/bin/env python3
"""Per-namespace RustFS keys limited to their own prefixes in the backup bucket (security review N2).

Each namespace's `hmlab-rustfs` Secret held the RustFS admin key, which reaches every backup.
This tool gives each consumer its own RustFS user and policy limited to the prefixes it uses,
and writes that user's key into the namespace's existing `hmlab-rustfs` Secret (same name and
keys, so no chart or ObjectStore change). The admin key is not kept in the cluster.

  python3 providers/hmlab/rustfs/scoped_keys.py plan                 # show users, prefixes, Secrets
  python3 providers/hmlab/rustfs/scoped_keys.py apply <namespace>    # one namespace at a time
  python3 providers/hmlab/rustfs/scoped_keys.py check <namespace>    # what the namespace key can reach
  python3 providers/hmlab/rustfs/scoped_keys.py apply <namespace>/<secret>   # a second, narrower key in a namespace
  python3 providers/hmlab/rustfs/scoped_keys.py mirror               # read-only key for the hmlab3 copy

`mirror` creates the read-only user `hmlab3-mirror` (list and read the whole bucket, no write or
delete) and writes its key straight to hmlab3's rclone config over SSH (0600). It takes the CA from
hmlab3 too, so it needs no kubectl. hmlab3's nightly `hmlab-rustfs-copy.timer` uses that config.

`apply` saves the namespace's current Secret to --backup-dir first (0600) and never prints keys.
In a new namespace without the Secret, `apply` creates it with only the public CA and the new key.
Rollback: `kubectl apply -f <backup-dir>/<namespace>-hmlab-rustfs-<time>.json`.

The admin key lives only in the password manager (entry "HMLAB RustFS admin"). `apply` and `check`
read it from the environment for that run, and never from or into a cluster Secret:

  read -rs RUSTFS_ADMIN_ACCESS_KEY_ID; read -rs RUSTFS_ADMIN_SECRET_ACCESS_KEY
  export RUSTFS_ADMIN_ACCESS_KEY_ID RUSTFS_ADMIN_SECRET_ACCESS_KEY

The CA certificate comes from `kube-system/hmlab-rustfs` (public, same CA for every key).
Uses the RustFS admin API (/rustfs/admin/v3, plain JSON) and S3 SigV4; stdlib only.
"""
import argparse
import base64
import datetime
import hashlib
import hmac
import json
import os
import pathlib
import secrets
import ssl
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

ENDPOINT = '10.0.0.54:9000'
REGION = 'us-east-1'
BUCKET = 'hmlab-postgres'
SECRET = 'hmlab-rustfs'
ADMIN_ENV = ('RUSTFS_ADMIN_ACCESS_KEY_ID', 'RUSTFS_ADMIN_SECRET_ACCESS_KEY')
CA_SECRET = ('kube-system', SECRET)

# target -> (RustFS user, prefixes it may read, write and delete under). A target is a namespace (its hmlab-rustfs
# Secret) or <namespace>/<secret> for a second Secret with its own narrower key in the same namespace.
SCOPES = {
    'demos-engine': ('hmlab-demos-engine', ['demos-engine/']),
    'odootec-demos': ('hmlab-odootec-demos', ['odootec-demos/']),
    # The shared demo database's Barman archive (providers/hmlab/manifests/demos/shared-database.yaml).
    'demos-projects': ('hmlab-demos-projects', ['demos-shared-db/']),
    'odootec-store': ('hmlab-odootec-store', ['odootec-store-db/']),
    'odootec-billing': ('hmlab-odootec-billing', ['odootec-billing-db/']),
    'kube-system': ('hmlab-etcd-snapshot', ['hmlab-etcd/']),
    # Tenant backup, update, restore and import Jobs. All tenants share these prefixes until the
    # portal issues per-project keys (follow-up); the key no longer reaches platform, Store or etcd.
    'hmlab-projects': ('hmlab-project-backups', ['portal-project-backups/', 'portal-project-backups-imports/']),
    # The shared SaaS servers' Barman archive (providers/hmlab/manifests/saas/shared-databases.yaml). Their Clusters live in
    # hmlab-projects next to the clients, so they get their own Secret that reaches only their prefix, not tenant backups.
    'hmlab-projects/saas-shared-db-rustfs': ('hmlab-saas-shared-db', ['saas-shared-db/']),
    # One Secret serves both the platform-db Barman archive and the portal's project backups.
    'hmlab-platform': ('hmlab-platform', ['platform-db/', 'portal-project-backups/', 'portal-project-backups-imports/']),
}


def policy(prefixes):
    """S3 policy: read, write and delete only under the given prefixes.

    Listing is bucket-wide: RustFS evaluates Barman's HeadBucket check as s3:ListBucket without a
    prefix, and Barman fails on 403. The key can therefore see object names and sizes everywhere,
    but not read, write or delete outside its prefixes (owner decision 2026-11-21)."""
    return {'Version': '2012-10-17', 'Statement': [
        {'Effect': 'Allow', 'Action': ['s3:GetBucketLocation', 's3:ListBucket', 's3:ListBucketMultipartUploads'],
         'Resource': [f'arn:aws:s3:::{BUCKET}']},
        {'Effect': 'Allow', 'Action': ['s3:GetObject', 's3:PutObject', 's3:DeleteObject', 's3:AbortMultipartUpload',
                                       's3:ListMultipartUploadParts'],
         'Resource': [f'arn:aws:s3:::{BUCKET}/{p}*' for p in prefixes]}]}


MIRROR_USER = 'hmlab3-mirror'
MIRROR_HOST = 'hmlab3'
MIRROR_CA = '/etc/hmlab/rustfs-ca.crt'
MIRROR_CONF = '/root/.config/rclone/rclone.conf'


def mirror_policy():
    """S3 policy for the off-host copy: list and read everything in the bucket, nothing else."""
    return {'Version': '2012-10-17', 'Statement': [
        {'Effect': 'Allow', 'Action': ['s3:GetBucketLocation', 's3:ListBucket'], 'Resource': [f'arn:aws:s3:::{BUCKET}']},
        {'Effect': 'Allow', 'Action': ['s3:GetObject'], 'Resource': [f'arn:aws:s3:::{BUCKET}/*']}]}


def kubectl(*args, data=None):
    return subprocess.run(['kubectl', *args], input=data, capture_output=True, text=True, check=True).stdout


def target(name):
    """(namespace, Secret name) of a SCOPES key: 'ns' is ns/hmlab-rustfs, 'ns/secret' names its own Secret."""
    namespace, _, secret = name.partition('/')
    return namespace, secret or SECRET


def existing_secret(namespace, name=SECRET):
    """The namespace's Secret, or None when it does not exist yet (a new namespace or a new Secret)."""
    result = subprocess.run(['kubectl', 'get', 'secret', '-n', namespace, name, '-o', 'json'], capture_output=True, text=True)
    if result.returncode == 0:
        return json.loads(result.stdout)
    if 'NotFound' in result.stderr:
        return None
    raise SystemExit(f'kubectl get secret {namespace}/{name} failed: {result.stderr.strip()[:200]}')


def secret_data(namespace, name):
    return {k: base64.b64decode(v).decode() for k, v in json.loads(kubectl('get', 'secret', '-n', namespace, name, '-o', 'json'))['data'].items()}


class S3:
    def __init__(self, access, secret_key, ca_pem):
        self.access, self.secret_key = access, secret_key
        ca = tempfile.NamedTemporaryFile('w', delete=False, suffix='.crt')
        ca.write(ca_pem)
        ca.close()
        self.context = ssl.create_default_context(cafile=ca.name)
        self.context.check_hostname = False  # RustFS is addressed by IP; the CA pins the server.
        os.unlink(ca.name)

    def call(self, method, path, query='', body=b''):
        now = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        digest = hashlib.sha256(body).hexdigest()
        headers = {'host': ENDPOINT, 'x-amz-date': now, 'x-amz-content-sha256': digest}
        canonical_query = '&'.join(sorted(f"{urllib.parse.quote(k, safe='-_.~')}={urllib.parse.quote(v, safe='-_.~')}"
                                          for k, v in urllib.parse.parse_qsl(query, keep_blank_values=True)))
        signed = ';'.join(sorted(headers))
        request = '\n'.join([method, urllib.parse.quote(path), canonical_query,
                             ''.join(f'{k}:{headers[k]}\n' for k in sorted(headers)), signed, digest])
        scope = f'{now[:8]}/{REGION}/s3/aws4_request'
        key = ('AWS4' + self.secret_key).encode()
        for part in (now[:8], REGION, 's3', 'aws4_request'):
            key = hmac.new(key, part.encode(), hashlib.sha256).digest()
        signature = hmac.new(key, '\n'.join(['AWS4-HMAC-SHA256', now, scope, hashlib.sha256(request.encode()).hexdigest()]).encode(),
                             hashlib.sha256).hexdigest()
        headers['authorization'] = f'AWS4-HMAC-SHA256 Credential={self.access}/{scope}, SignedHeaders={signed}, Signature={signature}'
        url = f'https://{ENDPOINT}{urllib.parse.quote(path)}' + ('?' + canonical_query if canonical_query else '')
        req = urllib.request.Request(url, data=body if method in ('PUT', 'POST') else None, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, context=self.context, timeout=60) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as error:
            return error.code, error.read()


def admin_client(environ=None, ca_pem=None):
    """Admin client from the environment (security review N2: the admin key is kept off the cluster)."""
    environ = os.environ if environ is None else environ
    access, secret_key = (environ.get(name, '').strip() for name in ADMIN_ENV)
    if not access or not secret_key:
        raise SystemExit('Set ' + ' and '.join(ADMIN_ENV) + ' from the password manager entry "HMLAB RustFS admin"')
    ca_pem = ca_pem or secret_data(*CA_SECRET)['ca.crt']
    client = S3(access, secret_key, ca_pem)
    if client.call('GET', '/rustfs/admin/v3/list-users')[0] != 200:
        raise SystemExit('The key in ' + ADMIN_ENV[0] + ' is not a working RustFS admin key')
    return client, ca_pem


def checks(prefixes):
    """(label, method, path, query, body, expect_allowed) probes for a scoped key."""
    own = prefixes[0]
    other = 'hmlab-etcd/' if own != 'hmlab-etcd/' else 'platform-db/'
    # A missing key answers 404 when reading is allowed and 403 when it is denied.
    return [('list own prefix', 'GET', f'/{BUCKET}', f'list-type=2&prefix={own}&max-keys=1', b'', True),
            ('bucket location', 'GET', f'/{BUCKET}', 'location=', b'', True),
            # Barman checks the bucket with HeadBucket before every archive and fails on 403.
            ('head bucket', 'HEAD', f'/{BUCKET}', '', b'', True),
            (f'read {other}', 'GET', f'/{BUCKET}/{other}scoped-key-check', '', b'', False),
            (f'write {other}', 'PUT', f'/{BUCKET}/{other}scoped-key-check', '', b'x', False),
            (f'delete {other}', 'DELETE', f'/{BUCKET}/{other}scoped-key-check', '', b'', False),
            ('read bucket versioning', 'GET', f'/{BUCKET}', 'versioning=', b'', False),
            ('admin API', 'GET', '/rustfs/admin/v3/list-users', '', b'', False)]


def run_checks(client, prefixes):
    failed = 0
    for label, method, path, query, body, allowed in checks(prefixes):
        status, _ = client.call(method, path, query, body)
        good = (status in (200, 204)) == allowed if allowed else status == 403
        failed += not good
        print(f'  {label:28s} {"allowed" if status in (200, 204) else f"denied ({status})" if status == 403 else f"status {status}":14s} {"ok" if good else "UNEXPECTED"}')
    return failed


def apply(scope, backup_dir):
    user, prefixes = SCOPES[scope]
    namespace, SECRET = target(scope)  # noqa: N806 (the Secret this scope writes)
    admin, ca = admin_client()
    current = existing_secret(namespace, SECRET)
    if current is None:
        # New namespace: start from the public CA only, never from another namespace's key.
        ca_pem = json.loads(kubectl('get', 'secret', '-n', CA_SECRET[0], CA_SECRET[1], '-o', 'json'))['data']['ca.crt']
        current = {'type': 'Opaque', 'data': {'ca.crt': ca_pem}, 'metadata': {}}
    clean = {'apiVersion': 'v1', 'kind': 'Secret', 'type': current.get('type', 'Opaque'), 'data': current['data'],
             'metadata': {'name': SECRET, 'namespace': namespace, 'labels': current['metadata'].get('labels', {})}}
    if 'ACCESS_KEY_ID' in current['data']:
        stamp = datetime.datetime.now(datetime.timezone.utc).strftime('%Y%m%dT%H%M%SZ')
        backup = pathlib.Path(backup_dir) / f'{namespace}-{SECRET}-{stamp}.json'
        backup.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(backup.parent, 0o700)  # the Secret copies are 0600; keep their names private too
        fd = os.open(backup, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, 'w') as handle:
            json.dump(clean, handle)
        print(f'Saved the current Secret to {backup}')
    else:
        print(f'{namespace}/{SECRET} has no key yet; it will be created with the CA from {"/".join(CA_SECRET)}')
    key = secrets.token_urlsafe(30)
    for step, (method, path, query, body) in {
            'policy': ('PUT', '/rustfs/admin/v3/add-canned-policy', 'name=' + user, json.dumps(policy(prefixes)).encode()),
            'user': ('PUT', '/rustfs/admin/v3/add-user', 'accessKey=' + user, json.dumps({'secretKey': key, 'status': 'enabled'}).encode()),
            'attach': ('PUT', '/rustfs/admin/v3/set-user-or-group-policy', f'policyName={user}&userOrGroup={user}&isGroup=false', b'')}.items():
        status, response = admin.call(method, path, query, body)
        if status != 200:
            raise SystemExit(f'RustFS {step} for {user} returned {status}: {response[:200]!r}')
    scoped = S3(user, key, ca)
    print(f'Checks for {user} ({", ".join(prefixes)}) before the Secret changes:')
    if run_checks(scoped, prefixes):
        raise SystemExit('Scoped key checks failed; the Secret was NOT changed')
    data = {**{k: v for k, v in current['data'].items()},
            'ACCESS_KEY_ID': base64.b64encode(user.encode()).decode(),
            'ACCESS_SECRET_KEY': base64.b64encode(key.encode()).decode()}
    labels = {**current['metadata'].get('labels', {}), 'hmlab.io/rustfs-user': user}
    manifest = {**clean, 'data': data, 'metadata': {**clean['metadata'], 'labels': labels}}
    kubectl('apply', '-f', '-', data=json.dumps(manifest))
    print(f'{namespace}/{SECRET} now holds the {user} key')


def check(scope):
    _, prefixes = SCOPES[scope]
    namespace, SECRET = target(scope)  # noqa: N806
    data = secret_data(namespace, SECRET)
    print(f'{namespace}/{SECRET} key {data["ACCESS_KEY_ID"][:20]}:')
    if run_checks(S3(data['ACCESS_KEY_ID'], data['ACCESS_SECRET_KEY'], data['ca.crt']), prefixes):
        raise SystemExit(1)


def mirror():
    ca_pem = subprocess.run(['ssh', '-o', 'BatchMode=yes', MIRROR_HOST, 'cat', MIRROR_CA],
                            capture_output=True, text=True, check=True).stdout
    admin, ca = admin_client(ca_pem=ca_pem)
    key = secrets.token_urlsafe(30)
    for step, (method, path, query, body) in {
            'policy': ('PUT', '/rustfs/admin/v3/add-canned-policy', 'name=' + MIRROR_USER, json.dumps(mirror_policy()).encode()),
            'user': ('PUT', '/rustfs/admin/v3/add-user', 'accessKey=' + MIRROR_USER, json.dumps({'secretKey': key, 'status': 'enabled'}).encode()),
            'attach': ('PUT', '/rustfs/admin/v3/set-user-or-group-policy', f'policyName={MIRROR_USER}&userOrGroup={MIRROR_USER}&isGroup=false', b'')}.items():
        status, response = admin.call(method, path, query, body)
        if status != 200:
            raise SystemExit(f'RustFS {step} for {MIRROR_USER} returned {status}: {response[:200]!r}')
    scoped = S3(MIRROR_USER, key, ca)
    status, listing = scoped.call('GET', f'/{BUCKET}', 'list-type=2&max-keys=1')
    sample = listing.decode(errors='replace').split('<Key>')[1].split('</Key>')[0] if b'<Key>' in listing else None
    probes = [('list bucket', status, True)]
    if sample:
        probes.append(('read an object', scoped.call('GET', f'/{BUCKET}/{sample}')[0], True))
    probes += [('write', scoped.call('PUT', f'/{BUCKET}/hmlab-etcd/mirror-key-check', '', b'x')[0], False),
               ('delete', scoped.call('DELETE', f'/{BUCKET}/hmlab-etcd/mirror-key-check')[0], False),
               ('admin API', scoped.call('GET', '/rustfs/admin/v3/list-users')[0], False)]
    failed = 0
    print(f'Checks for {MIRROR_USER} before hmlab3 gets the key:')
    for label, code, allowed in probes:
        good = code == 200 if allowed else code == 403
        failed += not good
        print(f'  {label:16s} {code:4d} {"ok" if good else "UNEXPECTED"}')
    if failed:
        raise SystemExit('Mirror key checks failed; hmlab3 was NOT changed')
    conf = (f'[rustfs]\ntype = s3\nprovider = Other\nendpoint = https://{ENDPOINT}\nacl = private\n'
            f'no_check_bucket = true\naccess_key_id = {MIRROR_USER}\nsecret_access_key = {key}\n')
    subprocess.run(['ssh', '-o', 'BatchMode=yes', MIRROR_HOST,
                    f'umask 077; install -d -m 700 {os.path.dirname(MIRROR_CONF)}; cat > {MIRROR_CONF}'],
                   input=conf, text=True, check=True)
    print(f'{MIRROR_HOST}:{MIRROR_CONF} now holds the {MIRROR_USER} key (0600)')


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('command', choices=['plan', 'apply', 'check', 'mirror'])
    parser.add_argument('namespace', nargs='?')
    parser.add_argument('--backup-dir', default=os.path.expanduser('~/.hmlab/rustfs-secret-backups'))
    args = parser.parse_args()
    if args.command == 'plan':
        for namespace, (user, prefixes) in SCOPES.items():
            print(f'{namespace:38s} {user:24s} {", ".join(prefixes)}')
        return
    if args.command == 'mirror':
        return mirror()
    if args.namespace not in SCOPES:
        raise SystemExit('Choose one of: ' + ', '.join(SCOPES))
    (apply if args.command == 'apply' else check)(*( [args.namespace, args.backup_dir] if args.command == 'apply' else [args.namespace]))


if __name__ == '__main__':
    main()
