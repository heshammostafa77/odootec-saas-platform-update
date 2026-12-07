#!/usr/bin/env python3
"""Move existing HMLAB environments to the smaller memory profile (github.provisioning.memory), one stage at a time.

Default: a read-only plan. --apply changes one workload at a time and waits until it is ready again before the next.
Run on the control plane:  sudo python3 scripts/apply-memory-profile.py --kubeconfig /etc/kubernetes/admin.conf --stage staging

Stages (Hesham, 2026-12-07; back to back, each needs his OK):
  staging  Staging Odoo 256Mi/768Mi, Staging PostgreSQL 256Mi/512Mi
  project  Production Odoo 384Mi/768Mi, Production PostgreSQL 512Mi/768Mi with shared_buffers 192MB
  saas     SaaS Odoo request 256Mi (the limit is the client's plan), own SaaS PostgreSQL request 512Mi,
           shared PostgreSQL servers 1Gi/1.5Gi

Only ever lowers. Skips Development instances, environments running several Odoo workers (their worker memory limits
are sized to the pod), anything locked by a build or import, and anything whose 7-day peak needs more than two thirds
of the new limit.
"""
import argparse
import json
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request

NAMESPACES = ['hmlab-projects', 'demos-projects']
LOCK = 'hmlab.io/build-lock'
ODOO = {'staging': ('256Mi', '768Mi'), 'project': ('384Mi', '768Mi'), 'saas': ('256Mi', None)}
DATABASE = {'staging': ('256Mi', '512Mi'), 'project': ('512Mi', '768Mi'), 'saas': ('512Mi', None)}
SHARED = ('1Gi', '1536Mi')
HEADROOM = 1.5  # the new limit must be at least 1.5 x the 7-day peak


def quantity(value):
    m = re.fullmatch(r'([0-9.]+)(Ki|Mi|Gi|Ti|K|M|G|T)?', str(value or 0))
    if not m:
        raise ValueError('Unknown quantity: ' + str(value))
    return float(m[1]) * {None: 1, 'Ki': 1024, 'Mi': 1024**2, 'Gi': 1024**3, 'Ti': 1024**4, 'K': 1e3, 'M': 1e6, 'G': 1e9, 'T': 1e12}[m[2]]


def lower(current, target):
    """The target when it is lower than now, else None (never raises anything)."""
    if target is None or current is None:
        return None
    return target if quantity(target) < quantity(current) else None


def kind_of(environment):
    if '-dev-' in environment:
        return 'development'
    if '-stg-' in environment:
        return 'staging'
    return 'saas' if environment.startswith('saas-') else 'project'


def workers(container):
    values = [a.split('=', 1)[1] for a in container.get('args', []) if a.startswith('--workers=')]
    return int(values[0]) if values else 0


def main():
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--kubeconfig', required=True)
    parser.add_argument('--stage', required=True, choices=['staging', 'project', 'saas'])
    parser.add_argument('--apply', action='store_true')
    parser.add_argument('--only', help='Limit to one environment (for a first try)')
    args = parser.parse_args()
    base = ['kubectl', '--kubeconfig', args.kubeconfig]

    def run(*cmd):
        return subprocess.check_output(base + list(cmd), text=True)

    def get(namespace, kind, name=None):
        return json.loads(run('-n', namespace, 'get', kind, *([name] if name else []), '-o', 'json'))

    if run('config', 'current-context').strip() != 'kubernetes-admin@kubernetes':
        raise SystemExit('Unexpected cluster context')
    prometheus = 'http://' + json.loads(run('-n', 'hmlab-monitoring', 'get', 'svc', 'hmlab-monitor-kube-prometh-prometheus', '-o', 'json'))['spec']['clusterIP'] + ':9090'

    def peaks(namespace, container):
        query = 'max by (pod) (max_over_time(container_memory_working_set_bytes{namespace="%s",container="%s"}[7d]))' % (namespace, container)
        with urllib.request.urlopen(prometheus + '/api/v1/query?' + urllib.parse.urlencode({'query': query}), timeout=60) as r:
            return {x['metric']['pod']: float(x['value'][1]) for x in json.load(r)['data']['result']}

    # No build or import may be running: both own the workloads while they do.
    for namespace in NAMESPACES:
        for record in get(namespace, 'configmaps')['items']:
            labels = record['metadata'].get('labels', {})
            build = labels.get('hmlab.io/build-record') == 'true'
            if not build and labels.get('hmlab.io/import-record') != 'true':
                continue
            phase = json.loads(record.get('data', {}).get('state', '{}')).get('phase')
            done = {'succeeded', 'failed', 'superseded', 'rolled_back', 'skipped'} if build else {'ready', 'completed', 'failed', 'rolled_back'}
            if phase not in done:
                raise SystemExit(namespace + ': a build or import is active (' + record['metadata']['name'] + '); try again when it is done')

    plan = []  # (namespace, kind, name, description, merge patch)
    skipped = []
    for namespace in NAMESPACES:
        odoo_peak, db_peak = peaks(namespace, 'odoo'), peaks(namespace, 'postgres')

        def peak_of(prefix, table):
            return max([v for pod, v in table.items() if pod.startswith(prefix)], default=0.0)

        excluded = set()
        for d in get(namespace, 'deployments')['items']:
            name = d['metadata']['name']
            environment = d['metadata'].get('labels', {}).get('hmlab.io/project')
            if not environment or name != environment + '-odoo':
                continue
            if args.only and environment != args.only:
                continue
            app = next((c for c in d['spec']['template']['spec']['containers'] if c['name'] == 'odoo'), None)
            if app and workers(app):
                excluded.add(environment)
                skipped.append(environment + ': runs ' + str(workers(app)) + ' Odoo workers, kept as it is')
                continue
            kind = kind_of(environment)
            if kind != args.stage or not app:
                continue
            if d['metadata'].get('annotations', {}).get(LOCK):
                skipped.append(environment + ': locked by a build or import')
                continue
            resources = app.get('resources', {})
            request, limit = ODOO[kind]
            new_request = lower(resources.get('requests', {}).get('memory'), request)
            new_limit = lower(resources.get('limits', {}).get('memory'), limit)
            if not new_request and not new_limit:
                continue
            final_limit = new_limit or resources.get('limits', {}).get('memory')
            peak = peak_of(environment + '-odoo-', odoo_peak)
            if final_limit and peak * HEADROOM > quantity(final_limit):
                skipped.append(environment + ': Odoo peaked at %d MiB, too close to %s' % (peak / 1024**2, final_limit))
                continue
            containers = []
            for c in d['spec']['template']['spec']['containers']:
                if c['name'] == 'odoo':
                    r = dict(c.get('resources', {}))
                    r['requests'] = {**r.get('requests', {}), **({'memory': new_request} if new_request else {})}
                    r['limits'] = {**r.get('limits', {}), **({'memory': new_limit} if new_limit else {})}
                    c = {**c, 'resources': r}
                containers.append(c)
            body = {'metadata': {'resourceVersion': d['metadata']['resourceVersion']}, 'spec': {'template': {'spec': {'containers': containers}}}}
            plan.append((namespace, 'deployment', name, 'Odoo %s/%s -> %s/%s (7-day peak %d MiB)' % (
                resources.get('requests', {}).get('memory'), resources.get('limits', {}).get('memory'),
                new_request or '=', new_limit or '=', peak / 1024**2), body))

        for c in get(namespace, 'clusters.postgresql.cnpg.io')['items']:
            name = c['metadata']['name']
            labels = c['metadata'].get('labels', {})
            resources = c['spec'].get('resources') or {}
            if labels.get('hmlab.io/shared-database'):
                if args.stage != 'saas' or (args.only and name != args.only):
                    continue
                request, limit = SHARED
                kind = 'shared'
            else:
                environment = labels.get('hmlab.io/project')
                if not environment or name != environment + '-db' or (args.only and environment != args.only):
                    continue
                kind = kind_of(environment)
                if kind != args.stage or environment in excluded:
                    continue
                request, limit = DATABASE[kind]
            new_request = lower(resources.get('requests', {}).get('memory'), request)
            new_limit = lower(resources.get('limits', {}).get('memory'), limit)
            if not new_request and not new_limit:
                continue
            final_limit = new_limit or resources.get('limits', {}).get('memory')
            peak = peak_of(name + '-', db_peak)
            if final_limit and peak * HEADROOM > quantity(final_limit):
                skipped.append(name + ': PostgreSQL peaked at %d MiB, too close to %s' % (peak / 1024**2, final_limit))
                continue
            spec = {'resources': {'requests': {'memory': new_request}} if new_request else {}}
            if new_limit:
                spec['resources']['limits'] = {'memory': new_limit}
            parameters = c['spec'].get('postgresql', {}).get('parameters', {})
            # A Production database under 1 GiB: shared buffers become a quarter of the limit (postgresParametersFor).
            if kind == 'project' and new_limit and quantity(new_limit) < 1024**3 and 'shared_buffers' in parameters:
                mib = int(quantity(new_limit) // 1024**2)
                spec['postgresql'] = {'parameters': {'shared_buffers': '%dMB' % (mib // 4), 'effective_cache_size': '%dMB' % (mib // 2)}}
            body = {'metadata': {'resourceVersion': c['metadata']['resourceVersion']}, 'spec': spec}
            plan.append((namespace, 'clusters.postgresql.cnpg.io', name, 'PostgreSQL %s/%s -> %s/%s%s (7-day peak %d MiB, %d instance(s))' % (
                resources.get('requests', {}).get('memory'), resources.get('limits', {}).get('memory'), new_request or '=', new_limit or '=',
                ', shared_buffers ' + spec['postgresql']['parameters']['shared_buffers'] if 'postgresql' in spec else '', peak / 1024**2, c['spec'].get('instances', 1)), body))

    for namespace, kind, name, description, body in plan:
        print('PLAN %s/%s: %s' % (namespace, name, description))
    for line in skipped:
        print('SKIP ' + line)
    print('%d change(s) in stage %s.%s' % (len(plan), args.stage, '' if args.apply else ' Read-only: nothing changed (add --apply).'))
    if not args.apply:
        return

    def ready(namespace, kind, name):
        if kind == 'deployment':
            d = get(namespace, 'deployment', name)
            s = d.get('status', {})
            want = d['spec'].get('replicas', 1)
            return s.get('observedGeneration', 0) >= d['metadata']['generation'] and s.get('updatedReplicas', 0) == want and \
                s.get('availableReplicas', 0) == want and s.get('replicas', 0) == want
        c = get(namespace, kind, name)
        s = c.get('status', {})
        return s.get('readyInstances') == c['spec'].get('instances', 1) and s.get('phase') == 'Cluster in healthy state'

    for namespace, kind, name, description, body in plan:
        print('APPLY %s/%s: %s' % (namespace, name, description), flush=True)
        run('-n', namespace, 'patch', kind, name, '--type=merge', '-p', json.dumps(body))
        time.sleep(10)
        deadline = time.monotonic() + 600
        while not ready(namespace, kind, name):
            if time.monotonic() > deadline:
                raise SystemExit('%s/%s is not ready after 10 minutes; stopping here. Check it before going on.' % (namespace, name))
            time.sleep(5)
        print('READY %s/%s' % (namespace, name), flush=True)
    print('Stage %s done: %d change(s).' % (args.stage, len(plan)))


if __name__ == '__main__':
    sys.exit(main())
