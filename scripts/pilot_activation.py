"""Build an explicit pilot-only activation plan. No API writes or credentials."""
import copy,json
from deployment_common import Refused,digest,load
LABEL='odoo-platform.io/installation'
def plan(bundle,api,state):
 c=bundle['config'];install=c['installation'];ns=c['platformNamespace'];projects=c['projectsNamespace']
 if not bundle['deploymentPolicy']['reviewedPortalPermissions'] or state.get('status')!='complete' or state['binding']['bundleSHA256']!=bundle['bundleSHA256'] or state['binding']['clusterUID']!=api.cluster_uid:raise Refused('Completed bound bootstrap and explicit portal-permission review required')
 source=bundle['bootstrapPlan'];objects=copy.deepcopy(next(x for x in source['steps'] if x['id']=='portal')['objects'])
 descriptor=copy.deepcopy(bundle['descriptor']);journal=install+'-cloud-reservations';receipt=state['receipts'].get('v1|ConfigMap|'+projects+'|'+journal)
 if not receipt:raise Refused('Original reservation journal receipt is missing')
 observed=api.read(('v1','ConfigMap',projects,journal))
 if observed['metadata']['uid']!=receipt['uid']:raise Refused('Reservation journal was replaced')
 operator=next(x for step in source['steps'] if step['id']=='cloudnative-pg' for x in step['objects'] if x['kind']=='Deployment')
 capacity=descriptor['capacity']
 descriptor['runtime']={'mode':'pilot','context':c['context'],'clusterUID':api.cluster_uid,'platformNamespace':ns,'coordinator':{
  'installation':install,'namespace':projects,'clusterUID':api.cluster_uid,'journalName':journal,'journalUID':receipt['uid'],'operatorNamespace':operator['metadata']['namespace'],'operatorDeployment':operator['metadata']['name'],'operatorContainer':'manager',
  'policy':{'driver':'dobs.csi.digitalocean.com','storageClass':c['storageClass'],'maxAgeSeconds':capacity['maxAgeSeconds'],'maxPerProject':capacity['maxStagingPerProject'],'maxTotal':capacity['maxStagingTotal'],'reserve':capacity['reserve']}}}
 # Append manifests from the maintained source, not legacy lab PV/role templates.
 import tempfile
 from pathlib import Path
 with tempfile.TemporaryDirectory() as t:
  chart=Path(t)/'chart';load('cloud_overlay').render(chart)
  app=next(x for x in objects if x['kind']=='ConfigMap' and x['metadata']['name']==install+'-app')
  app['data']['cloud-live.json']=json.dumps(descriptor,separators=(',',':'))
  for name,files in {'project-backup-worker':{'backup.py':'backup-worker.py','primary_guard.py':'primary_guard.py','build_snapshot.py':'build_snapshot.py','manual_archive.py':'manual_archive.py'},'project-import-worker':{'import.py':'import-worker.py','primary_guard.py':'primary_guard.py','build_snapshot.py':'build_snapshot.py','manual_archive.py':'manual_archive.py'},'project-build-snapshot-worker':{'build_snapshot.py':'build_snapshot.py','primary_guard.py':'primary_guard.py'}}.items():
   objects.append({'apiVersion':'v1','kind':'ConfigMap','metadata':{'name':name,'namespace':projects,'labels':{LABEL:install}},'data':{key:(chart/'app'/file).read_text() for key,file in files.items()}})
  # The shared addon/proxy/maintenance/query ConfigMaps are needed by actual workloads.
  import yaml
  for file in ['project-provisioning.yaml','project-proxy-policy.yaml']:
   # Rendering legacy templates would also emit lab roles/namespace settings.
   # Extract reviewed shared support/proxy resources, excluding lab roles and policies.
   import subprocess,os
   # Keep legacy lifecycle disabled while rendering selected shared assets.
   args=['helm','template',install,str(chart),'-n',ns,'--set','auth.existingSecret='+c['secretRefs']['bootstrap'],'--set','github.provisioning.namespace='+projects,'--set','github.provisioning.existingSecret='+c['secretRefs']['connect'],'--set','github.provisioning.nginxImage='+bundle['portalPolicy']['images']['nginx'],'--set','baseDomain='+c['baseDomain'],'--set','gateway.enabled=true','--set','gateway.name='+install+'-gateway','--set','gateway.namespace='+ns,'--set','github.provisioning.proxy.envoyPolicy=true','--set','github.provisioning.proxy.redirectHTTP=true','--show-only','templates/'+file]
   rendered=subprocess.run(args,capture_output=True,text=True,check=True,env={**os.environ,'KUBECONFIG':str(Path(t)/'none')})
   for o in yaml.safe_load_all(rendered.stdout):
    if o and o['kind'] in ['ConfigMap','Deployment','Service','BackendTrafficPolicy','HTTPRoute']:
     o['metadata'].setdefault('namespace',projects);o['metadata'].setdefault('labels',{})[LABEL]=install
     if not any(x['kind']==o['kind'] and x['metadata']['name']==o['metadata']['name'] and x['metadata'].get('namespace')==o['metadata']['namespace'] for x in objects):
      if o['kind']=='Deployment':
       support=o['spec']['template'];support.setdefault('metadata',{}).setdefault('labels',{})[LABEL]=install
       support['spec']['imagePullSecrets']=[{'name':c['registry']['pullSecret']}]
       for container in support['spec']['containers']:container.setdefault('resources',{'requests':{'cpu':'10m','memory':'16Mi','ephemeral-storage':'64Mi'},'limits':{'cpu':'200m','memory':'64Mi','ephemeral-storage':'256Mi'}})
      objects.append(o)
 dep=next(x for x in objects if x['kind']=='Deployment');pod=dep['spec']['template']['spec'];container=pod['containers'][0];container['command']=['node','/app/cloud-live-server.mjs']
 for key,name in {'app-id':'GITHUB_APP_ID','client-id':'GITHUB_CLIENT_ID','client-secret':'GITHUB_CLIENT_SECRET','private-key':'GITHUB_PRIVATE_KEY','webhook-secret':'GITHUB_WEBHOOK_SECRET'}.items():container['env'].append({'name':name,'valueFrom':{'secretKeyRef':{'name':c['github']['existingSecret'],'key':key}}})
 for name,secret,key in [('PROJECT_CONNECT_KEY',c['secretRefs']['connect'],'signing-key'),('BACKUP_ACCESS_KEY_ID',c['backup']['existingSecret'],'ACCESS_KEY_ID'),('BACKUP_ACCESS_SECRET_KEY',c['backup']['existingSecret'],'ACCESS_SECRET_KEY')]:container['env'].append({'name':name,'valueFrom':{'secretKeyRef':{'name':secret,'key':key}}})
 for name,path in [('POD_NAME','metadata.name'),('POD_UID','metadata.uid')]:container['env'].append({'name':name,'valueFrom':{'fieldRef':{'fieldPath':path}}})
 trust=bundle['installerPolicy']['backupTrust']
 if trust['mode']=='secretCA':
  pod['volumes'].append({'name':'backup-ca','secret':{'secretName':trust['caSecret'],'items':[{'key':trust['caKey'],'path':'ca.crt'}]}});container['volumeMounts'].append({'name':'backup-ca','mountPath':'/backup-ca','readOnly':True})
 dep['spec']['template'].setdefault('metadata',{}).setdefault('annotations',{})['odoo-platform.io/pilot-descriptor']=digest(descriptor)
 permissions=load('portal_permissions').proposal(c)['objects'];permissions[0]['rules'][0]['resources']+=['resourcequotas','limitranges']
 for obj in permissions:obj['metadata'].setdefault('labels',{})[LABEL]=install
 objects+=permissions
 clusterrole={'apiVersion':'rbac.authorization.k8s.io/v1','kind':'ClusterRole','metadata':{'name':install+'-pilot-telemetry','labels':{LABEL:install}},'rules':[{'apiGroups':[''],'resources':['nodes/proxy'],'verbs':['get']} ]}
 objects+=[clusterrole,{'apiVersion':clusterrole['apiVersion'],'kind':'ClusterRoleBinding','metadata':{'name':clusterrole['metadata']['name'],'labels':{LABEL:install}},'roleRef':{'apiGroup':'rbac.authorization.k8s.io','kind':'ClusterRole','name':clusterrole['metadata']['name']},'subjects':[{'kind':'ServiceAccount','name':install,'namespace':ns}]}]
 # Read the selected operator Deployment without namespace-wide mutation privileges.
 objects += [{'apiVersion':'rbac.authorization.k8s.io/v1','kind':'Role','metadata':{'name':install+'-pilot-operator-read','namespace':ns,'labels':{LABEL:install}},'rules':[{'apiGroups':['apps'],'resources':['deployments'],'verbs':['get'],'resourceNames':[operator['metadata']['name'],install]}]},
  {'apiVersion':'rbac.authorization.k8s.io/v1','kind':'RoleBinding','metadata':{'name':install+'-pilot-operator-read','namespace':ns,'labels':{LABEL:install}},'roleRef':{'apiGroup':'rbac.authorization.k8s.io','kind':'Role','name':install+'-pilot-operator-read'},'subjects':[{'kind':'ServiceAccount','name':install,'namespace':ns}]}]
 # Deployment comes last, after its ConfigMaps/roles have been created.
 objects=[o for o in objects if o is not dep]+[dep]
 return {'schemaVersion':1,'context':c['context'],'installation':install,'applyEnabled':False,'providerAcceptance':False,'steps':[{'id':'pilot-runtime','dependsOn':[],'objects':objects,'secretReferences':[],'timeoutSeconds':600,'ready':{'type':'portal-https-and-target-identity','host':'portal.'+c['baseDomain']}}]}
