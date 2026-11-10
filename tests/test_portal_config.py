import copy,importlib.util,json,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
s=importlib.util.spec_from_file_location('portal_config',ROOT/'scripts/portal_config.py');M=importlib.util.module_from_spec(s);s.loader.exec_module(M)
class PortalConfigTests(unittest.TestCase):
 def inputs(self):return [json.loads((ROOT/p).read_text()) for p in ['examples/digitalocean.config.json','examples/installer.policy.json','examples/portal.policy.json']]
 def test_selected_targets_contracts_and_all_releases_no_legacy_identity(self):
  c,i,p=self.inputs();r=M.compile_config(c,i,p);raw=json.dumps(r)
  self.assertFalse(r['productionTransportEnabled']);self.assertFalse(r['providerAcceptance']);self.assertFalse(r['destinationImagesVerified'])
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
 def test_permission_proposal_is_namespaced_and_never_active_or_inherited_pv_admin(self):
  s=importlib.util.spec_from_file_location('permissions',ROOT/'scripts/portal_permissions.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
  c,_,_=self.inputs();r=m.proposal(c);self.assertFalse(r['activationAllowed']);self.assertFalse(r['productionTransportEnabled'])
  role=r['objects'][0];self.assertEqual(role['metadata']['namespace'],c['projectsNamespace'])
  self.assertFalse(any('*' in x or x in ['persistentvolumes','volumeattachments'] for rule in role['rules'] for x in rule['resources']))
  self.assertTrue(any('pods/exec' in rule['resources'] for rule in role['rules']));self.assertTrue(any('Secret get/list' in x for x in r['reviewRequired']))
