"""Tests for the read-only cluster / replication / backup textfile writer (outputs captured from hmlab2 and hmlab3)."""
import importlib.util
import pathlib
import unittest

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('cluster_health', HERE.parent / 'cluster-health-textfile.py')
cluster_health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(cluster_health)

QUORUM = """Quorum information
------------------
Date:             Wed Dec  2 16:41:53 2026
Quorum provider:  corosync_votequorum
Nodes:            2
Node ID:          1
Ring ID:          1.9
Quorate:          Yes

Votequorum information
----------------------
Expected votes:   3
Highest expected: 3
Total votes:      3
Quorum:           2
Flags:            Quorate Qdevice

Membership information
----------------------
    Nodeid      Votes    Qdevice Name
         1          1    A,V,NMW hmpve (local)
         2          1    A,V,NMW hmlab3
         0          1            Qdevice
"""


def metrics(lines):
    return dict(line.rsplit(' ', 1) for line in lines)


class ClusterTest(unittest.TestCase):
    def test_quorum_and_qdevice_vote(self):
        m = metrics(cluster_health.quorum_lines(QUORUM))
        self.assertEqual(m, {'hmlab_cluster_quorate': '1', 'hmlab_cluster_expected_votes': '3', 'hmlab_cluster_total_votes': '3',
                             'hmlab_cluster_quorum_votes': '2', 'hmlab_cluster_qdevice_votes': '1'})
        lost = QUORUM.replace('Quorate:          Yes', 'Quorate:          No').replace('         0          1            Qdevice',
                                                                                     '         0          0            Qdevice')
        m = metrics(cluster_health.quorum_lines(lost))
        self.assertEqual((m['hmlab_cluster_quorate'], m['hmlab_cluster_qdevice_votes']), ('0', '0'))

    def test_cluster_nodes(self):
        m = metrics(cluster_health.cluster_lines([
            {'id': 'cluster', 'name': 'hmlab', 'nodes': 2, 'quorate': 1, 'type': 'cluster'},
            {'id': 'node/hmpve', 'ip': '10.0.0.70', 'name': 'hmpve', 'nodeid': 1, 'online': 1, 'type': 'node'},
            {'id': 'node/hmlab3', 'ip': '10.0.0.90', 'name': 'hmlab3', 'nodeid': 2, 'online': 0, 'type': 'node'}]))
        self.assertEqual(m['hmlab_cluster_info{cluster="hmlab"}'], '1')
        self.assertEqual(m['hmlab_cluster_node_online{node="hmlab3",nodeid="2",ip="10.0.0.90"}'], '0')

    def test_guests_skip_templates(self):
        lines = cluster_health.guest_lines([{'vmid': 201, 'name': 'k8s-cp01', 'node': 'hmpve', 'status': 'running', 'type': 'qemu'},
                                            {'vmid': 9000, 'name': 'tpl', 'node': 'hmpve', 'status': 'stopped', 'template': 1}])
        self.assertEqual(lines, ['hmlab_guest_running{vmid="201",name="k8s-cp01",node="hmpve",type="qemu"} 1'])


class ReplicationTest(unittest.TestCase):
    def test_jobs_before_and_after_first_sync(self):
        jobs = [{'guest': 201, 'id': '201-0', 'last_sync': 1796222281, 'last_try': 1796222281, 'duration': 292.198188,
                 'fail_count': 0, 'next_sync': 1796222700, 'schedule': '*/15', 'target': 'hmlab3'},
                {'guest': 203, 'id': '203-0', 'last_sync': 0, 'last_try': 0, 'next_sync': 900, 'fail_count': 2,
                 'error': 'command zfs send failed', 'schedule': '*/15', 'target': 'hmlab3', 'pid': 42}]
        m = metrics(cluster_health.replication_lines(jobs, {'201': 'k8s-cp01'}))
        self.assertIn('hmlab_replication_info{id="201-0",guest="201",name="k8s-cp01",target="hmlab3",schedule="*/15",disabled="0"}', m)
        self.assertEqual(m['hmlab_replication_last_sync_timestamp_seconds{id="201-0"}'], '1796222281')
        self.assertEqual(m['hmlab_replication_duration_seconds{id="201-0"}'], '292.198188')
        # Never synced: no last sync or try, and next_sync=900 is not a time.
        for metric in ('last_sync_timestamp_seconds', 'last_try_timestamp_seconds', 'next_sync_timestamp_seconds'):
            self.assertNotIn(f'hmlab_replication_{metric}{{id="203-0"}}', m)
        self.assertEqual(m['hmlab_replication_fail_count{id="203-0"}'], '2')
        self.assertEqual(m['hmlab_replication_running{id="203-0"}'], '1')
        self.assertEqual(m['hmlab_replication_error{error="command zfs send failed",id="203-0"}'], '1')


class ReplicationFilesTest(unittest.TestCase):
    CONFIG = """local: 201-0
\tcomment to hmlab3
\ttarget hmlab3
\tschedule */15
\tsource hmpve

local: 203-0
\ttarget hmlab3
\tschedule */15
\tsource hmpve

local: 301-0
\ttarget hmpve
\tsource hmlab3
"""

    def test_jobs_of_this_node_with_their_state(self):
        state = {'201': {'local/hmlab3': {'last_sync': 1796223961, 'last_try': 1796223961, 'duration': 8.59, 'fail_count': 0}},
                 '203': {'local/hmlab3': {'last_sync': 0, 'last_try': 1796223970, 'fail_count': 1, 'error': 'zfs send failed', 'pid': 7}}}
        jobs = cluster_health.replication_jobs(self.CONFIG, state, 'hmpve')
        self.assertEqual([job['id'] for job in jobs], ['201-0', '203-0'])
        self.assertEqual(jobs[0]['next_sync'], 1796224500)
        m = metrics(cluster_health.replication_lines(jobs, {'201': 'k8s-cp01'}))
        self.assertIn('hmlab_replication_info{id="201-0",guest="201",name="k8s-cp01",target="hmlab3",schedule="*/15",disabled="0"}', m)
        self.assertEqual(m['hmlab_replication_duration_seconds{id="201-0"}'], '8.59')
        self.assertEqual(m['hmlab_replication_error{error="zfs send failed",id="203-0"}'], '1')
        self.assertEqual(m['hmlab_replication_running{id="203-0"}'], '1')
        self.assertEqual([job['id'] for job in cluster_health.replication_jobs(self.CONFIG, {}, 'hmlab3')], ['301-0'])
        self.assertEqual(cluster_health.replication_jobs('', {}, 'hmpve'), [])


class BackupTest(unittest.TestCase):
    def test_job_and_last_task(self):
        m = metrics(cluster_health.backup_job_lines([{'id': 'nightly-pbs-hmlab3', 'enabled': 1, 'next-run': 1796239800,
                                                      'schedule': '21:30', 'storage': 'pbs-hmlab3', 'type': 'vzdump',
                                                      'vmid': '201,202'}]))
        self.assertIn('hmlab_backup_job_info{id="nightly-pbs-hmlab3",storage="pbs-hmlab3",schedule="21:30",guests="201,202",enabled="1"}', m)
        m = metrics(cluster_health.vzdump_task_lines([
            {'type': 'vzdump', 'starttime': 100, 'endtime': 200, 'status': 'OK'},
            {'type': 'vzdump', 'starttime': 300, 'endtime': 400, 'status': 'job errors'},
            {'type': 'vzdump', 'starttime': 500}]))
        self.assertEqual(m['hmlab_backup_task_last_end_timestamp_seconds'], '400')
        self.assertEqual(m['hmlab_backup_task_last_ok'], '0')
        self.assertIn('hmlab_backup_task_last_status{status="job errors"}', m)
        self.assertEqual(cluster_health.vzdump_task_lines([]), [])

    def test_newest_backup_per_guest(self):
        content = [{'vmid': 201, 'ctime': 100, 'size': 1, 'notes': 'k8s-cp01'},
                   {'vmid': 201, 'ctime': 300, 'size': 3, 'verification': {'state': 'failed'}},
                   {'vmid': 202, 'ctime': 200, 'size': 2, 'notes': 'k8s-w01\nsecond line', 'verification': {'state': 'ok'}}]
        m = metrics(cluster_health.backup_content_lines('pbs-hmlab3', content, {'201': 'k8s-cp01'}))
        self.assertEqual(m['hmlab_backup_latest_timestamp_seconds{storage="pbs-hmlab3",vmid="201"}'], '300')
        self.assertEqual(m['hmlab_backup_count{storage="pbs-hmlab3",vmid="201"}'], '2')
        self.assertEqual(m['hmlab_backup_latest_verified{storage="pbs-hmlab3",vmid="201"}'], '0')
        self.assertEqual(m['hmlab_backup_latest_verified{storage="pbs-hmlab3",vmid="202"}'], '1')
        self.assertIn('hmlab_backup_guest_info{name="k8s-w01",storage="pbs-hmlab3",vmid="202"}', m)

    def test_inactive_storage_is_left_out(self):
        lines = cluster_health.storage_lines([{'storage': 'hdd-bulk', 'active': 0, 'enabled': 0, 'total': 0},
                                              {'storage': 'nvme-fast', 'active': 1, 'enabled': 1, 'type': 'zfspool',
                                               'content': 'images', 'total': 10, 'used': 4}])
        self.assertEqual(metrics(lines)['hmlab_storage_used_bytes{storage="nvme-fast"}'], '4')
        self.assertFalse(any('hdd-bulk' in line for line in lines))


class PbsTest(unittest.TestCase):
    ARCHIVE = '\n'.join([
        'UPID:hmpve:0000AA4F:0003CC5C:00000000:6B102208:logrotate::root@pam: 6B102208 OK',
        'UPID:hmpve:0000AA4F:0003CC5C:00000001:6B1025E3:sync:backup\\x2dcopy:root@pam: 6B10284A OK',
        'UPID:hmpve:0000AA4F:0003CC5C:00000002:6B103000:syncjob:hmlab3\\x3abackup\\x2dhdd\\x3abackup\\x2dcopy\\x3a\\x3apull\\x2dhmlab3:root@pam: 6B103100 '
        'TASK ERROR: connection refused',
        'UPID:hmlab3:00003BC5:0003CC22:0000000E:6B102799:reader:backup\\x2dhdd\\x3avm-204:sync-gold@pbs!pull: 6B1027D8 OK',
        'UPID:hmlab3:00000001:00000001:00000001:6B100000:garbage_collection:backup\\x2dhdd:root@pam: 6B100010 WARNINGS: 1',
        'not a task line'])

    def test_last_task_per_job(self):
        m = metrics(cluster_health.pbs_task_lines(self.ARCHIVE))
        self.assertEqual(m['hmlab_pbs_task_last_ok{kind="sync",id="backup-copy"}'], '1')
        self.assertEqual(m['hmlab_pbs_task_last_duration_seconds{kind="sync",id="backup-copy"}'], str(0x6B10284A - 0x6B1025E3))
        self.assertEqual(m['hmlab_pbs_task_last_ok{kind="sync",id="hmlab3:backup-hdd:backup-copy::pull-hmlab3"}'], '0')
        self.assertIn('hmlab_pbs_task_last_status{status="WARNINGS: 1",kind="gc",id="backup-hdd"}', m)
        self.assertFalse(any('reader' in key or 'logrotate' in key for key in m))

    def test_datastores_and_jobs(self):
        m = metrics(cluster_health.pbs_lines(
            [{'gc-schedule': '*-*-* 05:00', 'name': 'backup-hdd', 'path': '/hdd-backup/pbs'}],
            [{'store': 'backup-hdd', 'total': 100, 'used': 5, 'estimated-full-date': 1900000000}],
            [{'id': 'pull-hmlab3', 'remote': 'hmlab3', 'remote-store': 'backup-hdd', 'schedule': '*-*-* 07:00', 'store': 'backup-copy'}],
            [], []))
        self.assertEqual(m['hmlab_pbs_datastore_used_bytes{store="backup-hdd"}'], '5')
        self.assertEqual(m['hmlab_pbs_datastore_estimated_full_timestamp_seconds{store="backup-hdd"}'], '1900000000')
        self.assertIn('hmlab_pbs_job_info{kind="sync",id="pull-hmlab3",store="backup-copy",schedule="*-*-* 07:00",remote="hmlab3:backup-hdd"}', m)
        self.assertIn('hmlab_pbs_job_info{kind="gc",id="backup-hdd",store="backup-hdd",schedule="*-*-* 05:00",remote=""}', m)


class MirrorTest(unittest.TestCase):
    def test_newest_nightly_snapshot_is_the_last_success(self):
        snapshots = 'hdd-bulk/rustfs-copy@manual\t1796000000\nhdd-bulk/rustfs-copy@nightly-20261202-1548\t1796219311\n' \
                    'hdd-bulk/rustfs-copy@nightly-20261202-1603\t1796220187\n'
        m = metrics(cluster_health.mirror_lines(snapshots, '5120954368\n', 'success\n'))
        self.assertEqual(m, {'hmlab_rustfs_mirror_snapshots': '2', 'hmlab_rustfs_mirror_last_success_timestamp_seconds': '1796220187',
                             'hmlab_rustfs_mirror_used_bytes': '5120954368', 'hmlab_rustfs_mirror_failed': '0'})
        m = metrics(cluster_health.mirror_lines('', '0', 'exit-code'))
        self.assertEqual(m['hmlab_rustfs_mirror_failed'], '1')
        self.assertNotIn('hmlab_rustfs_mirror_last_success_timestamp_seconds', m)


if __name__ == '__main__':
    unittest.main()
