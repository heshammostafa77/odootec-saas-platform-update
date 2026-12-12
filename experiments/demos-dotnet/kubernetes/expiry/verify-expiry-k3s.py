#!/usr/bin/env python3
"""Run in the disposable VM after deploy-offline. Leave the control intact."""
import base64
import contextlib
import datetime as dt
import http.client
import json
import re
import selectors
import signal
import socket
import subprocess
import sys
import time
import uuid

HOST = 'demos-dotnet-pilot'
KUBE = ['/usr/local/bin/k3s', 'kubectl', '--kubeconfig=/etc/rancher/k3s/k3s.yaml',
        '--namespace=demos-expiry']
WORKER = 'deployment/demos-worker'
BASE = '/api/pilot/demos'
POLICY = {'expiresAfterSeconds': 5, 'graceSeconds': 30}


class CheckError(Exception):
    pass


def check(ok, reason):
    if not ok:
        raise CheckError(reason)


def log(key, value):
    print('EXPIRY_VM_' + key + '=' + str(value), flush=True)


def kube(*args):
    proc = subprocess.run(KUBE + list(args), capture_output=True, timeout=15)
    check(proc.returncode == 0, 'kubectl ' + ' '.join(args[:2]))
    return proc.stdout.decode().strip()


def wait(name, predicate, timeout=90, interval=0.25):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        result = predicate()
        if result:
            return result
        time.sleep(interval)
    raise CheckError('timeout ' + name)


@contextlib.contextmanager
def forward(service):
    # Let kubectl allocate the port and report its own successful bind.
    proc = subprocess.Popen(KUBE + ['port-forward', '--address=127.0.0.1',
                            'service/' + service, ':8080'], stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, start_new_session=True)
    try:
        with selectors.DefaultSelector() as selector:
            selector.register(proc.stdout, selectors.EVENT_READ)
            check(selector.select(25), 'forward timeout ' + service)
            match = re.fullmatch(rb'Forwarding from 127\.0\.0\.1:(\d+) -> 8080',
                                 proc.stdout.readline().strip())
            check(match, 'forward failed ' + service)
        yield int(match[1])
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()
            proc.wait()
        proc.stdout.close()


def request(port, path, status=200, body=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['Authorization'] = 'Bearer ' + token
    with contextlib.closing(http.client.HTTPConnection('127.0.0.1', port, timeout=6)) as conn:
        conn.request('GET' if body is None else 'POST', path,
                     None if body is None else json.dumps(body), headers)
        response = conn.getresponse()
        check(response.status == status, path + ' HTTP ' + str(response.status))
        raw = response.read()
        if raw and status < 300 and path != '/healthz':
            return json.loads(raw)


def pods(app):
    return json.loads(kube('get', 'pods', '-l', 'app=' + app, '-o', 'json'))['items']


def ready_uid(app):
    items = pods(app)
    if len(items) == 1 and not items[0]['metadata'].get('deletionTimestamp'):
        pod = items[0]
        if any(c['type'] == 'Ready' and c['status'] == 'True'
               for c in pod['status'].get('conditions', [])):
            return pod['metadata']['uid']


def restore():
    for attempt in range(3):
        try:
            kube('scale', WORKER, '--replicas=1')
            log('WORKER_REPLICAS_REQUESTED', 1)
            return
        except (CheckError, subprocess.SubprocessError, OSError):
            time.sleep(1)
    raise CheckError('worker restoration failed')


def timestamp(value):
    # Older Python versions require exactly three or six fractional digits.
    value = re.sub(r'\.(\d+)', lambda m: '.' + m[1][:6].ljust(6, '0'), value)
    return dt.datetime.fromisoformat(value.replace('Z', '+00:00'))


def verify(api, engine, token):
    def get(path, status=200, body=None):
        return request(api, path, status, body)

    def stats(key):
        return request(engine, '/__expiry/' + key, token=token)

    def intact(key, status):
        obj = stats(key)
        check(obj['status'] == status and obj['database'] and obj['filestore']
              and obj['deletes'] == obj['removeCalls'] == 0, 'fixture integrity ' + key)
        return obj

    def phase(name):
        def current():
            state = get(expiry)
            check(state['phase'] != 'failed', 'failed expiry')
            return state if state['phase'] == name else None
        return wait(name, current)

    get('/healthz')
    request(engine, '/healthz')
    target, control = str(uuid.uuid4()), str(uuid.uuid4())
    path, other = BASE + '/' + target, BASE + '/' + control
    expiry = path + '/expiry'
    log('TARGET', target)
    log('CONTROL', control)
    get(BASE, 400, {'id': str(uuid.uuid4()), 'label': 'ordinary',
                    'template': 'demo:odoo@' + 'b' * 40})
    for key, label in [(target, 'target'), (control, 'control')]:
        get(BASE, 202, {'id': key, 'label': 'expiry-' + label + '-' + key[:8],
                        'template': 'demo:expiry-pilot@' + 'a' * 40})
    wait('ready', lambda: get(path)['status'] == get(other)['status'] == 'ready')
    intact(target, 'ready')
    intact(control, 'ready')
    get(other + '/expiry', 404)
    get(path + '/lifecycle', 409, {'action': 'suspend', 'requestId': str(uuid.uuid4())})
    log('FIXTURES', 'both-ready-with-database-and-filestore')
    initial = get(expiry, 202, POLICY)
    replay = get(expiry, 202, POLICY)
    get(expiry, 409, dict(POLICY, graceSeconds=31))
    check(initial['phase'] == 'waiting' and
          initial['expiresAt'] == replay['expiresAt'] == get(expiry)['expiresAt'], 'immutable schedule')
    intact(target, 'ready')
    log('IMMUTABLE_EXPIRES_AT', initial['expiresAt'])
    suspended = phase('suspended')
    start = timestamp(suspended['suspendedAt'])
    deadline = timestamp(suspended['deleteAfter'])
    check(start >= timestamp(initial['expiresAt']) and
          deadline - start == dt.timedelta(seconds=POLICY['graceSeconds'])
          and get(path)['status'] == 'suspended', 'grace deadline')
    log('SUSPENDED_AT', suspended['suspendedAt'])
    log('DELETE_AFTER', suspended['deleteAfter'])
    old = ready_uid('demos-worker')
    check(old and kube('get', WORKER, '-o', 'jsonpath={.spec.replicas}') == '1', 'worker baseline')
    log('OLD_WORKER_UID', old)
    try:
        kube('scale', WORKER, '--current-replicas=1', '--replicas=0')
        wait('worker stopped', lambda: not pods('demos-worker'), 20, 0.5)
        grace = intact(target, 'suspended')
        check(grace['suspendCalls'] >= 2, 'lost suspend acknowledgement')
        log('GRACE', 'worker-stopped-both-files-retained')
    finally:
        mask = signal.pthread_sigmask(signal.SIG_BLOCK, {signal.SIGHUP, signal.SIGINT, signal.SIGTERM})
        try:
            restore()
        finally:
            signal.pthread_sigmask(signal.SIG_SETMASK, mask)
    new = wait('worker ready', lambda: ready_uid('demos-worker'), 60, 0.5)
    check(new != old and dt.datetime.now(dt.timezone.utc) < deadline, 'replacement during grace')
    log('NEW_WORKER_UID', new)
    intact(target, 'suspended')
    phase('confirming-removal')
    false = stats(target)
    check(false['removeCalls'] == 1 and false['deletes'] == 0 and
          false['database'] and false['filestore'], 'false 404')
    log('FALSE_404', 'both-files-retained')
    deleted = phase('deleted')
    check(timestamp(deleted['deletedAt']) >= deadline and get(path)['status'] == 'deleted',
          'premature deletion')
    cleaned = stats(target)
    check(timestamp(cleaned['firstRemoveAt']) >= deadline and cleaned['status'] == 'deleted'
          and cleaned['deletes'] == 1 and cleaned['removeCalls'] >= 3 and cleaned['absentReads'] >= 2
          and not cleaned['database'] and not cleaned['filestore'], 'removal evidence')
    log('DELETED_AT', deleted['deletedAt'])
    log('REMOVAL', json.dumps(cleaned, separators=(',', ':')))
    check(get(expiry, 202, POLICY)['phase'] == 'deleted', 'terminal replay')
    time.sleep(3)
    check(stats(target) == cleaned, 'repeat removal')
    check(get(other)['status'] == 'ready' and intact(control, 'ready')['suspendCalls'] == 0,
          'control changed')
    get(other + '/expiry', 404)
    log('CONTROL_PRESERVED', 'ready-both-files-retained')


def interrupt(*_):
    for sig in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, signal.SIG_IGN)
    raise CheckError('interrupted')


def main():
    for sig in (signal.SIGHUP, signal.SIGINT, signal.SIGTERM):
        signal.signal(sig, interrupt)
    check(socket.gethostname().split('.')[0] == HOST, 'unexpected host')
    check(kube('config', 'view', '--minify', '-o', 'jsonpath={.clusters[0].cluster.server}')
          == 'https://127.0.0.1:6443', 'unexpected cluster')
    check(kube('get', 'nodes', '-o', 'name') == 'node/' + HOST, 'unexpected node')
    token = base64.b64decode(kube('get', 'secret', 'expiry-runtime', '-o',
                                 'jsonpath={.data.engine-token}'), validate=True).decode()
    check(re.fullmatch('[0-9a-f]{64}', token), 'engine token format')
    log('LAB', 'demos-expiry')
    with forward('demos-api') as api, forward('expiry-engine') as engine:
        verify(api, engine, token)


if __name__ == '__main__':
    try:
        main()
    except Exception as exc:
        log('ERROR', str(exc) if isinstance(exc, CheckError) else type(exc).__name__)
        log('RESULT', 'FAIL')
        sys.exit(1)
    log('RESULT', 'PASS')
