import copy,json,unittest
from datetime import datetime,timezone,timedelta
from pathlib import Path
from test_dependencies import load,ROOT
p=load('preflight')
def fixture():
 c=json.loads((ROOT/'examples/digitalocean.config.json').read_text());lock=p.module('dependencies').lock()
 o={'schemaVersion':2,'inventoryComplete':True,'workers':[{'uid':'worker-'+str(i),'hostname':'worker-'+str(i),'ready':True,'pressured':False,'os':'linux','arch':'amd64'} for i in range(3)],'context':c['context'],'clusterUID':'synthetic-future-cluster','capturedAt':datetime.now(timezone.utc).isoformat(),'kubernetesVersion':'1.36.2','tools':{'helm':'4.3.1','kubectl':'1.36.2','python':'3.14.0','node':'26.4.0'},'apis':sorted(p.APIS),'permissions':sorted(p.PERMISSIONS),'storageClass':{'name':c['storageClass'],'uid':'class-uid','driver':'dobs.csi.digitalocean.com','reclaimPolicy':'Delete','volumeBindingMode':'WaitForFirstConsumer','allowVolumeExpansion':True},'quotas':{ns:{**floors,'reviewed':True,'buildScratchReviewed':True} for ns,floors in p.quota_floors(c).items()},'components':{a['id']:{'installation':c['installation'],'version':a['version'],'ready':True,'uid':'synthetic-'+a['id'],'resourceVersion':'1','artifactSHA256':a['sha256'],'image':p.module('dependency_images').pin(p.CONTROLLERS[a['id']],lock)} for a in lock['artifacts'] if a['kind']=='helm'},'namespaces':{n:{'installation':c['installation'],'uid':'synthetic-'+n} for n in [c['platformNamespace'],c['projectsNamespace']]}}
 return c,o
class PreflightTests(unittest.TestCase):
 def test_owned_ready_inventory_passes_without_apply_permission(self):
  c,o=fixture();r=p.check(c,o);self.assertTrue(r['passed']);self.assertFalse(r['applyReady']);self.assertFalse(r['liveReadExecuted'])
 def test_missing_or_foreign_components_are_never_adopted(self):
  c,o=fixture();o['components'].pop('cert-manager');self.assertIn({'component':'cert-manager','action':'missing-install-review'},p.check(c,o)['actions'])
  o['components']['cloudnative-pg']['installation']='foreign';self.assertFalse(p.check(c,o)['passed'])
 def test_target_freshness_tool_api_quota_storage_version_and_namespace_guards(self):
  c,original=fixture()
  for mutate in [lambda o:o.update(context='other'),lambda o:o.update(clusterUID=None),lambda o:o.update(capturedAt=(datetime.now(timezone.utc)-timedelta(minutes=10)).isoformat()),lambda o:o['tools'].update(helm='2.9.0'),lambda o:o.update(apis=[]),lambda o:o.update(permissions=[]),lambda o:o['storageClass'].update(reclaimPolicy='Retain'),lambda o:o['quotas'][c['projectsNamespace']].update(pvcFree=0),lambda o:o['components']['barman-cloud'].update(version='latest'),lambda o:o['namespaces'][c['platformNamespace']].update(installation='foreign')]:
   with self.subTest(mutate=mutate):
    o=copy.deepcopy(original);mutate(o);self.assertFalse(p.check(c,o)['passed'])

 def test_replaced_uid_and_incomplete_inventory_fail_closed(self):
  c,o=fixture();self.assertFalse(p.check(c,o,expected_cluster_uid='other-cluster')['passed'])
  o['inventoryComplete']=False;self.assertFalse(p.check(c,o)['passed'])
 def test_unknown_image_and_shared_owner_are_not_automatic_upgrades(self):
  c,o=fixture();o['components']['cloudnative-pg']['image']='ghcr.io/cloudnative-pg/cloudnative-pg:latest';self.assertFalse(p.check(c,o)['passed'])
 def test_missing_component_is_plan_action_not_readiness(self):
  c,o=fixture();o['components'].pop('monitoring');r=p.check(c,o);self.assertTrue(r['passed']);self.assertFalse(r['prerequisitesReady']);self.assertFalse(r['applyReady'])
 def test_worker_pressure_skew_and_namespace_quota_boundaries(self):
  c,original=fixture()
  for mutate in [lambda o:o['workers'][0].update(pressured=True),lambda o:o['workers'][0].update(arch='arm64'),lambda o:o['workers'][1].update(uid=o['workers'][0]['uid']),lambda o:o['tools'].update(kubectl='1.38.0'),lambda o:o['tools'].update(helm='4.1.0'),lambda o:o['quotas'][c['platformNamespace']].update(memoryMiFree=1),lambda o:o['quotas'][c['projectsNamespace']].update(buildScratchReviewed=False)]:
   with self.subTest(mutate=mutate):
    o=copy.deepcopy(original);mutate(o);self.assertFalse(p.check(c,o)['passed'])
