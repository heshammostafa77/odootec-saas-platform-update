import importlib.util
from pathlib import Path
import tempfile
import unittest
spec=importlib.util.spec_from_file_location('snapshot_guard',Path(__file__).parents[1]/'chart/app/snapshot-guard.py')
guard=importlib.util.module_from_spec(spec);spec.loader.exec_module(guard)
class GuardTests(unittest.TestCase):
    def test_headroom_and_budget(self):
        with tempfile.TemporaryDirectory() as d:
            guard.check_space(d,1024,128*1024*1024,20*1024*1024,available_bytes=256*1024*1024)
            with self.assertRaisesRegex(RuntimeError,'Worker disk'):
                guard.check_space(d,1024,128*1024*1024,20*1024*1024,available_bytes=30*1024*1024)
    def test_existing_recovery_files_are_preserved(self):
        with tempfile.TemporaryDirectory() as d:
            f=Path(d)/'recovery.dump';f.write_bytes(b'known recovery snapshot')
            with self.assertRaisesRegex(RuntimeError,'Rollback volume'):
                guard.check_space(d,1024,1024,0,available_bytes=10**9)
            self.assertEqual(f.read_bytes(),b'known recovery snapshot')
if __name__=='__main__':unittest.main()
