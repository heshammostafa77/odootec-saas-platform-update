#!/usr/bin/env python3
"""Publish an Odoo release image with /entrypoint.sh replaced, as one added layer.

The base image (its Odoo, Enterprise and platform modules) is reused byte for byte; only
/entrypoint.sh changes. Used for the Odoo 18 release image, whose upstream entrypoint always
passes --db_password (security review N3, docs/TENANT-POD-HARDENING.md).

  python3 images/odoo-entrypoint/append_layer.py \
      --image registry.dev.odootec.com/odoo-platform@sha256:<base> \
      --entrypoint images/odoo-entrypoint/entrypoint-18.sh --tag 18-enterprise-n3-<sha> \
      --auth <dockerconfigjson file>      # add --dry-run to build and print digests only

Registry credentials are read from a dockerconfigjson file and never printed. Only Docker v2
and OCI single-platform manifests are supported. The layer is deterministic (fixed mtime,
root:root, 0755), so the same base and entrypoint always give the same digest.
"""
import argparse
import base64
import gzip
import hashlib
import io
import json
import pathlib
import ssl
import tarfile
import urllib.error
import urllib.parse
import urllib.request

MANIFESTS = ('application/vnd.docker.distribution.manifest.v2+json', 'application/vnd.oci.image.manifest.v1+json')
LAYER_TYPES = {MANIFESTS[0]: 'application/vnd.docker.image.rootfs.diff.tar.gzip',
               MANIFESTS[1]: 'application/vnd.oci.image.layer.v1.tar+gzip'}


def entrypoint_layer(script: bytes):
    """Returns (gzip bytes, uncompressed tar bytes) holding only entrypoint.sh."""
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.PAX_FORMAT) as tar:
        info = tarfile.TarInfo('entrypoint.sh')
        info.size, info.mode, info.mtime, info.uid, info.gid = len(script), 0o755, 0, 0, 0
        tar.addfile(info, io.BytesIO(script))
    compressed = io.BytesIO()
    with gzip.GzipFile(fileobj=compressed, mode='wb', mtime=0) as stream:
        stream.write(raw.getvalue())
    return compressed.getvalue(), raw.getvalue()


def sha(data: bytes):
    return 'sha256:' + hashlib.sha256(data).hexdigest()


def new_image(manifest: dict, config: dict, script: bytes, label: dict):
    """Returns (manifest, config bytes, layer bytes) for the base plus the entrypoint layer."""
    if manifest.get('mediaType') not in MANIFESTS:
        raise ValueError('Unsupported manifest type ' + str(manifest.get('mediaType')))
    layer, tar = entrypoint_layer(script)
    config = json.loads(json.dumps(config))
    if config['config'].get('Entrypoint') != ['/entrypoint.sh']:
        raise ValueError('Base image entrypoint is not /entrypoint.sh')
    config['rootfs']['diff_ids'].append(sha(tar))
    config.setdefault('history', []).append({'created': '1970-01-01T00:00:00Z',
        'created_by': 'append_layer.py: /entrypoint.sh without --db_password when PGPASSWORD is set'})
    config['config']['Labels'] = {**(config['config'].get('Labels') or {}), **label}
    config_bytes = json.dumps(config, separators=(',', ':'), sort_keys=True).encode()
    manifest = json.loads(json.dumps(manifest))
    manifest['config'] = {**manifest['config'], 'digest': sha(config_bytes), 'size': len(config_bytes)}
    manifest['layers'].append({'mediaType': LAYER_TYPES[manifest['mediaType']], 'digest': sha(layer), 'size': len(layer)})
    return manifest, config_bytes, layer


class Registry:
    def __init__(self, host, auth_file):
        self.base = 'https://' + host
        auths = json.loads(pathlib.Path(auth_file).read_text()).get('auths', {})
        entry = auths.get(host) or auths.get('https://' + host)
        if not entry:
            raise SystemExit('No credentials for ' + host + ' in the auth file')
        token = entry.get('auth') or base64.b64encode((entry['username'] + ':' + entry['password']).encode()).decode()
        self.header = 'Basic ' + token
        self.context = ssl.create_default_context()

    def call(self, method, path, data=None, headers=None, absolute=False):
        request = urllib.request.Request(path if absolute else self.base + path, data=data, method=method,
                                         headers={'Authorization': self.header, **(headers or {})})
        try:
            with urllib.request.urlopen(request, context=self.context, timeout=120) as response:
                return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
        except urllib.error.HTTPError as error:
            return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()

    def get(self, path, accept=None):
        status, headers, body = self.call('GET', path, headers={'Accept': accept} if accept else None)
        if status != 200:
            raise SystemExit(f'GET {path} returned {status}')
        return headers, body

    def has_blob(self, repository, digest):
        return self.call('HEAD', f'/v2/{repository}/blobs/{digest}')[0] == 200

    def push_blob(self, repository, data):
        digest = sha(data)
        if self.has_blob(repository, digest):
            return digest
        status, headers, _ = self.call('POST', f'/v2/{repository}/blobs/uploads/', data=b'')
        if status != 202:
            raise SystemExit(f'Blob upload start returned {status}')
        location = urllib.parse.urljoin(self.base, headers['location'])
        location += ('&' if '?' in location else '?') + 'digest=' + urllib.parse.quote(digest)
        status, _, _ = self.call('PUT', location, data=data, absolute=True,
                                 headers={'Content-Type': 'application/octet-stream', 'Content-Length': str(len(data))})
        if status != 201:
            raise SystemExit(f'Blob upload returned {status}')
        return digest


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--image', required=True, help='base image, host/repository@sha256:digest')
    parser.add_argument('--entrypoint', required=True, type=pathlib.Path)
    parser.add_argument('--tag', required=True)
    parser.add_argument('--auth', required=True, help='dockerconfigjson file with registry credentials')
    parser.add_argument('--dry-run', action='store_true')
    args = parser.parse_args()
    host, _, rest = args.image.partition('/')
    repository, _, base_digest = rest.partition('@')
    if not base_digest.startswith('sha256:'):
        raise SystemExit('--image must be pinned by digest')
    registry = Registry(host, args.auth)
    _, body = registry.get(f'/v2/{repository}/manifests/{base_digest}', accept=','.join(MANIFESTS))
    if sha(body) != base_digest:
        raise SystemExit('Base manifest digest mismatch')
    manifest = json.loads(body)
    _, config = registry.get(f'/v2/{repository}/blobs/{manifest["config"]["digest"]}')
    script = args.entrypoint.read_bytes()
    label = {'io.hmlab.entrypoint.base': base_digest, 'io.hmlab.entrypoint.sha256': hashlib.sha256(script).hexdigest()}
    manifest, config_bytes, layer = new_image(manifest, json.loads(config), script, label)
    manifest_bytes = json.dumps(manifest, separators=(',', ':')).encode()
    print('layer', sha(layer), 'config', sha(config_bytes), 'manifest', sha(manifest_bytes))
    if args.dry_run:
        return
    for blob in (layer, config_bytes):
        registry.push_blob(repository, blob)
    status, headers, _ = registry.call('PUT', f'/v2/{repository}/manifests/{args.tag}', data=manifest_bytes,
                                       headers={'Content-Type': manifest['mediaType']})
    if status != 201:
        raise SystemExit(f'Manifest upload returned {status}')
    published = headers.get('docker-content-digest')
    if published != sha(manifest_bytes):
        raise SystemExit(f'Registry reported {published}, expected {sha(manifest_bytes)}')
    print(f'published {host}/{repository}@{published} (tag {args.tag})')


if __name__ == '__main__':
    main()
