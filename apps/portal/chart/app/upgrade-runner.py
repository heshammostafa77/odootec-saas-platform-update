"""Odoo upgrade transfer runner (docs/BRANCH-ODOO-VERSIONS.md, upgrade-transfer.mjs).

Runs in a Job of its own namespace with no service account. Network: DNS, the backup storage endpoint and Odoo's
upgrade hosts only. It gets one-object signed URLs, never storage keys:

1. downloads one Production backup (SOURCE_URL) and checks its size and sha256;
2. checks Odoo's upgrade tool (an administrator-reviewed copy, mounted read-only) against TOOL_SHA256;
3. runs a TEST upgrade request (`test --dump ... --no-restore`), never `production`, with stdin closed so any
   question from the tool fails the run instead of waiting;
4. uploads the upgraded dump (RESULT_URL) and a small report (REPORT_URL).

The contract number is never printed: every line of the tool's output is redacted before it reaches the pod log.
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
import time
import urllib.request

WORK = '/work'
TOOLS = ('ssh-keygen', 'ssh', 'rsync', 'psql', 'createdb', 'pg_restore', 'pg_dump')
DUMP = re.compile(r'\.(zip|dump|sql|sql\.gz|gz)$')
CHUNK = 1024 * 1024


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
    for secret in secrets:
        if secret:
            line = line.replace(secret, '[redacted]')
    # Signed links and anything that looks like a credential in a URL stay out of the log.
    return re.sub(r'https?://\S+', '[link]', line)


def request_id(out_dir):
    path = os.path.join(out_dir, 'upgrade.log')
    try:
        with open(path, encoding='utf-8', errors='replace') as handle:
            text = handle.read(2 * 1024 * 1024)
    except OSError:
        return ''
    found = re.findall(r'token[^A-Za-z0-9]{1,5}([A-Za-z0-9_-]{8,128})', text, re.I)
    return found[-1] if found else ''


def result_file(out_dir, source):
    files = []
    for name in os.listdir(out_dir):
        path = os.path.join(out_dir, name)
        if os.path.isfile(path) and not os.path.islink(path) and path != source and DUMP.search(name):
            files.append((os.path.getsize(path), path))
    if not files:
        raise RuntimeError('Odoo\'s tool finished without an upgraded dump in its working folder.')
    return max(files)[1]


def main():
    env = os.environ
    target, contract = env['TARGET_VERSION'], env.get('ODOO_CONTRACT', '').strip()
    report = {'status': 'failed', 'target': target, 'mode': 'test', 'startedAt': time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())}
    try:
        if not re.fullmatch(r'\d{1,2}\.\d', target):
            raise RuntimeError('Invalid target version.')
        if not contract:
            raise RuntimeError('The Odoo contract Secret is empty.')
        missing = [tool for tool in TOOLS if not shutil.which(tool)]
        if missing:
            raise RuntimeError('The runner image lacks ' + ', '.join(missing) + '.')
        tool = env.get('TOOL_PATH', '/tool/upgrade.py')
        if sha256_file(tool) != env['TOOL_SHA256']:
            raise RuntimeError('Odoo\'s upgrade tool does not match the reviewed checksum. Nothing was sent.')
        for name in ('in', 'out', 'home', 'tmp', 'ssh'):
            os.makedirs(os.path.join(WORK, name), mode=0o700, exist_ok=True)
        source = os.path.join(WORK, 'in', 'source.zip')
        say('downloading the Production backup')
        download(env['SOURCE_URL'], source, int(env['SOURCE_SIZE']), env['SOURCE_SHA256'])
        say('sending a test upgrade request to Odoo for version ' + target)
        out_dir = os.path.join(WORK, 'out')
        command = [sys.executable, tool, 'test', '--dump', source, '--target', target, '--contract', contract,
                   '--no-restore', '--ssh-key', os.path.join(WORK, 'ssh', 'upgrade_key')]
        child_env = {'PATH': env.get('PATH', '/usr/local/bin:/usr/bin:/bin'), 'HOME': os.path.join(WORK, 'home'),
                     'TMPDIR': os.path.join(WORK, 'tmp'), 'LANG': 'C.UTF-8'}
        deadline = time.time() + max(600, int(env.get('TOOL_TIMEOUT_SECONDS', '19800')))
        with subprocess.Popen(command, cwd=out_dir, env=child_env, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE,
                              stderr=subprocess.STDOUT, text=True, errors='replace') as process:
            for line in process.stdout:
                print(redact(line.rstrip('\n'), [contract])[:2000], flush=True)
                if time.time() > deadline:
                    process.kill()
                    raise RuntimeError('Odoo\'s upgrade did not finish in time.')
            code = process.wait()
        report['requestId'] = request_id(out_dir)
        if code != 0:
            raise RuntimeError('Odoo\'s tool exited with code %d. See the Job log.' % code)
        result = result_file(out_dir, source)
        size = os.path.getsize(result)
        report.update({'file': os.path.basename(result)[:200], 'size': size, 'sha256': sha256_file(result)})
        say('uploading the upgraded dump (%d bytes)' % size)
        with open(result, 'rb') as body:
            upload(env['RESULT_URL'], body, size, 'application/octet-stream')
        report['status'] = 'succeeded'
        say('done')
    except Exception as error:  # report every failure, then exit non-zero
        report['error'] = redact(str(error), [contract])[:500]
        say('failed: ' + report['error'])
    report['finishedAt'] = time.strftime('%Y-%m-%dT%H:%M:%SZ', time.gmtime())
    body = json.dumps(report).encode()
    try:
        upload(env['REPORT_URL'], body, len(body), 'application/json')
    except Exception as error:
        say('could not store the report: ' + redact(str(error), [contract])[:300])
    return 0 if report['status'] == 'succeeded' else 1


if __name__ == '__main__':
    sys.exit(main())
