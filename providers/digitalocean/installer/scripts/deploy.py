#!/usr/bin/env python3
"""Prepare/review a DigitalOcean deployment; execution requires a later exact grant.
No resources are created by prepare, review, help or importing this module.
"""
import argparse,json,sys,time
from pathlib import Path
from deployment_common import Refused,authorization,digest,file_digest,load,private_write

def bundle(a):return load('deployment_bundle').read(a.bundle)
def grant(a):return json.loads(Path(a.authorization).read_text())
def api_session(a,b):
 from contextlib import contextmanager
 @contextmanager
 def session():
  k=load('live_kubernetes');load('live_terraform').verify_account(b['deploymentPolicy']['accountID'])
  cluster=load('live_terraform').digitalocean('/v2/kubernetes/clusters/'+a.cluster_id).get('kubernetes_cluster',{})
  if cluster.get('id')!=a.cluster_id or cluster.get('endpoint','').rstrip('/')!=a.endpoint.rstrip('/') or cluster.get('name')!=b['infrastructure']['clusterName'] or cluster.get('region')!=b['infrastructure']['region'] or cluster.get('version')!=b['infrastructure']['kubernetesVersion']:raise Refused('DOKS account/cluster/catalog binding differs')
  with k.KubectlProxy(b['config']['context'],a.endpoint) as proxy:
   api=k.Kubernetes(proxy,cluster_uid=a.cluster_uid,installation=b['config']['installation']);api.verify()
   if a.command!='activation-plan':
    artifact=digest(b['bootstrapPlan']) if a.command=='bootstrap' else digest(load('live_credentials').references(b)) if a.command=='credentials' else digest(json.loads(Path(a.activation_plan).read_text()))
    api.write_guard=lambda:require_grant(a,b,a.command,artifact)
   yield api
 return session()

def require_grant(a,b,phase,artifact=None):
 return authorization(grant(a),bundle_sha=b['bundleSHA256'],phase=phase,account_id=b['deploymentPolicy']['accountID'],cluster_uid=getattr(a,'cluster_uid',None),artifact_sha=artifact)

def authorize(a):
 b=load('deployment_bundle').assert_live(bundle(a))
 if not sys.stdin.isatty():raise Refused('Future authorization requires an interactive operator terminal')
 phase=a.phase;artifact=b['bundleSHA256']
 if phase in ['bootstrap','credentials','activate'] and not a.cluster_uid:raise Refused('Exact Kubernetes cluster UID required')
 if phase=='terraform-apply' and not a.state:raise Refused('Private saved-plan directory required')
 if phase=='terraform-apply':artifact=file_digest(Path(a.state)/'reviewed.tfplan')
 if phase=='bootstrap':artifact=digest(b['bootstrapPlan'])
 if phase=='credentials':artifact=digest(load('live_credentials').references(b))
 if phase=='activate':
  if not a.activation_plan:raise Refused('Review the exact saved pilot activation plan first')
  artifact=digest(json.loads(Path(a.activation_plan).read_text()))
 phrase='DEPLOY '+phase+' '+artifact
 print('This authorizes future '+phase+' operations for account '+b['deploymentPolicy']['accountID']+' only. It does not run them.')
 print('Confirm the exact account, reviewed costs, plan and target in the private bundle.')
 if input('Type '+phrase+'\n')!=phrase:raise Refused('Authorization declined')
 now=time.time();value={'schemaVersion':1,'purpose':'future-explicit-deployment','bundleSHA256':b['bundleSHA256'],'phase':phase,'accountID':b['deploymentPolicy']['accountID'],'clusterUID':a.cluster_uid,'artifactSHA256':artifact,'issuedAt':now,'expiresAt':now+3600,'confirmation':phrase}
 if Path(a.output).exists():raise Refused('Authorization output exists; never overwrite a grant')
 private_write(a.output,value);return {'preparedAuthorization':True,'phase':phase,'expiresInSeconds':3600,'executed':False}

class SafeParser(argparse.ArgumentParser):
 def error(self,message):self.exit(2,'Unsupported deployment arguments; values suppressed. Use --help.\n')

def main():
 p=SafeParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
 q=sub.add_parser('prepare')
 for name in ['infrastructure','config','installer-policy','portal-policy','deployment-policy','cache','output']:q.add_argument('--'+name,required=True)
 q=sub.add_parser('review');q.add_argument('--bundle',required=True)
 q=sub.add_parser('authorize')
 for name in ['bundle','output']:q.add_argument('--'+name,required=True)
 q.add_argument('--phase',choices=['terraform-plan','terraform-apply','bootstrap','credentials','activate'],required=True)
 q.add_argument('--cluster-uid');q.add_argument('--state');q.add_argument('--activation-plan')
 q=sub.add_parser('activation-plan')
 for name in ['bundle','authorization','endpoint','cluster-id','cluster-uid','journal','output']:q.add_argument('--'+name,required=True)
 for command in ['terraform-plan','terraform-apply','bootstrap','credentials','activate']:
  q=sub.add_parser(command)
  for name in ['bundle','authorization']:q.add_argument('--'+name,required=True)
  if command.startswith('terraform-'):q.add_argument('--state',required=True)
  else:
   for name in ['endpoint','cluster-id','cluster-uid','journal']:q.add_argument('--'+name,required=True)
   if command=='credentials':q.add_argument('--kind',required=True);q.add_argument('--credential-journal',required=True);q.add_argument('--cert-file');q.add_argument('--key-file');q.add_argument('--ca-file')
   if command=='bootstrap':q.add_argument('--new-attempt',action='store_true');q.add_argument('--resume-timeout',action='store_true')
   if command=='activate':q.add_argument('--activation-plan',required=True)
 a=p.parse_args()
 try:
  if a.command=='prepare':
   values=[json.loads(Path(getattr(a,n)).read_text()) for n in ['infrastructure','config','installer_policy','portal_policy','deployment_policy']]
   b=load('deployment_bundle').prepare(*values,a.cache,a.output);result={'prepared':True,'bundleSHA256':b['bundleSHA256'],'resourcesCreated':False,'deployed':False,'steps':len(b['bootstrapPlan']['steps'])}
  elif a.command=='review':
   b=bundle(a);result={'bundleSHA256':b['bundleSHA256'],'accountID':b['deploymentPolicy']['accountID'],'context':b['config']['context'],'baseDomain':b['config']['baseDomain'],'mode':b['deploymentPolicy']['mode'],'resources':[{ 'step':s['id'],'objects':len(s['objects']),'secretReferences':len(s['secretReferences'])} for s in b['bootstrapPlan']['steps']],'resourceCreationAuthorized':False,'providerAcceptance':False}
  elif a.command=='authorize':result=authorize(a)
  else:
   b=load('deployment_bundle').assert_live(bundle(a));phase='bootstrap' if a.command=='activation-plan' else a.command
   artifact=file_digest(Path(a.state)/'reviewed.tfplan') if phase=='terraform-apply' else digest(b['bootstrapPlan']) if phase=='bootstrap' else digest(load('live_credentials').references(b)) if phase=='credentials' else digest(json.loads(Path(a.activation_plan).read_text())) if phase=='activate' else None
   require_grant(a,b,phase,artifact)
   if a.command.startswith('terraform-'):
    r=getattr(load('live_terraform'),'plan' if a.command=='terraform-plan' else 'apply')(b['infrastructure'],b['deploymentPolicy']['stateBackend'],a.state,grant(a),bundle_sha=b['bundleSHA256'],account_id=b['deploymentPolicy']['accountID']);result={k:v for k,v in r.items() if k in ['planSHA256','review','applied','cluster_id','cluster_endpoint','registry_endpoint','backup_endpoint']}
   else:
    with api_session(a,b) as api:
     engine=load('install_engine');journal=engine.Journal(a.journal)
     if a.command=='activation-plan':
      result_plan=load('pilot_activation').plan(b,api,journal.read());out=Path(a.output)
      if out.exists():raise Refused('Activation output exists')
      private_write(out,result_plan);result={'pilotPlanSHA256':digest(result_plan),'objects':len(result_plan['steps'][0]['objects']),'deployed':False}
     elif a.command=='credentials':
      values=None
      if a.kind=='tls':
       if not a.cert_file or not a.key_file:raise Refused('TLS requires private local cert/key file paths')
       values={'tls.crt':Path(a.cert_file).read_text(),'tls.key':Path(a.key_file).read_text()}
      if a.kind=='backup-ca':
       if not a.ca_file:raise Refused('Custom trust requires a local public CA file')
       values={b['installerPolicy']['backupTrust']['caKey']:Path(a.ca_file).read_text()}
      result=load('live_credentials').apply(b,api,engine.Journal(a.credential_journal),grant(a),kind=a.kind,bootstrap_state=journal.read(),values=values)
     else:
      plan=b['bootstrapPlan'] if a.command=='bootstrap' else json.loads(Path(a.activation_plan).read_text())
      # One advance per invocation; callers inspect waiting/paused state before retry.
      r=load('live_bootstrap').advance(plan,journal,api,grant(a),bundle_sha=b['bundleSHA256'],account_id=b['deploymentPolicy']['accountID'],new_attempt=getattr(a,'new_attempt',False) or a.command=='activate',resume_timeout=getattr(a,'resume_timeout',False),phase=phase)
      result={'status':r['status'],'steps':{k:v['phase'] for k,v in r['steps'].items()},'providerAcceptance':False}
  print(json.dumps(result,indent=2));return 0
 except (ValueError,KeyError,TypeError,OSError,__import__('subprocess').SubprocessError) as e:
  # Avoid surfacing input/credential/service response fragments in parser errors.
  print('Deployment command refused; check the private target, exact grant and workflow state. No automatic retry/adoption/deletion was attempted.',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
