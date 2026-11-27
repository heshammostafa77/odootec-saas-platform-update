"""Tests for the read-only NVMe SMART / ZFS textfile writer (fixtures captured from hmlab2, serials replaced)."""
import copy
import importlib.util
import json
import pathlib
import unittest

HERE = pathlib.Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('disk_health', HERE.parent / 'disk-health-textfile.py')
disk_health = importlib.util.module_from_spec(spec)
spec.loader.exec_module(disk_health)


def metrics(lines):
    return dict(line.rsplit(' ', 1) for line in lines)


class NvmeTest(unittest.TestCase):
    def setUp(self):
        self.smart = json.loads((HERE / 'smartctl-nvme.json').read_text())

    def test_health_log_becomes_exact_samples(self):
        m = metrics(disk_health.nvme_lines('nvme3', self.smart))
        tag = '{device="nvme3"}'
        self.assertEqual(m['hmlab_nvme_collect_success' + tag], '1')
        self.assertEqual(m['hmlab_nvme_smart_passed' + tag], '1')
        self.assertEqual(m['hmlab_nvme_available_spare_percent' + tag], '52')
        self.assertEqual(m['hmlab_nvme_available_spare_threshold_percent' + tag], '10')
        self.assertEqual(m['hmlab_nvme_media_errors_total' + tag], '76')
        self.assertEqual(m['hmlab_nvme_power_on_hours_total' + tag], '14786')
        # 25,682,523 data units × 512,000 bytes, with no exponent rounding.
        self.assertEqual(m['hmlab_nvme_data_written_bytes_total' + tag], str(25682523 * 512000))
        self.assertIn('hmlab_nvme_info{device="nvme3",model="Samsung SSD 980 PRO 2TB",serial="TESTSERIAL0003",'
                      'firmware="3B2QGXA7"}', m)

    def test_failed_smart_and_missing_log(self):
        failed = copy.deepcopy(self.smart)
        failed['smart_status']['passed'] = False
        self.assertEqual(metrics(disk_health.nvme_lines('nvme3', failed))['hmlab_nvme_smart_passed{device="nvme3"}'], '0')
        self.assertEqual(disk_health.nvme_lines('nvme9', {}), ['hmlab_nvme_collect_success{device="nvme9"} 0'])

    def test_label_values_are_escaped(self):
        odd = copy.deepcopy(self.smart)
        odd['model_name'] = 'Bad "model"\\\nname'
        info = [line for line in disk_health.nvme_lines('nvme3', odd) if line.startswith('hmlab_nvme_info')][0]
        self.assertIn('model="Bad \\"model\\"\\\\ name"', info)


class PoolTest(unittest.TestCase):
    def setUp(self):
        self.status = json.loads((HERE / 'zpool-status.json').read_text())
        self.pool = self.status['pools']['nvme-fast']

    def test_live_stripe_pool(self):
        m = metrics(disk_health.pool_lines('nvme-fast', self.pool, 1795790000.4))
        tag = '{pool="nvme-fast"}'
        self.assertEqual(m['hmlab_zpool_state{pool="nvme-fast",state="ONLINE"}'], '1')
        self.assertEqual(m['hmlab_zpool_info{pool="nvme-fast",layout="stripe"}'], '1')
        self.assertEqual(m['hmlab_zpool_redundant' + tag], '0')
        self.assertEqual(m['hmlab_zpool_devices' + tag], '4')
        self.assertEqual(m['hmlab_zpool_device_errors{pool="nvme-fast",type="checksum"}'], '0')
        self.assertEqual(m['hmlab_zpool_data_errors' + tag], '0')
        self.assertEqual(m['hmlab_zpool_unhealthy_devices' + tag], '0')
        self.assertEqual(m['hmlab_zpool_scrub_running' + tag], '0')
        self.assertEqual(m['hmlab_zpool_created_timestamp_seconds' + tag], '1795790000')
        self.assertNotIn('hmlab_zpool_last_scrub_timestamp_seconds' + tag, m)

    def test_mirrors_degraded_and_finished_scrub(self):
        pool = copy.deepcopy(self.pool)
        root = pool['vdevs']['nvme-fast']
        disks = list(root['vdevs'].items())
        disks[1][1]['state'] = 'FAULTED'
        disks[1][1]['read_errors'] = 3
        root['vdevs'] = {'mirror-0': {'vdev_type': 'mirror', 'state': 'DEGRADED', 'vdevs': dict(disks[:2])},
                         'mirror-1': {'vdev_type': 'mirror', 'state': 'ONLINE', 'vdevs': dict(disks[2:])}}
        pool['state'] = 'DEGRADED'
        pool['scan_stats'] = {'function': 'SCRUB', 'state': 'FINISHED', 'end_time': 1795000000, 'errors': 2}
        m = metrics(disk_health.pool_lines('nvme-fast', pool))
        self.assertEqual(m['hmlab_zpool_info{pool="nvme-fast",layout="2 × mirror"}'], '1')
        self.assertEqual(m['hmlab_zpool_redundant{pool="nvme-fast"}'], '1')
        self.assertEqual(m['hmlab_zpool_unhealthy_devices{pool="nvme-fast"}'], '2')
        self.assertEqual(m['hmlab_zpool_device_errors{pool="nvme-fast",type="read"}'], '3')
        self.assertEqual(m['hmlab_zpool_last_scrub_timestamp_seconds{pool="nvme-fast"}'], '1795000000')
        self.assertEqual(m['hmlab_zpool_scrub_errors{pool="nvme-fast"}'], '2')

    def test_scrub_time_as_text(self):
        pool = copy.deepcopy(self.pool)
        pool['scan_stats'] = {'function': 'SCRUB', 'state': 'SCANNING', 'end_time': 'Sun Nov 22 03:10:35 2026'}
        self.assertEqual(metrics(disk_health.pool_lines('nvme-fast', pool))['hmlab_zpool_scrub_running{pool="nvme-fast"}'], '1')
        self.assertIsNotNone(disk_health.number('Sun Nov 22 03:10:35 2026'))


if __name__ == '__main__':
    unittest.main()
