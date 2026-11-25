"""Offline checks for the Odoo 10 build and import runners (Python 2/3 common subset)."""
import hashlib
import importlib.util
import io
import json
import os
import tarfile
import tempfile
import unittest
from pathlib import Path

APP = Path(__file__).parents[1] / 'chart/app'


def load(name, filename):
    spec = importlib.util.spec_from_file_location(name, APP / filename)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


runner = load('build_runner_10', 'build-runner-10.py')
importer = load('import_worker_10', 'import-worker-10.py')


class BuildRunner10Tests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        root = Path(self.tmp.name)
        for name in ('work', 'runner', 'bundle'):
            (root / name).mkdir()
        runner.WORK, runner.RUNNER, runner.BUNDLE = (str(root / name) for name in ('work', 'runner', 'bundle'))
        self.root = root

    def tearDown(self):
        self.tmp.cleanup()

    def bundle(self, files):
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode='w:gz') as archive:
            for name, data in files.items():
                info = tarfile.TarInfo('repo-abc/' + name)
                info.size = len(data)
                archive.addfile(info, io.BytesIO(data))
        data = raw.getvalue()
        (self.root / 'bundle/part-000').write_bytes(data)
        (self.root / 'runner/archive.json').write_text(json.dumps({'parts': ['part-000'], 'sha256': hashlib.sha256(data).hexdigest()}))

    def test_no_addons_gets_a_non_installable_placeholder(self):
        self.bundle({'README.md': b'# repo\n'})
        runner.extract()
        manifest = self.root / 'work/addons' / runner.PLACEHOLDER / '__manifest__.py'
        self.assertIn("'installable': False", manifest.read_text())
        self.assertTrue((manifest.parent / '__init__.py').is_file())
        self.assertEqual(json.loads((self.root / 'work/modules.json').read_text()), [])

    def test_openerp_manifests_and_addons_folder(self):
        self.bundle({'legacy_mod/__openerp__.py': b"{'name': 'Legacy', 'version': '10.0.1.0'}",
                     'legacy_mod/models.py': b'x = 1\n',
                     'addons/new_mod/__manifest__.py': b"{'name': 'New'}",
                     'addons/new_mod/views.xml': b'<odoo/>'})
        runner.extract()
        self.assertEqual(json.loads((self.root / 'work/modules.json').read_text()), ['legacy_mod', 'new_mod'])
        self.assertEqual(json.loads((self.root / 'work/versions.json').read_text())['legacy_mod'], '10.0.1.0')
        self.assertFalse((self.root / 'work/addons' / runner.PLACEHOLDER).exists())

    def test_reserved_unsafe_and_invalid_sources_are_refused(self):
        for files, message in [({'hmlab_shared_state/__manifest__.py': b'{}', 'hmlab_shared_state/a.py': b''}, 'reserved'),
                               ({runner.PLACEHOLDER + '/__manifest__.py': b'{}'}, 'reserved'),
                               ({'mod/__manifest__.py': b'{}', 'mod/broken.xml': b'<odoo>'}, ''),
                               ({'requirements.txt': b'requests\n'}, 'requirements')]:
            with self.subTest(files=list(files)):
                self.bundle(files)
                with self.assertRaisesRegex(Exception, message):
                    runner.extract()
        with self.assertRaisesRegex(ValueError, 'Unsafe'):
            runner.safe_parts('../escape')

    def test_module_plan_and_demo_options(self):
        plan = runner.module_plan({'a': '10.0.1.1', 'b': '10.0.1.0'}, {'a': '10.0.1.0'}, development=True)
        self.assertEqual(plan, {'install': ['b'], 'upgrade': ['a'], 'available': []})
        os.environ.pop('BUILD_DEMO_DATA', None)
        self.assertEqual(runner.demo_options(True), ['--without-demo=all'])
        os.environ.update(BUILD_DEMO_DATA='true', BUILD_DEVELOPMENT='true')
        try:
            self.assertEqual(runner.demo_options(True), [])
            with self.assertRaises(ValueError):
                runner.demo_options(False)
        finally:
            del os.environ['BUILD_DEMO_DATA'], os.environ['BUILD_DEVELOPMENT']

    def test_odoo_command_uses_the_odoo_10_command_line(self):
        command = runner.odoo_command('/opt/a,/work/addons', '-i', 'x')
        self.assertIn('--no-xmlrpc', command)
        self.assertFalse(any(arg.startswith(('--no-http', '--http-interface', '--test-tags', '--with-demo')) for arg in command))

    def test_saas_seeds_are_refused(self):
        os.environ['SAAS_SEED_SHA256'] = 'x'
        try:
            with self.assertRaisesRegex(ValueError, 'not available for Odoo 10'):
                runner._execute(False)
        finally:
            del os.environ['SAAS_SEED_SHA256']


class ImportWorker10Tests(unittest.TestCase):
    def test_filestore_is_verified_before_migration(self):
        with tempfile.TemporaryDirectory() as directory:
            content = b'attachment bytes'
            digest = hashlib.sha1(content).hexdigest()
            name = digest[:2] + '/' + digest
            path = Path(directory) / name
            path.parent.mkdir()
            path.write_bytes(content)
            self.assertEqual(importer.verify_filestore([(1, name, digest), (2, name, None)], directory), 2)
            with self.assertRaisesRegex(ValueError, 'checksum differs'):
                importer.verify_filestore([(3, name, 'f' * 40)], directory)
            missing = 'ab/' + 'a' * 40
            with self.assertRaisesRegex(ValueError, 'missing filestore attachment 4'):
                importer.verify_filestore([(4, missing, None)], directory)
            with self.assertRaisesRegex(ValueError, 'Unsupported attachment storage path'):
                importer.verify_filestore([(5, '../etc/passwd', None)], directory)

    def test_odoo_processes_survive_a_user_without_a_passwd_entry(self):
        with tempfile.TemporaryDirectory() as directory:
            saved = os.environ.get('PYTHONPATH')
            try:
                importer.python_environment(directory)
                self.assertEqual(os.environ['PYTHONPATH'].split(os.pathsep)[0], directory)
                import subprocess
                missing = 4242421  # no passwd entry, like uid 26 in the Odoo 10 image
                result = subprocess.run(['python3', '-c', 'import pwd; e = pwd.getpwuid(%d); print(e.pw_name, e.pw_uid)' % missing],
                                        env=dict(os.environ, USER='odoo'), capture_output=True, text=True, check=True)
                self.assertEqual(result.stdout.split(), ['odoo', str(missing)])
            finally:
                if saved is None:
                    os.environ.pop('PYTHONPATH', None)
                else:
                    os.environ['PYTHONPATH'] = saved

    def test_managed_restores_are_refused(self):
        os.environ['IMPORT_MANAGED_RESTORE'] = 'true'
        try:
            with self.assertRaisesRegex(ValueError, 'not available for Odoo 10'):
                importer.main('connect')
        finally:
            del os.environ['IMPORT_MANAGED_RESTORE']

    def test_scripts_use_odoo_10_names(self):
        for script in (importer.PREPARE, importer.CONNECT):
            self.assertNotIn('user_admin', script)
            self.assertNotIn("'raw'", script)
            self.assertNotIn('neutralize_database(', script)
        self.assertIn('_hmlab_move_to_database()', importer.PREPARE)
        self.assertIn('_hmlab_move_to_database()', runner.SETUP)


if __name__ == '__main__':
    unittest.main()
