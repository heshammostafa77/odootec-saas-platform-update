import importlib.util
import json
from pathlib import Path
import subprocess
from datetime import datetime,timezone
import unittest
from unittest.mock import patch,MagicMock

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('primary_guard_test',ROOT/'workers/primary_guard.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


class GuardTests(unittest.TestCase):
    def setUp(self):
        self.epoch={'podUID':'primary-pod','address':'10.60.0.10','started':'2026-11-09T00:00:00Z'}
        self.connection=MagicMock()
        self.connection.cursor.return_value.__enter__.return_value.fetchone.return_value=('10.60.0.10',datetime(2026,11,9,tzinfo=timezone.utc),False,'odoo')
        self.env=patch.dict(m.os.environ,{'CLOUD_PRIMARY':json.dumps(self.epoch)});self.env.start();self.addCleanup(self.env.stop)

    def test_pinned_primary_matches_and_changed_address_epoch_role_or_database_stops(self):
        m.assert_primary(self.connection)
        for row in [('10.60.0.11',datetime(2026,11,9,tzinfo=timezone.utc),False,'odoo'),
                    ('10.60.0.10',datetime(2026,11,10,tzinfo=timezone.utc),False,'odoo'),
                    ('10.60.0.10',datetime(2026,11,9,tzinfo=timezone.utc),True,'odoo'),
                    ('10.60.0.10',datetime(2026,11,9,tzinfo=timezone.utc),False,'other')]:
            self.connection.cursor.return_value.__enter__.return_value.fetchone.return_value=row
            with self.assertRaises(m.PrimaryChanged):m.assert_primary(self.connection)

    def test_connection_loss_fails_before_subprocess_start(self):
        self.connection.cursor.side_effect=RuntimeError('lost database connection')
        with patch.object(m.subprocess,'Popen') as popen:
            with self.assertRaises(m.PrimaryChanged):m.run_fenced(['safe-command'],self.connection)
            popen.assert_not_called()

    def test_detected_epoch_change_kills_worker_process_group(self):
        process=MagicMock();process.pid=43210;process.poll.return_value=None
        process.communicate.side_effect=[subprocess.TimeoutExpired(['safe-command'],.5),(None,None)]
        with patch.object(m,'assert_primary',side_effect=[None,m.PrimaryChanged('changed')]),patch.object(m.subprocess,'Popen',return_value=process),patch.object(m.os,'killpg',create=True) as kill,patch.object(m.signal,'SIGKILL',9,create=True):
            with self.assertRaises(m.PrimaryChanged):m.run_fenced(['safe-command'],self.connection,check=True)
            kill.assert_called_once_with(43210,m.signal.SIGKILL)

    def test_success_exit_cannot_override_lost_primary_epoch(self):
        process=MagicMock();process.poll.return_value=0;process.returncode=0;process.communicate.return_value=(None,None)
        with patch.object(m,'assert_primary',side_effect=[None,m.PrimaryChanged('changed after exit')]),patch.object(m.subprocess,'Popen',return_value=process):
            with self.assertRaises(m.PrimaryChanged):m.run_fenced(['safe-command'],self.connection,check=True)

    def test_frozen_regression_and_isolated_local_check_use_original_subprocess_path(self):
        with patch.dict(m.os.environ,{},clear=True),patch.object(m.subprocess,'run',return_value='local-result') as run:
            self.assertEqual(m.run_fenced(['local-check'],self.connection,check=True),'local-result')
            run.assert_called_once_with(['local-check'],check=True)
