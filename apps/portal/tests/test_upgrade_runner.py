import contextlib
import hashlib
import importlib.util
import io
import json
import os
import tarfile
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('upgrade_runner', Path(__file__).parents[1] / 'chart/app/upgrade-runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)

# A stand-in for Odoo's tool: records its arguments, echoes the contract, writes a log with a request token and a dump.
FAKE_TOOL = r'''
import json, os, sys
open('../args.json', 'w').write(json.dumps(sys.argv[1:]))
print('using contract ' + sys.argv[sys.argv.index('--contract') + 1] + ' see https://upgrade.example/x?secret=1')
print("The secret token is 'tok-zz-0001'")
if sys.argv[sys.argv.index('--contract') + 1].startswith('FAIL'):
    sys.exit(3)
if sys.argv[sys.argv.index('--contract') + 1].startswith('PAAS'):
    print('2026-12-02 09:03:54 ERROR: Error: Error: 500 Internal Server Error: Invalid upgrade target version 20.0 for aim \'test\' and hosting \'paas\'')
    sys.exit(0)
if sys.argv[sys.argv.index('--contract') + 1].startswith('BAD'):
    print('ERROR: Error: 500 Internal Server Error: ' + sys.argv[sys.argv.index('--contract') + 1] + ' is not a valid subscription.')
    sys.exit(0)
os.makedirs('filestore/odoo', exist_ok=True)
open('filestore/odoo/a.bin', 'wb').write(b'file')
open('upgraded.dump', 'wb').write(b'upgraded-data')
print('Upgraded database downloaded as upgraded.dump')
'''


class UpgradeRunner(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.tool = os.path.join(self.dir.name, 'upgrade.py')
        Path(self.tool).write_text(FAKE_TOOL)
        self.uploads = {}
        self.env = {'TARGET_VERSION': '19.0', 'ODOO_CONTRACT': 'M1234567890', 'TOOL_PATH': self.tool,
                    'TOOL_SHA256': hashlib.sha256(Path(self.tool).read_bytes()).hexdigest(), 'SOURCE_URL': 'https://s/src',
                    'SOURCE_SIZE': '4', 'SOURCE_SHA256': 'x', 'RESULT_URL': 'https://s/result', 'REPORT_URL': 'https://s/report',
                    'PATH': os.environ['PATH']}
        patches = {'WORK': os.path.join(self.dir.name, 'work'), 'TOOLS': ('python3',),
                   'download': lambda url, path, size, digest: Path(path).write_bytes(b'data'),
                   'upload': lambda url, body, length, kind: self.uploads.__setitem__(url, body if isinstance(body, bytes) else body.read())}
        for name, value in patches.items():
            original = getattr(runner, name)
            setattr(runner, name, value)
            self.addCleanup(setattr, runner, name, original)

    def run_main(self, **extra):
        saved = dict(os.environ)
        os.environ.clear()
        os.environ.update({**self.env, **extra})
        out = io.StringIO()
        try:
            with contextlib.redirect_stdout(out):
                code = runner.main()
        finally:
            os.environ.clear()
            os.environ.update(saved)
        return code, out.getvalue(), json.loads(self.uploads['https://s/report'])

    def test_sends_a_test_request_without_restore_and_uploads_the_dump(self):
        code, log, report = self.run_main()
        self.assertEqual(code, 0)
        args = json.loads(Path(runner.WORK, 'args.json').read_text())
        self.assertEqual(args[:2], ['test', '--dump'])
        self.assertIn('--no-restore', args)
        self.assertNotIn('production', args)
        self.assertNotIn('--ssh-key', args)  # the tool makes its own key pair in TMPDIR
        with tarfile.open(fileobj=io.BytesIO(self.uploads['https://s/result'])) as tar:
            self.assertEqual(tar.extractfile('upgraded.dump').read(), b'upgraded-data')
            self.assertIn('filestore/odoo/a.bin', tar.getnames())
            self.assertNotIn('source.zip', tar.getnames())
        self.assertEqual(report['status'], 'succeeded')
        self.assertEqual(report['file'], 'upgraded.dump')
        self.assertNotIn('requestId', report)
        self.assertEqual(report['sha256'], hashlib.sha256(self.uploads['https://s/result']).hexdigest())
        for secret in ('M1234567890', 'secret=1', 'tok-zz-0001'):
            self.assertNotIn(secret, log)
        self.assertNotIn('tok-zz-0001', json.dumps(report))

    def test_a_changed_tool_sends_nothing(self):
        code, log, report = self.run_main(TOOL_SHA256='0' * 64)
        self.assertEqual(code, 1)
        self.assertIn('reviewed checksum', report['error'])
        self.assertNotIn('https://s/result', self.uploads)
        self.assertFalse(Path(runner.WORK, 'in', 'source.zip').exists())

    def test_a_failed_tool_run_is_reported_and_nothing_is_uploaded(self):
        code, log, report = self.run_main(ODOO_CONTRACT='FAIL-1')
        self.assertEqual(code, 1)
        self.assertIn('exited with code 3', report['error'])
        self.assertNotIn('tok-zz-0001', log)
        self.assertNotIn('https://s/result', self.uploads)

    def test_an_error_line_with_exit_zero_reports_odoos_message(self):
        code, log, report = self.run_main(ODOO_CONTRACT='BAD-42')
        self.assertEqual(code, 1)
        self.assertIn('is not a valid subscription', report['error'])
        self.assertNotIn('BAD-42', report['error'])
        self.assertNotIn('BAD-42', log)
        self.assertNotIn('https://s/result', self.uploads)

    def test_a_timestamped_error_line_reports_odoos_message(self):
        # The exact line Odoo's tool printed for the first 20.0 test request (2026-12-02).
        code, log, report = self.run_main(ODOO_CONTRACT='PAAS1234567')
        self.assertEqual(code, 1)
        self.assertNotIn('PAAS1234567', log)
        self.assertEqual(report['error'], "Odoo's tool reported: 500 Internal Server Error: Invalid upgrade target version 20.0 for aim 'test' and hosting 'paas'")
        self.assertNotIn('https://s/result', self.uploads)

    def test_production_mode_runs_only_when_the_portal_asks_for_it(self):
        code, log, report = self.run_main(UPGRADE_MODE='production')
        self.assertEqual(code, 0)
        self.assertEqual(json.loads(Path(runner.WORK, 'args.json').read_text())[:2], ['production', '--dump'])
        self.assertEqual(report['mode'], 'production')
        self.assertIn('Invalid upgrade request mode', self.run_main(UPGRADE_MODE='restore')[2]['error'])

    def test_refuses_a_bad_target_or_missing_contract(self):
        self.assertIn('Invalid target', self.run_main(TARGET_VERSION='19.0; rm')[2]['error'])
        self.assertIn('contract', self.run_main(ODOO_CONTRACT='')[2]['error'])


if __name__ == '__main__':
    unittest.main()
