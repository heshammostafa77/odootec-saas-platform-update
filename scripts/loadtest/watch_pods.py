"""Sample CPU, CPU throttling, memory and restarts of one environment's Odoo and PostgreSQL pods during a load test.

Read-only: it asks the cluster's Prometheus (through the Kubernetes API service proxy) and changes nothing.
HMLAB has no metrics-server, so `kubectl top` is not used. Writes results/pods.csv.
Usage: python watch_pods.py --context <kube-context> --environment <prefix, e.g. saas-1281...> [--interval 15]
Stop with Ctrl+C.
"""
import argparse,csv,json,os,subprocess,time,urllib.parse

p=argparse.ArgumentParser()
p.add_argument('--context',required=True);p.add_argument('--namespace',default='hmlab-projects')
p.add_argument('--environment',required=True);p.add_argument('--interval',type=int,default=15)
p.add_argument('--prometheus',default='hmlab-monitoring/hmlab-monitor-kube-prometh-prometheus:9090')
p.add_argument('--output',default='results/pods.csv')
a=p.parse_args()
ns,svc=a.prometheus.split('/')
sel=f'namespace="{a.namespace}",pod=~"{a.environment}-(odoo|db).*",container!="",container!="POD"'
QUERIES={
  'cpu_cores':f'sum by (pod,container) (rate(container_cpu_usage_seconds_total{{{sel}}}[1m]))',
  'cpu_throttled':f'sum by (pod,container) (rate(container_cpu_cfs_throttled_periods_total{{{sel}}}[1m])) / '
                  f'sum by (pod,container) (rate(container_cpu_cfs_periods_total{{{sel}}}[1m]))',
  'memory_mib':f'sum by (pod,container) (container_memory_working_set_bytes{{{sel}}}) / 1048576',
  'restarts':f'sum by (pod,container) (kube_pod_container_status_restarts_total{{namespace="{a.namespace}",pod=~"{a.environment}-(odoo|db).*"}})'}


def query(q):
    path=f'/api/v1/namespaces/{ns}/services/{svc}/proxy/api/v1/query?query='+urllib.parse.quote(q)
    out=subprocess.run(['kubectl','--context',a.context,'get','--raw',path],capture_output=True,text=True,check=True).stdout
    return {(r['metric'].get('pod'),r['metric'].get('container')):float(r['value'][1]) for r in json.loads(out)['data']['result']}


def sample():
    values={k:query(q) for k,q in QUERIES.items()}
    for key in sorted(values['cpu_cores']):
        yield [*key,*(round(values[k].get(key,0),3) for k in QUERIES)]


os.makedirs(os.path.dirname(a.output) or '.',exist_ok=True)
new=not os.path.exists(a.output)
with open(a.output,'a',newline='') as f:
    w=csv.writer(f)
    if new:w.writerow(['time','pod','container',*QUERIES])
    try:
        while True:
            now=time.strftime('%Y-%m-%dT%H:%M:%S');rows=list(sample())
            for row in rows:w.writerow([now,*row])
            f.flush()
            print(now,' | '.join(f'{r[1]} cpu {r[2]} throttled {r[3]:.0%} mem {r[4]:.0f}Mi restarts {r[5]:.0f}' for r in rows) or 'no matching pods',flush=True)
            time.sleep(a.interval)
    except KeyboardInterrupt:pass
