import importlib.util
from pathlib import Path
import tempfile
import unittest
spec=importlib.util.spec_from_file_location('snapshot_guard',Path(__file__).parents[1]/'chart/app/snapshot-guard.py')
guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
class GuardTests(unittest.TestCase):
    def test_headroom_and_budget(self):
        with tempfile.TemporaryDirectory() as d:
            guard.check_space(d,1024,2*1024**3,available_bytes=1900*1024**2)
            with self.assertRaisesRegex(RuntimeError,'rollback filesystem'):
                guard.check_space(d,1024,128*1024*1024,available_bytes=30*1024*1024)
    def test_existing_recovery_files_are_preserved(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'recovery.dump';f.write_bytes(b'known recovery snapshot')
            with self.assertRaisesRegex(RuntimeError,'Rollback volume'):
                guard.check_space(d,1024,1024,available_bytes=10**9)
            self.assertEqual(f.read_bytes(),b'known recovery snapshot')
    def test_prune_keeps_recent_rollback_dumps_and_drops_check_leftovers(self):
        import os
        with tempfile.TemporaryDirectory() as d:
            names=['build-a-production.dump','build-b-production.dump','build-c-production.dump']
            for age,name in enumerate(reversed(names)):
                f=Path(d)/name;f.write_bytes(b'x');os.utime(f,(1000-age,1000-age))
            for name in ['build-c-check.dump','build-d-check.tmp','build-c-restore.list','build-e-production.tmp','notes.txt']:
                (Path(d)/name).write_bytes(b'x')
            removed=guard.prune(d,2)
            self.assertEqual(sorted(p.name for p in Path(d).iterdir()),['build-c-production.dump','notes.txt'])
            self.assertIn('build-a-production.dump',removed)
            guard.prune(d,3)
            self.assertTrue((Path(d)/'build-c-production.dump').exists())
if __name__=='__main__':unittest.main()
