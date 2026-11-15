import copy,importlib.util,unittest
from pathlib import Path
s=importlib.util.spec_from_file_location('envoy_migration',Path(__file__).parents[3]/'scripts/apply-envoy-lifecycle.py');m=importlib.util.module_from_spec(s);s.loader.exec_module(m)
class EnvoyMigration(unittest.TestCase):
 def test_only_proxy_layout_changes_and_original_remains(self):
  old={'replicas':1,'selector':{'matchLabels':{'project':'a'}},'template':{'metadata':{'annotations':{'git':'sha'}},'spec':{'initContainers':[{'name':'source','args':['copy only']}],'containers':[{'name':'odoo','args':['odoo','--workers=4','--http-interface=127.0.0.1'],'env':[{'name':'HOST','value':'a-db-rw'}],'resources':{'limits':{'memory':'2Gi'}},'volumeMounts':[{'name':'source'}]},{'name':'gateway'}],'volumes':[{'name':'gateway'},{'name':'source'}]}}}
  before=copy.deepcopy(old);new=m.direct_spec(old);self.assertEqual(old,before);self.assertEqual(new['selector'],old['selector']);p=new['template']['spec'];self.assertEqual(p['initContainers'],old['template']['spec']['initContainers']);self.assertEqual(len(p['containers']),1);o=p['containers'][0];self.assertIn('--workers=4',o['args']);self.assertIn('--http-interface=0.0.0.0',o['args']);self.assertEqual(o['env'],old['template']['spec']['containers'][0]['env']);self.assertEqual(o['resources'],old['template']['spec']['containers'][0]['resources']);self.assertEqual(o['readinessProbe']['httpGet']['port'],8069);self.assertEqual(p['volumes'],[{'name':'source'}])
 def test_unknown_sidecar_layout_fails_closed(self):
  with self.assertRaises(ValueError):m.direct_spec({'template':{'spec':{'containers':[{'name':'odoo'},{'name':'custom'}]}}})
