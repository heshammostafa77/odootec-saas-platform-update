#!/usr/bin/env python3
"""Explicit admin migration after Helm upgrade; default is read-only planning.
Run on the control plane with --kubeconfig /etc/kubernetes/admin.conf.
Only reloads Nginx; never restarts Odoo or touches PostgreSQL.
"""
import argparse
import copy
import hashlib
import json
import os
from pathlib import Path
import subprocess
import time


def upgrade_rules(rules):
    rules = copy.deepcopy(rules)
    serving = [r for r in rules if r.get('backendRefs')]
    if not 1 <= len(serving) <= 2:
        raise ValueError('Unexpected project route rules; review manually')
    catch = [r for r in serving if not r.get('matches') or r['matches'] == [{'path': {'type': 'PathPrefix', 'value': '/'}}]]
    ws = [r for r in serving if r.get('matches') == [{'path': {'type': 'PathPrefix', 'value': '/websocket'}}]]
    if len(catch) != 1 or len(catch) + len(ws) != len(serving):
        raise ValueError('Custom route matching needs manual review')
    catch[0]['timeouts'] = {'request': '900s', 'backendRequest': '900s'}
    if not ws:
        websocket = copy.deepcopy(catch[0])
        websocket['matches'] = [{'path': {'type': 'PathPrefix', 'value': '/websocket'}}]
        rules.insert(rules.index(catch[0]), websocket)
        ws = [websocket]
    ws[0]['timeouts'] = {'request': '0s', 'backendRequest': '0s'}
    return rules


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--kubeconfig', required=True)
    parser.add_argument('--namespace', default='hmlab-projects')
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--backup-dir', default='.local/proxy-migration')
    args = parser.parse_args()
    base = ['kubectl', '--kubeconfig', args.kubeconfig, '-n', args.namespace]
    def run(*cmd, data=None):
        return subprocess.check_output(base + list(cmd), input=data, text=True)
    def get(kind, name=None):
        return json.loads(run('get', kind, *([name] if name else []), '-o', 'json'))
    if subprocess.check_output(['kubectl', '--kubeconfig', args.kubeconfig, 'config', 'current-context'],
                               text=True).strip() != 'kubernetes-admin@kubernetes':
        raise RuntimeError('Unexpected cluster')
    configs = {name: get('configmap', name)['data']['default.conf'] for name in
               ['project-odoo-gateway', 'project-odoo-worker-gateway']}
    for conf in configs.values():
        for required in ['proxy_cookie_flags session_id secure samesite=lax;', 'proxy_read_timeout 720s;', 'real_ip_recursive off;']:
            if required not in conf:
                raise RuntimeError('Deploy the reviewed proxy chart before migrating workloads')
    deployments = get('deployment')['items']
    plans = []
    for dep in deployments:
        name = dep['metadata']['name']
        project = dep['metadata'].get('labels', {}).get('hmlab.io/project')
        if dep['metadata'].get('labels', {}).get('hmlab.io/proxy-mode') == 'envoy-only':
            continue
        if not project or name != project + '-odoo':
            continue
        if dep['metadata'].get('annotations', {}).get('hmlab.io/build-lock'):
            raise RuntimeError(name + ': active rollout/import/recovery; retry later')
        volumes = dep['spec']['template']['spec']['volumes']
        config = next((v.get('configMap', {}).get('name') for v in volumes if v['name'] == 'gateway'), None)
        if config not in configs:
            raise RuntimeError(name + ': unrecognized gateway config')
        route = get('httproute', name)
        if route['metadata'].get('labels', {}).get('hmlab.io/project') != project:
            raise RuntimeError(name + ': route ownership mismatch')
        for rule in route['spec']['rules']:
            if any(ref['name'] != name for ref in rule.get('backendRefs', [])):
                raise RuntimeError(name + ': maintenance/subscription/custom backend; retry after normal service resumes')
        desired = upgrade_rules(route['spec']['rules'])
        pods = get('pods')['items']
        owned = [p for p in pods if p['metadata'].get('labels', {}).get('hmlab.io/project') == project
                 and p.get('status', {}).get('phase') == 'Running'
                 and any(c['name'] == 'gateway' for c in p['spec']['containers'])
                 and not p['metadata'].get('deletionTimestamp')]
        if dep['spec'].get('replicas', 0) and len(owned) != dep['spec']['replicas']:
            raise RuntimeError(name + ': unexpected running Pod count')
        plans.append((dep, route, desired, config, owned))
        print(('APPLY ' if args.apply else 'PLAN ') + name + ': route timeouts + Nginx validation/reload', flush=True)
    if not plans:
        raise RuntimeError("No owned project deployments found; inspect namespace and labels")
    if not args.apply:
        return
    backup = Path(args.backup_dir)
    backup.mkdir(mode=0o700, parents=True, exist_ok=True)
    for dep, route, desired, config, pods in plans:
        name = dep['metadata']['name']
        current = get('deployment', name)
        if current['metadata']['resourceVersion'] != dep['metadata']['resourceVersion']:
            raise RuntimeError(name + ': deployment changed; rerun preflight')
        # Save only route specs, never Secrets, application source or database data.
        saved = backup / (name + '.json')
        if not saved.exists():
            saved.write_text(json.dumps(route))
            os.chmod(saved, 0o600)
        for pod in pods:
            podname = pod['metadata']['name']
            deadline = time.monotonic() + 180
            while True:
                live = get('pod', podname)
                if live['metadata']['uid'] != pod['metadata']['uid'] or live['metadata'].get('deletionTimestamp'):
                    raise RuntimeError(name + ': Pod changed during migration')
                mounted = run('exec', podname, '-c', 'gateway', '--', 'cat', '/etc/nginx/conf.d/default.conf')
                if hashlib.sha256(mounted.encode()).digest() == hashlib.sha256(configs[config].encode()).digest():
                    break
                if time.monotonic() > deadline:
                    raise RuntimeError(name + ': timed out waiting for ConfigMap projection')
                time.sleep(3)
            run('exec', podname, '-c', 'gateway', '--', 'nginx', '-t')
        patch = {'metadata': {'resourceVersion': route['metadata']['resourceVersion']}, 'spec': {'rules': desired}}
        run('patch', 'httproute', name, '--type=merge', '-p', json.dumps(patch))
        for pod in pods:
            run('exec', pod['metadata']['name'], '-c', 'gateway', '--', 'nginx', '-s', 'reload')
        print('VERIFIED/RELOADED ' + name, flush=True)


if __name__ == '__main__':
    main()
