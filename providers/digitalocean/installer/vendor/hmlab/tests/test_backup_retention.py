import importlib.util
from pathlib import Path
import unittest
from datetime import datetime,timedelta,timezone
spec=importlib.util.spec_from_file_location('backup_worker',Path(__file__).parents[1]/'chart/app/backup-worker.py')
worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
class Retention(unittest.TestCase):
    def test_gfs_keeps_recent_daily_and_older_weekly_monthly(self):
        now=datetime(2026,11,7,tzinfo=timezone.utc)
        records=[{'id':str(i),'createdAt':(now-timedelta(days=i)).isoformat()} for i in range(240)]
        keep=worker.retained_automatic(records)
        self.assertTrue(set(map(str,range(7))).issubset(keep))
        self.assertLessEqual(len(keep),14)
        self.assertEqual(len(keep),14)
        self.assertTrue(any(int(i)>60 for i in keep))
    def test_multiple_backups_same_day_do_not_consume_daily_slots(self):
        records=[{'id':str(i),'createdAt':'2026-11-07T%02d:00:00+00:00'%i} for i in range(20)]
        self.assertEqual(worker.retained_automatic(records),{'19'})
if __name__=='__main__':unittest.main()
