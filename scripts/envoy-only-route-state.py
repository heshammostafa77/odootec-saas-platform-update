#!/usr/bin/env python3
"""Scoped route transitions / worker-mode test for the disposable HMLAB pilot only."""
import argparse,json,shlex,subprocess
NAME='hmlab-envoy-only-check';NS='hmlab-projects'
K=['sudo','-n','kubectl','--kubeconfig','/etc/kubernetes/admin.conf']
def kubectl(*args):return subprocess.check_output(['ssh','k8s-cp01',shlex.join(K+list(args))],text=True)
def get(kind,name):return json.loads(kubectl('get',kind,name,'-n',NS,'-o','json'))
def patch(kind,obj,change):
 name=obj['metadata']['name']
 if not name.startswith(NAME+'-'):raise ValueError('Disposable target required')
 return kubectl('patch',kind,name,'-n',NS,'--type=merge','-p',json.dumps({**change,'metadata':{**change.get('metadata',{}),'resourceVersion':obj['metadata']['resourceVersion']}}))
def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('state',choices=['normal','maintenance','expired','threaded','cleanup-routes']);p.add_argument('--disposable-hmlab-only',action='store_true',required=True);a=p.parse_args()
 context=kubectl('config','current-context').strip()
 if context!='kubernetes-admin@kubernetes':raise ValueError('Unexpected HMLAB context')
 d=get('deployment',NAME+'-odoo');pod=d['spec']['template']['spec']
 if d['metadata']['labels'].get('hmlab.io/project')!=NAME or [c['name'] for c in pod['containers']]!=['odoo']:raise ValueError('Disposable single-container deployment required')
 if a.state=='cleanup-routes':
  targets=[('gateway.envoyproxy.io/v1alpha1','envoyextensionpolicies',NAME+'-odoo'),('gateway.envoyproxy.io/v1alpha1','backendtrafficpolicies',NAME+'-odoo'),('gateway.envoyproxy.io/v1alpha1','backendtrafficpolicies',NAME+'-odoo-ws'),('gateway.networking.k8s.io/v1','httproutes',NAME+'-odoo-ws')]
  for group,resource,name in targets:
   obj=get(resource,name)
   if obj['metadata']['labels'].get('hmlab.io/envoy-only-pilot')!=NAME:raise ValueError('Disposable policy ownership required')
   body={'apiVersion':'v1','kind':'DeleteOptions','preconditions':{'uid':obj['metadata']['uid'],'resourceVersion':obj['metadata']['resourceVersion']}}
   raw='/apis/'+group+'/namespaces/'+NS+'/'+resource+'/'+name
   subprocess.run(['ssh','k8s-cp01',shlex.join(K+['delete','--raw',raw,'-f','-'])],input=json.dumps(body),text=True,check=True,stdout=subprocess.DEVNULL)
  route=get('httproute',NAME+'-odoo')
  if route['metadata']['labels'].get('hmlab.io/envoy-only-pilot')!=NAME:raise ValueError('Disposable route ownership required')
  patch('httproute',route,{'metadata':{'labels':{'hmlab.io/project':NAME}}})
  print('Disposable extension policies removed; normal cleanup ownership restored');return
 if a.state=='threaded':
  o=pod['containers'][0];o['args']=[v for v in o['args'] if not v.startswith(('--workers=','--gevent-port='))]+['--workers=0']
  print(patch('deployment',d,{'spec':{'template':d['spec']['template']}}).strip())
 worker=any(v.startswith('--workers=') and v!='--workers=0' for v in pod['containers'][0]['args'])
 for suffix in ['-odoo','-odoo-ws']:
  route=get('httproute',NAME+suffix)
  if route['metadata']['labels'].get('hmlab.io/envoy-only-pilot')!=NAME:raise ValueError('Disposable route required')
  target={'maintenance':'build-maintenance','expired':'subscription-expired'}.get(a.state,NAME+'-odoo')
  for rule in route['spec']['rules']:
   for ref in rule.get('backendRefs',[]):
    if ref['name'] not in [NAME+'-odoo','build-maintenance','subscription-expired']:raise ValueError('Unexpected backend')
    ref['name']=target;ref['port']=8072 if suffix.endswith('-ws') and worker and target==NAME+'-odoo' else 80
  print(patch('httproute',route,{'spec':{'rules':route['spec']['rules']}}).strip())
if __name__=='__main__':main()
