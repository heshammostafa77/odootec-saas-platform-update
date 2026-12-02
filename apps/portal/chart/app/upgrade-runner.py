"""Odoo upgrade transfer runner (docs/BRANCH-ODOO-VERSIONS.md, upgrade-transfer.mjs).

Runs in a Job of its own namespace with no service account. Network: DNS, the backup storage endpoint and public
addresses on Odoo's transfer ports only. It gets one-object signed URLs, never storage keys:

1. downloads one Production backup (SOURCE_URL) and checks its size and sha256;
2. checks Odoo's upgrade tool (an administrator-reviewed copy, mounted read-only) against TOOL_SHA256;
3. runs a TEST upgrade request (`test --dump ... --no-restore`) with stdin closed so any question from the tool fails
   the run instead of waiting, in a fresh TMPDIR (no saved request to resume). UPGRADE_MODE=production runs
   `production` instead; the portal sets it only when the administrator enabled production requests (off by default);
4. packs what Odoo returns (upgraded dump, filestore, upgrade report and log) as one .tar.gz and uploads it
   (RESULT_URL), then a small report (REPORT_URL).

Read from the tool's source (2026-12-01, sha256 55f2e07f...): with --dump the result lands in the dump's folder and
the final line says "downloaded as <name>"; it prints the request's secret token ("The secret token is '...'"), which
lets anyone download the result, and may print the contract number. Both are redacted from every line, and the
token is never stored. UPGRADE_SERVER_NAME and SSL_VERIFICATION are never passed to the tool.
Standard library only.
"""
import hashlib
import json
import os
import re
import shutil
import ssl
import subprocess
import sys
import tarfile
import time
import urllib.request

WORK = '/work'
TOOLS = ('ssh-keygen', 'ssh', 'rsync', 'psql')
CHUNK = 1024 * 1024
TOKEN = re.compile(r"secret token is '([^']+)'", re.I)
DOWNLOADED = re.compile(r'downloaded as (\S+)')
# The tool can print an ERROR line and still exit 0 (2026-12-01: Odoo refused the subscription code).
# Odoo's tool logs with a timestamp first ("2026-12-02 09:03:54 ERROR: Error: Error: 500 ..."; the first 20.0 test
# request on 2026-12-02 was missed because only lines starting with ERROR matched). Repeated "Error: " prefixes are dropped.
TOOL_ERROR = re.compile(r'^\s*(?:\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?\s+)?(?:ERROR|CRITICAL):\s*(?:Error:\s*)*(.+)$')


def say(message):
    print('upgrade-runner: ' + message, flush=True)


def context():
    path = os.environ.get('CA_FILE', '')
    return ssl.create_default_context(cafile=path) if path and os.path.exists(path) else ssl.create_default_context()


def download(url, path, size, digest):
    hasher, total = hashlib.sha256(), 0
    with urllib.request.urlopen(url, context=context(), timeout=120) as response, open(path, 'wb') as out:
        while True:
            chunk = response.read(CHUNK)
            if not chunk:
                break
            total += len(chunk)
            if total > size:
                raise RuntimeError('The backup is larger than its catalog entry.')
            hasher.update(chunk)
            out.write(chunk)
    if total != size or hasher.hexdigest() != digest:
        raise RuntimeError('The backup does not match its catalog entry (size or sha256).')


def upload(url, body, length, content_type):
    request = urllib.request.Request(url, data=body, method='PUT',
                                     headers={'Content-Length': str(length), 'Content-Type': content_type})
    with urllib.request.urlopen(request, context=context(), timeout=600) as response:
        if response.status not in (200, 201, 204):
            raise RuntimeError('Storage refused the upload (HTTP %d).' % response.status)


def sha256_file(path):
    hasher = hashlib.sha256()
    with open(path, 'rb') as handle:
        for chunk in iter(lambda: handle.read(CHUNK), b''):
            hasher.update(chunk)
    return hasher.hexdigest()


def redact(line, secrets):
    line = TOKEN.sub("secret token is '[redacted]'", line)
    for secret in secrets:
        if secret:
            line = line.replace(secret, '[redacted]')
    # Signed links and anything that looks like a credential in a URL stay out of the log.
    return re.sub(r'https?://\S+', '[link]', line)


def package(folder, source, named, archive):
    """Pack everything the tool added beside the input dump into one .tar.gz; returns the dump's name."""
    entries = sorted(name for name in os.listdir(folder)
                     if os.path.join(folder, name) != source and not os.path.islink(os.path.join(folder, name)))
    dump = os.path.basename(named) if named else ''
    if dump not in entries:
        candidates = [name for name in entries if name not in ('filestore', 'upgrade-report.html', 'upgrade.log')]
        dump = candidates[0] if len(candidates) == 1 else ''
    if not dump:
        raise RuntimeError('Odoo\'s tool finished without an upgraded dump beside the input.')
    with tarfile.open(archive, 'w:gz') as tar:
        for name in entries:
            tar.add(os.path.join(folder, name), arcname=name, recursive=True,
                    filter=lambda info: None if info.issym() or info.islnk() else info)
    return dump


def main():
    env = os.environ
    target, contract = env['TARGET_VERSION'], env.get('ODOO_CONTRACT', '').strip()
    mode = env.get('UPGRADE_MODE', 'test')
    report = {'status': 'failed', 'target': target, 'mode': mode, 'startedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    secrets = [contract]
    try:
        if not re.fullmatch(r'\d{1,2}\.\d', target):
            raise RuntimeError('Invalid target version.')
        if mode not in ('test', 'production'):
            raise RuntimeError('Invalid upgrade request mode.')
        if not contract:
            raise RuntimeError('The Odoo contract Secret is empty.')
        missing = [tool for tool in TOOLS if not shutil.which(tool)]
        if missing:
            raise RuntimeError('The runner image lacks ' + ', '.join(missing) + '.')
        tool = env.get('TOOL_PATH', '/tool/upgrade.py')
        if sha256_file(tool) != env['TOOL_SHA256']:
            raise RuntimeError('Odoo\'s upgrade tool does not match the reviewed checksum. Nothing was sent.')
        for name in ('in', 'home', 'tmp'):
            os.makedirs(os.path.join(WORK, name), mode=0o700, exist_ok=True)
        folder = os.path.join(WORK, 'in')
        source = os.path.join(folder, 'source.zip')
        say('downloading the Production backup')
        download(env['SOURCE_URL'], source, int(env['SOURCE_SIZE']), env['SOURCE_SHA256'])
        say('sending a ' + mode + ' upgrade request to Odoo for version ' + target)
        # No --ssh-key: the tool creates its own key pair in TMPDIR when none exists (a path given with --ssh-key
        # must already hold a key pair; the first live run on 2026-12-01 failed on that before contacting Odoo).
        command = [sys.executable, tool, mode, '--dump', source, '--target', target, '--contract', contract, '--no-restore']
        child_env = {'PATH': env.get('PATH', '/usr/local/bin:/usr/bin:/bin'), 'HOME': os.path.join(WORK, 'home'),
                     'TMPDIR': os.path.join(WORK, 'tmp'), 'LANG': 'C.UTF-8'}
        deadline = time.time() + max(600, int(env.get('TOOL_TIMEOUT_SECONDS', '19800')))
        named, tool_error = '', ''
        with subprocess.Popen(command, cwd=folder, env=child_env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, text=True, errors='replace') as process:
            for line in process.stdout:
                found = TOKEN.search(line)
                if found:
                    secrets.append(found.group(1))
                done = DOWNLOADED.search(line)
                if done:
                    named = done.group(1).strip('\'".')
                failed = TOOL_ERROR.match(line)
                if failed:
                    tool_error = redact(failed.group(1).strip(), secrets)[:300]
                print(redact(line.rstrip('\n'), secrets)[:2000], flush=True)
                if time.time() > deadline:
                    process.kill()
                    raise RuntimeError('Odoo\'s upgrade did not finish in time.')
            code = process.wait()
        if code != 0 or tool_error:
            raise RuntimeError('Odoo\'s tool reported: ' + tool_error if tool_error
                               else 'Odoo\'s tool exited with code %d. See the Job log.' % code)
        archive = os.path.join(WORK, 'upgraded.tar.gz')
        dump = package(folder, source, named, archive)
        size = os.path.getsize(archive)
        report.update({'file': dump[:200], 'size': size, 'sha256': sha256_file(archive)})
        say('uploading the upgraded database (%d bytes)' % size)
        with open(archive, 'rb') as body:
            upload(env['RESULT_URL'], body, size, 'application/gzip')
        report['status'] = 'succeeded'
        say('done')
    except Exception as error:  # report every failure, then exit non-zero
        report['error'] = redact(str(error), secrets)[:500]
        say('failed: ' + report['error'])
    report['finishedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    body = json.dumps(report).encode()
    try:
        upload(env['REPORT_URL'], body, len(body), 'application/json')
    except Exception as error:
        say('could not store the report: ' + redact(str(error), secrets)[:300])
    return 0 if report['status'] == 'succeeded' else 1


if __name__ == '__main__':
    sys.exit(main())
