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
    def test_saas_cutoff_counts_days_and_preserves_final_backups(self):
        now = datetime(2026, 11, 14, tzinfo=timezone.utc)
        records = [
            {'id': f'{kind}-{days}', 'type': kind, 'createdAt': (now-timedelta(days=days)).isoformat()}
            for kind in ('automatic', 'manual', 'rollback', 'update', 'final') for days in (9, 10, 11)
        ]
        self.assertEqual({r['id'] for r in worker.expired_backups(records, now, 10)},
                         {'automatic-11', 'manual-11', 'rollback-11', 'update-11'})
    def test_pre_update_backups_expire_after_seven_days_like_manual_ones(self):
        now = datetime(2026, 11, 14, tzinfo=timezone.utc)
        records = [{'id': f'update-{days}', 'type': 'update', 'createdAt': (now-timedelta(days=days)).isoformat()} for days in (6, 8)]
        self.assertEqual({r['id'] for r in worker.expired_backups(records, now)}, {'update-8'})
if __name__=='__main__':unittest.main()
