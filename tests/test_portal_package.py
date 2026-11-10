import importlib.util
from pathlib import Path
import tempfile
import unittest
ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('package',ROOT/'scripts/portal_package.py');P=importlib.util.module_from_spec(spec);spec.loader.exec_module(P)
class PackageTests(unittest.TestCase):
 def test_reproducible_archive_and_complete_terminal_addons_ui_tests(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);a=P.package(root/'a');b=P.package(root/'b')
   self.assertEqual(a,b)
   self.assertEqual(P.archive(root/'a',root/'a.tgz'),P.archive(root/'b',root/'b.tgz'))
   self.assertTrue(any('LICENSE' in f for f in a['files']))
   self.assertIn('chart/terminal/xterm.js.gz',a['files']);self.assertIn('tests/history-layout.test.mjs',a['files'])
   self.assertFalse(a['productionTransportEnabled']);self.assertTrue(a['uiAssetsUnchanged'])
   self.assertEqual(set(a['packagedNodeTests'])|set(a['baselineOnlyNodeTests']),{x.name for x in (ROOT/'vendor/hmlab/tests').glob('*.test.mjs')})
 def test_changed_extra_or_missing_files_refused(self):
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);P.package(root/'p');file=root/'p/chart/app/projects.html';file.write_text('changed')
   with self.assertRaises(ValueError):P.verify(root/'p')
   file.unlink()
   with self.assertRaises(ValueError):P.verify(root/'p')
 def test_upstream_extra_file_or_symlink_never_packaged(self):
  import shutil
  with tempfile.TemporaryDirectory() as t:
   root=Path(t);shutil.copytree(ROOT/'vendor/hmlab',root/'source',ignore=shutil.ignore_patterns('__pycache__'))
   (root/'source/chart/private-extra').write_text('not approved')
   with self.assertRaises(ValueError):P.overlay().verify(root/'source')
