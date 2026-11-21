#!/usr/bin/env python3
"""Move one portal environment (Production or Staging) from the fixed pool volumes to hmlab-lvm.

Usage: migrate-environment.py <environment> [--namespace NS] [--logs DIR]   (run from k8s-cp01; uses sudo kubectl)
       migrate-environment.py --database-only --cluster NAME --database DB --namespace NS
         (a platform database that is not a portal environment, e.g. the demos catalogue)

The steps are the ones proven on e2e-test (README.md in this folder):
  database        add an instance on hmlab-lvm on the same worker, wait for lag 0, switch over,
                  remove the old instance. One ~30 s restart (anti-affinity becomes "preferred",
                  which is left in place) and a few seconds at the switchover.
  rollout backups copy to a new hmlab-lvm volume, compare checksums, save the logs of the finished
                  build pods that mount the old claim and delete them (pvc-protection), then give
                  the claim name to the new volume. No downtime.
Old pool volumes stay Released (Retain) as rollbacks. Every step checks its result and stops on
anything unexpected; rerunning skips the parts that are already done.
"""
import json, subprocess, sys, time, argparse, os, hashlib

NS = 'hmlab-projects'
CLASS = 'hmlab-lvm'
KUBECTL = ['sudo', '-n', 'kubectl', '--kubeconfig', '/etc/kubernetes/admin.conf']
# The portal's finished phases (builds.mjs), except recovery_required, which needs a person first.
TERMINAL = {'succeeded', 'failed', 'superseded', 'skipped', 'rolled_back'}
# Exact total rows over all user tables: the check for databases that are not Odoo.
ROWS = ("select count(*)||'|'||coalesce(sum((xpath('/row/c/text()', query_to_xml(format('select count(*) as c from %I.%I', "
        "schemaname, relname), false, true, '')))[1]::text::bigint),0) from pg_stat_user_tables")
COUNTS = ("select (select count(*) from res_users),(select count(*) from res_partner),"
          "(select count(*) from ir_attachment),(select count(*) from ir_module_module where state='installed')")


def log(*a):
    print(time.strftime('%H:%M:%S'), *a, flush=True)


def stop(msg):
    log('STOP:', msg)
    sys.exit(1)


def k(*args, ns=True, input=None, check=True):
    cmd = KUBECTL + (['-n', NS] if ns else []) + list(args)
    r = subprocess.run(cmd, input=input, capture_output=True, text=True)
    if check and r.returncode:
        stop(' '.join(args[:4]) + ': ' + r.stderr.strip()[:300])
    return r.stdout


def kj(*args, ns=True):
    return json.loads(k(*args, '-o', 'json', ns=ns))


def exists(kind, name, ns=True):
    return subprocess.run(KUBECTL + (['-n', NS] if ns else []) + ['get', kind, name],
                          capture_output=True).returncode == 0


def wait(what, fn, timeout=300, every=3):
    end = time.time() + timeout
    while time.time() < end:
        v = fn()
        if v:
            return v
        time.sleep(every)
    stop('timed out waiting for ' + what)


DATABASE = 'odoo'


def psql(pod, sql, database=None):
    return k('exec', pod, '-c', 'postgres', '--', 'psql', '-U', 'postgres', '-d', database or DATABASE, '-Atc', sql).strip()


def preflight(env):
    dep = kj('get', 'deploy', env + '-odoo')
    if dep['metadata'].get('annotations', {}).get('hmlab.io/build-lock'):
        stop('a build holds the rollout lock')
    builds = kj('get', 'configmap', '-l', 'hmlab.io/build-record=true')['items']
    active = [json.loads(c['data']['state']) for c in builds]
    active = [s['id'] for s in active if s.get('environment') == env and s.get('phase') not in TERMINAL]
    if active:
        stop('builds running or needing recovery: ' + ', '.join(active))
    jobs = kj('get', 'jobs', '-l', 'hmlab.io/project=' + env)['items']
    running = [j['metadata']['name'] for j in jobs if j.get('status', {}).get('active')]
    if running:
        stop('jobs still running: ' + ', '.join(running))


CLUSTER = None


def cluster(env):
    return kj('get', 'cluster.postgresql.cnpg.io', CLUSTER or env + '-db')


def healthy(env, instances, primary=None):
    def check():
        c = cluster(env)
        s = c.get('status', {})
        ok = (s.get('phase') == 'Cluster in healthy state' and s.get('readyInstances') == instances and
              c['spec']['instances'] == instances and (primary is None or s.get('currentPrimary') == primary))
        return c if ok else None
    return check


def migrate_database(env):
    c = cluster(env)
    if c['spec']['storage'].get('storageClass') == CLASS and c['spec']['instances'] == 1:
        pvc = kj('get', 'pvc', c['status']['currentPrimary'])
        if pvc['spec'].get('storageClassName') == CLASS:
            log('database already on', CLASS)
            return
    if c['spec']['instances'] != 1 or c['status'].get('phase') != 'Cluster in healthy state':
        stop('database must be one healthy instance (found %s, %s)' % (c['spec']['instances'], c['status'].get('phase')))
    old = c['status']['currentPrimary']
    node = kj('get', 'pod', old)['spec']['nodeName']
    check = ROWS if CLUSTER else COUNTS
    before = psql(old, check)
    log('database', old, 'on', node, 'counts', before)
    patch = {'spec': {'storage': {'storageClass': CLASS},
                      'affinity': {'podAntiAffinityType': 'preferred', 'nodeSelector': {'kubernetes.io/hostname': node}}}}
    k('patch', 'cluster.postgresql.cnpg.io', CLUSTER or env + '-db', '--type', 'merge', '-p', json.dumps(patch))
    log('prepared (one restart); waiting for health')
    time.sleep(10)
    wait('database healthy after restart', healthy(env, 1, old), 300)
    k('patch', 'cluster.postgresql.cnpg.io', CLUSTER or env + '-db', '--type', 'merge', '-p', '{"spec":{"instances":2}}')
    c = wait('second instance', healthy(env, 2), 600)
    new = [n for n in c['status']['instanceNames'] if n != old][0]
    pvc = kj('get', 'pvc', new)
    if pvc['spec'].get('storageClassName') != CLASS:
        stop(new + ' was not created on ' + CLASS)
    if kj('get', 'pod', new)['spec']['nodeName'] != node:
        stop(new + ' is not on ' + node)

    def caught_up():
        rows = psql(old, "select application_name||'|'||state||'|'||coalesce(pg_wal_lsn_diff(pg_current_wal_lsn(),replay_lsn),-1) from pg_stat_replication").splitlines()
        return any(r == new + '|streaming|0' for r in rows)
    wait('replica lag 0', caught_up, 120)
    log('new instance', new, 'in sync on', CLASS, '; switching over')
    status = {'status': {'targetPrimary': new, 'phase': 'Switchover in progress',
                         'phaseReason': 'Switching over to ' + new}}
    k('patch', 'cluster.postgresql.cnpg.io', CLUSTER or env + '-db', '--type', 'merge', '--subresource', 'status', '-p', json.dumps(status))
    wait('switchover', healthy(env, 2, new), 300)
    if psql(new, 'select pg_is_in_recovery()') != 'f':
        stop(new + ' is still in recovery')
    after = psql(new, check)
    if after != before:
        stop('counts differ after switchover: %s vs %s' % (before, after))
    k('patch', 'cluster.postgresql.cnpg.io', CLUSTER or env + '-db', '--type', 'merge', '-p', '{"spec":{"instances":1}}')
    wait('old instance removed', healthy(env, 1, new), 300)
    log('database moved: primary', new, 'counts', after)


def migrate_backups(env, logs):
    name = env + '-build-backups'
    claim = kj('get', 'pvc', name)
    if claim['spec'].get('storageClassName') == CLASS:
        log('rollout backups already on', CLASS)
        return
    old_pv = kj('get', 'pv', claim['spec']['volumeName'], ns=False)
    node = old_pv['spec']['nodeAffinity']['required']['nodeSelectorTerms'][0]['matchExpressions'][0]['values'][0]
    size = claim['spec']['resources']['requests']['storage']
    labels = claim['metadata'].get('labels', {})
    temp = name + '-lvm'
    log('rollout backups', old_pv['metadata']['name'], 'on', node, size)
    if not exists('pvc', temp):
        k('apply', '-f', '-', input=json.dumps({'apiVersion': 'v1', 'kind': 'PersistentVolumeClaim', 'metadata': {'name': temp},
          'spec': {'storageClassName': CLASS, 'accessModes': ['ReadWriteOnce'], 'resources': {'requests': {'storage': size}}}}))
    pod = env + '-backup-move'
    k('delete', 'pod', pod, '--ignore-not-found', '--wait')
    script = ("cp -a /old/. /new/ && chown 26:26 /new && chmod 2770 /new && "
              "(cd /old && find . -type f ! -path './lost+found/*' -exec sha256sum {} + | sort) > /tmp/a && "
              "(cd /new && find . -type f ! -path './lost+found/*' -exec sha256sum {} + | sort) > /tmp/b && "
              "cmp /tmp/a /tmp/b && echo FILES=$(wc -l < /tmp/a) && echo COPY_OK")
    k('apply', '-f', '-', input=json.dumps({'apiVersion': 'v1', 'kind': 'Pod', 'metadata': {'name': pod}, 'spec': {
        'nodeSelector': {'kubernetes.io/hostname': node}, 'restartPolicy': 'Never', 'automountServiceAccountToken': False,
        'containers': [{'name': 'copy', 'image': 'docker.io/library/busybox:1.36.1', 'command': ['sh', '-ec', script],
                        'volumeMounts': [{'name': 'old', 'mountPath': '/old', 'readOnly': True}, {'name': 'new', 'mountPath': '/new'}],
                        'resources': {'requests': {'cpu': '10m', 'memory': '16Mi'}, 'limits': {'cpu': '200m', 'memory': '64Mi'}}}],
        'volumes': [{'name': 'old', 'persistentVolumeClaim': {'claimName': name, 'readOnly': True}},
                    {'name': 'new', 'persistentVolumeClaim': {'claimName': temp}}]}}))
    phase = wait('copy pod', lambda: (lambda p: p if p in ('Succeeded', 'Failed') else None)(
        kj('get', 'pod', pod).get('status', {}).get('phase')), 600)
    out = k('logs', pod)
    if phase != 'Succeeded' or 'COPY_OK' not in out:
        stop('copy failed: ' + out[-300:])
    log('copied and verified', [l for l in out.splitlines() if l.startswith('FILES=')][0])
    k('delete', 'pod', pod, '--wait')
    new_pv = kj('get', 'pvc', temp)['spec']['volumeName']
    if kj('get', 'pv', new_pv, ns=False)['spec'].get('persistentVolumeReclaimPolicy') != 'Retain':
        stop(new_pv + ' is not Retain')
    k('delete', 'pvc', temp, '--wait')
    k('patch', 'pv', new_pv, '--type', 'json', '-p', json.dumps([{'op': 'replace', 'path': '/spec/claimRef', 'value': {
        'apiVersion': 'v1', 'kind': 'PersistentVolumeClaim', 'namespace': NS, 'name': name}}]), ns=False)
    # Finished pods still hold the claim (pvc-protection): keep their logs, then delete them.
    pods = [p for p in kj('get', 'pods')['items'] if any(
        (v.get('persistentVolumeClaim') or {}).get('claimName') == name for v in p['spec'].get('volumes', []))]
    if any(p['status'].get('phase') not in ('Succeeded', 'Failed') for p in pods):
        stop('a running pod still mounts ' + name)
    os.makedirs(logs, mode=0o700, exist_ok=True)
    for p in pods:
        for c in p['spec'].get('initContainers', []) + p['spec']['containers']:
            r = subprocess.run(KUBECTL + ['-n', NS, 'logs', p['metadata']['name'], '-c', c['name']], capture_output=True, text=True)
            with open(os.path.join(logs, p['metadata']['name'] + '.' + c['name'] + '.log'), 'w', opener=lambda f, fl: os.open(f, fl, 0o600)) as fh:
                fh.write(r.stdout + r.stderr)
    for p in pods:
        k('delete', 'pod', p['metadata']['name'], '--wait=false', '--ignore-not-found')
    log('saved logs and deleted', len(pods), 'finished build pods')
    k('delete', 'pvc', name, '--wait=false')
    wait('old claim removed', lambda: not exists('pvc', name), 180)
    k('apply', '-f', '-', input=json.dumps({'apiVersion': 'v1', 'kind': 'PersistentVolumeClaim',
        'metadata': {'name': name, 'labels': labels}, 'spec': {'accessModes': ['ReadWriteOnce'], 'storageClassName': CLASS,
        'volumeName': new_pv, 'resources': {'requests': {'storage': size}}}}))
    wait('new claim bound', lambda: kj('get', 'pvc', name).get('status', {}).get('phase') == 'Bound', 120)
    log('rollout backups moved to', new_pv, '; old', old_pv['metadata']['name'], 'is Released')


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('environment', nargs='?')
    ap.add_argument('--namespace', default=NS)
    ap.add_argument('--logs', default=os.path.expanduser('~/hmlab-lvm-migration-logs'))
    ap.add_argument('--database-only', action='store_true')
    ap.add_argument('--cluster')
    ap.add_argument('--database', default='odoo')
    a = ap.parse_args()
    NS, DATABASE = a.namespace, a.database
    if a.database_only:
        if not a.cluster:
            stop('--database-only needs --cluster')
        CLUSTER = a.cluster
        log('== migrating database', a.cluster, 'in', NS)
        migrate_database(a.cluster)
        log('== done', a.cluster)
        sys.exit(0)
    if not a.environment:
        stop('name an environment')
    log('== migrating', a.environment, 'in', NS)
    preflight(a.environment)
    migrate_database(a.environment)
    preflight(a.environment)
    migrate_backups(a.environment, os.path.join(a.logs, a.environment))
    log('== done', a.environment)
