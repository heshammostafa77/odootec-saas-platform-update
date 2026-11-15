import argparse,json,subprocess,urllib.parse
p=argparse.ArgumentParser(description='Read-only Prometheus workload assessment; no credentials are exported.')
p.add_argument('--kubeconfig',required=True)
p.add_argument('--output',required=True)
args=p.parse_args()
K=['kubectl','--kubeconfig',args.kubeconfig]
def get(resource,ns=None):
 return json.loads(subprocess.check_output(K+(['-n',ns] if ns else [])+['get',resource,'-o','json']))
def metric(q):
 p='/api/v1/namespaces/hmlab-monitoring/services/hmlab-monitor-kube-prometh-prometheus:9090/proxy/api/v1/query?query='+urllib.parse.quote(q,safe='')
 r=json.loads(subprocess.check_output(K+['get','--raw',p]));assert r['status']=='success';return r['data']['result']
ns='hmlab-projects'
metrics={
 'memory_now':'container_memory_working_set_bytes{namespace="hmlab-projects",container=~"odoo|gateway|postgres",image!=""}',
 'memory_peak24h':'max_over_time(container_memory_working_set_bytes{namespace="hmlab-projects",container=~"odoo|gateway|postgres",image!=""}[24h])',
 'cpu_now':'rate(container_cpu_usage_seconds_total{namespace="hmlab-projects",container=~"odoo|gateway|postgres",image!=""}[5m])',
 'cpu_peak24h':'max_over_time(rate(container_cpu_usage_seconds_total{namespace="hmlab-projects",container=~"odoo|gateway|postgres",image!=""}[5m])[24h:5m])',
 'node_memory_available':'node_memory_MemAvailable_bytes * on(instance) group_left(nodename) node_uname_info',
 'samples24h':'count_over_time(container_memory_working_set_bytes{namespace="hmlab-projects",container=~"odoo|gateway|postgres",image!=""}[24h])'}
data={name:metric(q) for name,q in metrics.items()}
def lookup(name,pod,container):
 vals=[float(x['value'][1]) for x in data[name] if x['metric'].get('pod')==pod and x['metric'].get('container')==container]
 return max(vals) if vals else None
deployments=get('deployments',ns)['items'];pods=get('pods',ns)['items'];clusters=get('clusters.postgresql.cnpg.io',ns)['items']
rows=[]
for dep in deployments:
 project=dep['metadata'].get('labels',{}).get('hmlab.io/project');name=dep['metadata']['name']
 if not project or name!=project+'-odoo':continue
 print('\nENVIRONMENT',project,'lock:',dep['metadata'].get('annotations',{}).get('hmlab.io/build-lock','none'))
 app=next(c for c in dep['spec']['template']['spec']['containers'] if c['name']=='odoo')
 print('worker args:',[a for a in app.get('args',[]) if a.startswith(('--workers','--max-cron','--limit-','--gevent'))])
 print('init types:',[x['name'] for x in dep['spec']['template']['spec'].get('initContainers',[])])
 for pod in pods:
  if pod.get('status',{}).get('phase')!='Running':continue
  if pod['metadata'].get('labels',{}).get('hmlab.io/project')!=project and pod['metadata'].get('labels',{}).get('cnpg.io/cluster')!=project+'-db':continue
  for cont in pod['spec']['containers']:
   cn=cont['name'];pn=pod['metadata']['name']
   if cn not in ['odoo','gateway','postgres']:continue
   row={'environment':project,'pod':pn,'container':cn,'node':pod['spec']['nodeName'],'resources':cont.get('resources',{})}
   for met in ['memory_now','memory_peak24h','cpu_now','cpu_peak24h','samples24h']:row[met]=lookup(met,pn,cn)
   rows.append(row)
   print(cn,'memory MiB current/peak:',*[round(row[k]/1048576,1) if row[k]!=None else None for k in ['memory_now','memory_peak24h']],'CPU cores current/peak:',*[round(row[k],3) if row[k]!=None else None for k in ['cpu_now','cpu_peak24h']],'samples:',row['samples24h'],'resources:',row['resources'])
for x in data['node_memory_available']:print('NODE FREE GiB',x['metric'].get('nodename'),round(float(x['value'][1])/2**30,2))
from pathlib import Path
Path(args.output).write_text(json.dumps({'rows':rows,'metrics':data}))
