import copy
import importlib.util
import json
from pathlib import Path
import unittest

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('handover_cli',ROOT/'scripts/handover.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


class HandoverTests(unittest.TestCase):
    def setUp(self):
        self.queue={'schemaVersion':1,'constraints':{'digitalOceanCreationAuthorized':False,'existingOdooDataMigration':False,'livePortalChangesAuthorized':False},
            'tasks':[{'id':'1A','title':'first','status':'complete','dependsOn':[],'acceptance':'tests','evidence':'result','handover':'next'},
                     {'id':'1B','title':'second','status':'complete','dependsOn':['1A'],'acceptance':'tests','evidence':'result','handover':'next'},
                     {'id':'1C','title':'third','status':'pending','dependsOn':['1B'],'acceptance':'tests','handover':'next'}]}

    def test_queue_names_exact_next_package_and_preserves_scope(self):
        result=m.report(self.queue)
        self.assertEqual(result['next']['id'],'1C')
        self.assertFalse(result['cloudCreationAuthorized'])
        self.assertEqual(result['completed'],2)

    def test_duplicate_or_forward_dependencies_are_rejected(self):
        for change in [lambda q:q['tasks'][1].update(id='1A'),lambda q:q['tasks'][0].update(dependsOn=['3A'])]:
            q=copy.deepcopy(self.queue);change(q)
            with self.assertRaises(ValueError):m.report(q)

    def test_completion_needs_dependency_and_evidence(self):
        q=copy.deepcopy(self.queue);q['tasks'][2]['status']='complete'
        with self.assertRaises(ValueError):m.report(q)
        q['tasks'][2]['evidence']='synthetic test result';q['tasks'][0]['status']='pending'
        with self.assertRaises(ValueError):m.report(q)

    def test_scope_cannot_be_silently_changed_in_queue(self):
        self.queue['constraints']['digitalOceanCreationAuthorized']=True
        with self.assertRaises(ValueError):m.report(self.queue)

    def test_future_laptop_can_advance_to_next_dependency_without_chat_history(self):
        for task in self.queue['tasks']:
            task['status']='complete';task['evidence']='reviewed source/test commit'
        self.assertIsNone(m.report(self.queue)['next'])

    def test_committed_queue_remains_valid_without_fixed_progress_count(self):
        queue=json.loads((ROOT/'docs/WORK-PACKAGES.json').read_text())
        result=m.report(queue)
        self.assertGreater(result['total'],0)
        self.assertLessEqual(result['completed'],result['total'])
