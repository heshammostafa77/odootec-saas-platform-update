import copy,importlib.util,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
s=importlib.util.spec_from_file_location('portal_config',ROOT/'scripts/portal_config.py');M=importlib.util.module_from_spec(s);s.loader.exec_module(M)
class PortalConfigTests(unittest.TestCase):
 def inputs(self):return [json.loads((ROOT/p).read_text()) for p in ['examples/digitalocean.config.json','examples/installer.policy.json','examples/portal.policy.json']]
 def test_selected_targets_contracts_and_all_releases_no_legacy_identity(self):
  c,i,p=self.inputs();r=M.compile_config(c,i,p);raw=json.dumps(r)
  self.assertFalse(r['providerAcceptance']);self.assertFalse(r['destinationImagesVerified'])
  self.assertNotIn('odootec.com',raw);self.assertNotIn('178586792',raw);self.assertEqual(r['config']['owner'],'your-account')
  self.assertEqual(len(r['config']['provisioning']['odooReleases']),3)
  self.assertTrue(all(x['image'].startswith(c['registry']['destination']+'/') and '@sha256:' in x['image'] for x in r['config']['provisioning']['odooReleases']))
  self.assertEqual(r['config']['provisioning']['databaseInstances'],3);self.assertIn('pluginImage',r['contracts']['production'])
 def test_unknown_fields_inline_secrets_wrong_registry_and_metric_scope_fail(self):
  c,i,p=self.inputs()
  for edit in [lambda p:p.update(password='synthetic'),lambda p:p['github'].update(token='synthetic'),lambda p:p['images'].update(nginx='nginx:latest'),lambda p:p['monitoring'].update(prometheusUrl='http://other.namespace.svc:9090'),lambda p:p['github'].update(allowedUsers=['someone-else']),lambda p:p['capacity'].update(maxStagingPerProject=0)]:
   with self.subTest(edit=edit):
    changed=copy.deepcopy(p);edit(changed)
    with self.assertRaises(ValueError):M.compile_config(c,i,changed)
 def test_settings_select_the_shared_portal_cloud_modes(self):
  c,i,p=self.inputs();settings=M.compile_config(c,i,p)['config']['provisioning']
  self.assertEqual(settings['storage'],{'mode':'csi'});self.assertEqual(settings['buildBackups'],{'target':'objectStore'})
  self.assertFalse(settings['checkLocalCapacity']);self.assertEqual(settings['stagingCapacity']['databaseInstances'],1)
  self.assertEqual(settings['stagingCapacity']['maxPerProject'],p['capacity']['maxStagingPerProject'])
  self.assertNotIn('image',settings['backups']);self.assertNotIn('buildSnapshots',settings);self.assertNotIn('cloudNetwork',settings)
