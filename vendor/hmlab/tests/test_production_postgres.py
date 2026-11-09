import importlib.util
import json
from pathlib import Path
import subprocess
import unittest
spec=importlib.util.spec_from_file_location('production_postgres',Path(__file__).resolve().parents[1]/'scripts/apply-production-postgres.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class ProductionPostgresTests(unittest.TestCase):
 def test_preserves_database_configuration_except_reviewed_resources_and_parameters(self):
  original={'instances':1,'resources':m.helpers.budgets(0)['postgres'],'storage':{'size':'10Gi'},'postgresql':{'parameters':{'archive_timeout':'5min','ssl_min_protocol_version':'TLSv1.3'}},'bootstrap':{'initdb':{'database':'odoo'}}}
  updated=m.desired_database_spec(original)
  self.assertEqual(updated['resources'],m.RESOURCES)
  self.assertEqual(updated['postgresql']['parameters']['shared_buffers'],'512MB')
  self.assertEqual(updated['postgresql']['parameters']['ssl_min_protocol_version'],'TLSv1.3')
  self.assertEqual(updated['bootstrap'],original['bootstrap'])
  self.assertEqual(updated['storage'],original['storage'])
  self.assertEqual(original['resources']['limits']['memory'],'1Gi')
 def test_rejects_unreviewed_current_profiles_and_replica_counts(self):
  for original in [{'instances':2,'resources':m.helpers.budgets(0)['postgres']},{'instances':1,'resources':{'limits':{'memory':'8Gi'}}}]:
   with self.assertRaises(ValueError):m.desired_database_spec(original)
 def test_administrator_profile_matches_new_project_defaults(self):
  root=Path(__file__).resolve().parents[1]
  output=subprocess.check_output(['node','--input-type=module','-e',"import {productionResources,productionPostgresParameters} from './chart/app/staging-capacity.mjs'; console.log(JSON.stringify([productionResources.database,productionPostgresParameters]));"],cwd=root,text=True)
  self.assertEqual(json.loads(output),[m.RESOURCES,m.PARAMETERS])
