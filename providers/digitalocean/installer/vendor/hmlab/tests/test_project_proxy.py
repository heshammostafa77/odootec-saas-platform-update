import copy
import importlib.util
from pathlib import Path
import unittest
spec=importlib.util.spec_from_file_location('proxy_migration',Path(__file__).resolve().parents[1]/'scripts/apply-project-proxy.py')
module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)

class ProxyMigrationTests(unittest.TestCase):
 def test_preserves_route_filters_and_backend_ownership(self):
  rules=[{'matches':[{'path':{'type':'Exact','value':'/healthz'}}],'filters':[{'type':'RequestRedirect'}]},
         {'matches':[{'path':{'type':'PathPrefix','value':'/'}}],'backendRefs':[{'name':'app-odoo','port':80,'weight':1}],
          'filters':[{'type':'ResponseHeaderModifier','responseHeaderModifier':{'set':[{'name':'X-Test','value':'kept'}]}}]}]
  before=copy.deepcopy(rules);result=module.upgrade_rules(rules)
  self.assertEqual(rules,before)
  self.assertEqual(result[0],rules[0])
  self.assertEqual(result[1]['backendRefs'],rules[1]['backendRefs'])
  self.assertEqual(result[1]['filters'],rules[1]['filters'])
  self.assertEqual(result[1]['timeouts']['request'],'0s')
  self.assertEqual(result[2]['timeouts']['request'],'900s')
  self.assertEqual(module.upgrade_rules(result),result)
 def test_refuses_custom_route_matching(self):
  with self.assertRaises(ValueError):module.upgrade_rules([{'matches':[{'path':{'type':'PathPrefix','value':'/custom'}}],'backendRefs':[{'name':'custom'}]}])
