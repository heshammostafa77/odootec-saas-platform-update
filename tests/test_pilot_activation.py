import copy,importlib.util,json,sys,tempfile,unittest
from pathlib import Path
from unittest.mock import patch
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
try:
 import deployment_common as C,pilot_activation as A,live_credentials as S
finally:sys.path.pop(0)
class PilotActivationTests(unittest.TestCase):
 def inputs(self):
  c,i,p=[json.loads((ROOT/n).read_text()) for n in ['examples/digitalocean.config.json','examples/installer.policy.json','examples/portal.policy.json']]
  c['storageClass']='odoo-platform-csi';descriptor=C.load('portal_config').compile_config(c,i,p)
  with tempfile.TemporaryDirectory() as t:
   root=Path(t)/'render';C.load('bootstrap').render(c,root)
   import subprocess,os,yaml
   r=subprocess.run(['helm','template',c['installation'],str(root/'chart'),'-n',c['platformNamespace'],'-f',str(root/'portal.bootstrap.values.json')],check=True,capture_output=True,text=True,env={**os.environ,'KUBECONFIG':str(root/'none')})
   objects=[o for o in yaml.safe_load_all(r.stdout) if o]
  scoped=C.load('live_bootstrap').CLUSTER_SCOPED
  for o in objects:
   o['metadata'].setdefault('labels',{})[A.LABEL]=c['installation']
   if o['kind'] not in scoped:o['metadata'].setdefault('namespace',c['platformNamespace'])
  source={'steps':[{'id':'portal','objects':objects},{'id':'cloudnative-pg','objects':[{'kind':'Deployment','metadata':{'name':'selected-cnpg','namespace':c['platformNamespace']}}]}]}
  b={'config':c,'descriptor':descriptor,'bootstrapPlan':source,'bundleSHA256':'a'*64,'portalPolicy':p,'installerPolicy':i,'deploymentPolicy':{'reviewedPortalPermissions':True}}
  state={'status':'complete','binding':{'bundleSHA256':'a'*64,'clusterUID':'cluster-uid'},'receipts':{'v1|ConfigMap|'+c['projectsNamespace']+'|'+c['installation']+'-cloud-reservations':{'uid':'journal-uid'}}}
  class API:
   cluster_uid='cluster-uid'
   def read(self,*_):return {'metadata':{'uid':'journal-uid'}}
  return b,state,API()
 def test_actual_maintained_activation_is_pilot_only_and_preserves_ui_and_state_receipt(self):
  b,state,api=self.inputs();r=A.plan(b,api,state);objects=r['steps'][0]['objects'];c=b['config'];dep=next(o for o in objects if o['kind']=='Deployment' and o['metadata']['name']==c['installation'])
  self.assertEqual(dep['spec']['replicas'],1);self.assertEqual(dep['spec']['strategy']['type'],'Recreate');self.assertEqual(dep['spec']['template']['spec']['containers'][0]['command'],['node','/app/cloud-live-server.mjs'])
  app=next(o for o in objects if o['kind']=='ConfigMap' and o['metadata']['name']==c['installation']+'-app');descriptor=json.loads(app['data']['cloud-live.json']);self.assertEqual(descriptor['runtime']['coordinator']['journalUID'],'journal-uid');self.assertEqual(descriptor['runtime']['mode'],'pilot')
  self.assertEqual(app['data']['projects.html'],(ROOT/'vendor/hmlab/chart/app/projects.html').read_text());self.assertFalse(r['providerAcceptance'])
  names={o['metadata']['name'] for o in objects};self.assertTrue({'build-maintenance','subscription-expired','project-build-snapshot-worker','project-import-worker','project-backup-worker','project-odoo-storage-metrics','project-odoo-proxy','project-https-redirect'}<=names)
  self.assertFalse(any(o['kind'] in ['Namespace','PersistentVolume','PersistentVolumeClaim','CronJob'] for o in objects))
  for o in objects:
   if o['kind'] in ['Role','ClusterRole']:
    self.assertFalse(any('*' in r['verbs'] or 'persistentvolumes' in r['resources'] and any(v in r['verbs'] for v in ['create','patch','delete']) for r in o['rules']))
 def test_incomplete_bootstrap_permission_review_or_replaced_journal_blocks(self):
  b,state,api=self.inputs()
  for change in ['incomplete','unreviewed','replaced']:
   current=copy.deepcopy(b);s=copy.deepcopy(state)
   if change=='incomplete':s['status']='waiting'
   if change=='unreviewed':current['deploymentPolicy']['reviewedPortalPermissions']=False
   if change=='replaced':s['receipts'][next(iter(s['receipts']))]['uid']='old'
   with self.assertRaises(ValueError):A.plan(current,api,s)
