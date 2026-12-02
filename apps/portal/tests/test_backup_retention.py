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
    def test_one_policy_for_every_project_and_final_backups_are_never_pruned(self):
        now = datetime(2026, 11, 14, tzinfo=timezone.utc)
        records = [
            {'id': f'{kind}-{days}', 'type': kind, 'createdAt': (now-timedelta(days=days)).isoformat()}
            for kind in ('automatic', 'manual', 'rollback', 'update', 'import', 'final') for days in (6, 8, 40)
        ]
        expired = {r['id'] for r in worker.expired_backups(records, now)}
        self.assertEqual({i for i in expired if not i.startswith('automatic')},
                         {'manual-8', 'manual-40', 'rollback-8', 'rollback-40', 'update-8', 'update-40', 'import-8', 'import-40'})
        self.assertNotIn('automatic-6', expired)
        self.assertFalse(any(i.startswith('final') for i in expired))
    def test_pre_update_backups_expire_after_seven_days_like_manual_ones(self):
        now = datetime(2026, 11, 14, tzinfo=timezone.utc)
        records = [{'id': f'update-{days}', 'type': 'update', 'createdAt': (now-timedelta(days=days)).isoformat()} for days in (6, 8)]
        self.assertEqual({r['id'] for r in worker.expired_backups(records, now)}, {'update-8'})
    def test_branch_change_backups_are_kept_ninety_days(self):
        now = datetime(2026, 12, 1, tzinfo=timezone.utc)
        records = [{'id': f'branch-change-{days}', 'type': 'branch-change', 'createdAt': (now-timedelta(days=days)).isoformat()} for days in (8, 89, 91)]
        self.assertEqual({r['id'] for r in worker.expired_backups(records, now)}, {'branch-change-91'})
    def test_before_upgrade_backups_are_kept_ninety_days(self):
        now = datetime(2026, 12, 2, tzinfo=timezone.utc)
        records = [{'id': f'upgrade-{days}', 'type': 'upgrade', 'createdAt': (now-timedelta(days=days)).isoformat()} for days in (8, 89, 91)]
        self.assertEqual({r['id'] for r in worker.expired_backups(records, now)}, {'upgrade-91'})
if __name__=='__main__':unittest.main()
