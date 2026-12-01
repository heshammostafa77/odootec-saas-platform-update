import ast
from contextlib import redirect_stdout
import hashlib
import importlib.util
import io
import json
import os
from pathlib import Path
import tarfile
import tempfile
import unittest
from unittest.mock import patch, MagicMock

spec = importlib.util.spec_from_file_location('runner', Path(__file__).parents[1] / 'chart/app/build-runner.py')
runner = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runner)

class ArchiveChecks(unittest.TestCase):
    def check_archive(self, files, previous='[]', bad_hash=False, link=False, env=None):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            runner.WORK, runner.RUNNER, runner.BUNDLE = root/'work', root/'runner', root/'bundle'
            runner.RUNNER.mkdir(); runner.BUNDLE.mkdir()
            data = io.BytesIO()
            with tarfile.open(fileobj=data, mode='w:gz') as archive:
                for name, content in files.items():
                    item = tarfile.TarInfo('commit/' + name)
                    if link:
                        item.type = tarfile.SYMTYPE; item.linkname = '/etc/passwd'; archive.addfile(item)
                    else:
                        content = content.encode(); item.size = len(content); archive.addfile(item, io.BytesIO(content))
            source = data.getvalue()
            (runner.BUNDLE/'part-000').write_bytes(source)
            (runner.RUNNER/'archive.json').write_text(json.dumps({'sha256': 'bad' if bad_hash else hashlib.sha256(source).hexdigest(), 'parts': ['part-000']}))
            with patch.dict(os.environ, {'PREVIOUS_MODULES': previous, **(env or {})}):
                runner.extract()
                return json.loads((runner.WORK/'modules.json').read_text())
    def test_file_backed_attachment_blocks_upgrade(self):
        driver = MagicMock()
        cursor = driver.connect.return_value.__enter__.return_value.cursor.return_value.__enter__.return_value
        cursor.fetchone.side_effect = [('ir_attachment',), (1,)]
        with patch.dict('sys.modules', {'psycopg2': driver}), patch.dict(os.environ, {'HMLAB_SESSION_DSN': 'test'}):
            with self.assertRaisesRegex(ValueError, 'original filestore'):
                runner.validate_storage()
    def test_neutralization_never_runs_on_production_upgrade(self):
        for check, stage, expected in [(False, 'false', 0), (False, 'true', 2), (True, 'false', 2)]:
            with self.subTest(check=check, stage=stage), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                (root/'modules.json').write_text('["demo"]')
                (root/'versions.json').write_text('{"demo":"1.0"}')
                with patch.object(runner, 'WORK', root), patch.object(runner, 'validate_storage'), patch.object(runner, 'database_modules', return_value={}), patch.object(runner, 'canonical_version', side_effect=lambda v:v), patch.object(runner, 'neutralize') as scrub, patch.object(runner.subprocess, 'run'), patch.dict(os.environ, {'BUILD_ADDONS_PATH': '/addons', 'FRESH_DATABASE': 'false', 'HMLAB_NEUTRALIZE_DATABASE': stage}):
                    runner.execute(check)
                    self.assertEqual(scrub.call_count, expected)

    def test_valid_addon(self):
        self.assertEqual(self.check_archive({'addons/demo/__manifest__.py': "{'name':'Demo'}", 'addons/demo/__init__.py': ''}), ['demo'])
    def test_root_and_nested_addons_share_the_build_directory(self):
        files = {
            'initial_database/__init__.py': '',
            'initial_database/__manifest__.py': "{'name':'Bootstrap', 'depends':['demo']}",
            'addons/demo/__manifest__.py': "{'name':'Demo'}",
            'scripts/unrelated.py': 'def bad(',
            'examples/nested/__manifest__.py': "{'name':'Ignored'}",
        }
        self.assertEqual(self.check_archive(files), ['demo', 'initial_database'])

    def test_addon_sources_cannot_be_split_or_duplicated_across_layouts(self):
        with self.assertRaisesRegex(ValueError, 'repository root and under addons/'):
            self.check_archive({'demo/__manifest__.py': '{}', 'addons/demo/__init__.py': ''})

    def test_root_addons_receive_the_same_validation_as_nested_addons(self):
        with self.assertRaises(SyntaxError):
            self.check_archive({'demo/__init__.py': 'def bad(', 'demo/__manifest__.py': '{}'})
        with self.assertRaisesRegex(ValueError, 'links'):
            self.check_archive({'demo/__manifest__.py': '{}'}, link=True)
        with self.assertRaisesRegex(ValueError, 'reserved'):
            self.check_archive({'hmlab_shared_state/__manifest__.py': '{}'})

    def test_readme_only_repo_needs_no_customer_addon(self):
        self.assertEqual(self.check_archive({'README.md': '# Customer project'}), [])
        self.assertEqual(runner.module_plan({}, {}), {'install': [], 'upgrade': [], 'available': []})
    def test_bad_python(self):
        with self.assertRaises(SyntaxError): self.check_archive({'addons/demo/__init__.py':'def bad('})
    def test_bad_xml_names_the_file(self):
        # Browser test 11.1: the reason must say which data file is broken.
        with self.assertRaisesRegex(ValueError, r'^Invalid XML in demo/data/probe.xml: mismatched tag: line 1'):
            self.check_archive({'demo/__manifest__.py': "{'name': 'Demo'}", 'demo/data/probe.xml': '<odoo><record></recordd></odoo>'})
    def test_traversal(self):
        with self.assertRaisesRegex(ValueError, 'Unsafe'): self.check_archive({'addons/../escape':'bad'})
    def test_links(self):
        with self.assertRaisesRegex(ValueError, 'links'): self.check_archive({'addons/demo/x':'bad'}, link=True)
    def test_checksum(self):
        with self.assertRaisesRegex(ValueError, 'checksum'): self.check_archive({}, bad_hash=True)
    def test_removed_uninstalled_addon_is_checked_against_database_later(self):
        self.assertEqual(self.check_archive({'addons/demo/__manifest__.py':"{'name':'Demo'}"}, previous='["old_module"]'), ['demo'])
    def test_dependency_install_is_not_implicit(self):
        with self.assertRaisesRegex(ValueError, 'base image'): self.check_archive({'requirements.txt':'some-new-package==1.0'})
    def test_installed_requirements_must_match_the_image(self):
        # python-deps.mjs: accepted only when the portal built this build's image for exactly this file.
        content = 'some-new-package==1.0\n'
        digest = hashlib.sha256(content.encode()).hexdigest()
        with redirect_stdout(io.StringIO()) as output:
            self.check_archive({'requirements.txt': content}, env={'BUILD_REQUIREMENTS_SHA256': digest})
        self.assertIn('HMLAB_REQUIREMENTS:installed', output.getvalue())
        with self.assertRaisesRegex(ValueError, 'base image'):
            self.check_archive({'requirements.txt': content + 'other==2\n'}, env={'BUILD_REQUIREMENTS_SHA256': digest})
    def test_comment_only_requirements_are_empty(self):
        with redirect_stdout(io.StringIO()) as output:
            self.check_archive({'requirements.txt': '# nothing yet\n--prefer-binary\n'})
        self.assertIn('HMLAB_REQUIREMENTS:empty', output.getvalue())

class ModulePolicies(unittest.TestCase):
    def test_multiple_new_modules_remain_available_in_staging_and_production(self):
        plan = runner.module_plan({'one':'20.0.1.0','two':'20.0.1.0'}, {})
        self.assertEqual(plan, {'install':[], 'upgrade':[], 'available':['one','two']})

    def test_installed_module_updates_only_for_a_higher_version(self):
        for version, expected in [('20.0.1.0', []), ('20.0.1.0.0', []), ('20.0.0.9', []), ('20.0.1.1', ['one'])]:
            with self.subTest(version=version):
                self.assertEqual(runner.module_plan({'one':version}, {'one':'20.0.1.0'})['upgrade'], expected)

    def test_odoo_version_normalization_is_used(self):
        plan = runner.module_plan({'one':'1.1'}, {'one':'20.0.1.0'}, normalize=lambda v:'20.0.'+v)
        self.assertEqual(plan['upgrade'], ['one'])

    def test_development_installation_options(self):
        for policy, selected, expected in [('all', [], ['one','two']), ('standard', [], ['one','two']), ('selected',['two'],['two']), ('none',[],[])]:
            with self.subTest(policy=policy):
                plan=runner.module_plan({'one':'1.0','two':'1.0'}, {}, development=True, policy=policy, selected=selected)
                self.assertEqual(plan['install'], expected)

    def test_development_policy_never_activates_production_modules(self):
        self.assertEqual(runner.module_plan({'one':'1.0'}, {}, policy='all', selected=['one'])['install'], [])

    def test_unknown_selected_module_fails_clearly(self):
        with self.assertRaisesRegex(ValueError, 'missing'):
            runner.module_plan({'one':'1.0'}, {}, development=True, policy='selected', selected=['typo'])

    def test_removing_installed_source_is_blocked(self):
        with self.assertRaisesRegex(ValueError, 'Uninstall'):
            runner.module_plan({'one':'1.0'}, {'old':'1.0'}, previous=['old'])
        self.assertEqual(runner.module_plan({'one':'1.0'}, {}, previous=['old'])['available'], ['one'])

    def test_live_command_has_no_implicit_install_or_upgrade(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            (root/'modules.json').write_text('["one","two"]')
            (root/'versions.json').write_text('{"one":"20.0.1.1","two":"20.0.1.0"}')
            with patch.object(runner,'WORK',root), patch.object(runner,'validate_storage'), patch.object(runner,'database_modules',return_value={'one':'20.0.1.0'}), patch.object(runner,'canonical_version',side_effect=lambda v:v), patch.object(runner.subprocess,'run') as run, patch.dict(os.environ,{'BUILD_ADDONS_PATH':'/addons','FRESH_DATABASE':'false','BUILD_DEVELOPMENT':'false','HMLAB_NEUTRALIZE_DATABASE':'false'},clear=True):
                runner.execute(False)
                command=run.call_args_list[0].args[0]
                self.assertNotIn('-i',command)
                self.assertEqual(command[command.index('-u')+1],'one')
                self.assertNotIn('two',command)



class LiveRolloutGuard(unittest.TestCase):
    def run_upgrade(self, installed, versions):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root/'modules.json').write_text(json.dumps(list(versions)))
            (root/'versions.json').write_text(json.dumps(versions))
            with patch.object(runner, 'WORK', root), patch.object(runner, 'validate_storage'), patch.object(runner, 'database_modules', return_value=installed), \
                    patch.object(runner, 'canonical_version', side_effect=lambda v: v), patch.object(runner, 'neutralize'), patch.object(runner.subprocess, 'run') as run, \
                    patch.dict(os.environ, {'BUILD_ADDONS_PATH': '/addons', 'FRESH_DATABASE': 'false', 'BUILD_REQUIRE_NO_CHANGES': 'true', 'HMLAB_NEUTRALIZE_DATABASE': 'false'}):
                runner.execute(False)
                return run

    def test_live_rollout_refuses_a_module_upgrade(self):
        with self.assertRaisesRegex(ValueError, 'Modules changed since the check .*upgrade: demo'):
            self.run_upgrade({'demo': '20.0.1.0'}, {'demo': '20.0.1.1'})

    def test_live_rollout_runs_when_nothing_changes(self):
        run = self.run_upgrade({'demo': '20.0.1.0'}, {'demo': '20.0.1.0', 'new': '20.0.1.0'})
        command = run.call_args_list[0].args[0]
        self.assertNotIn('-u', command)
        self.assertNotIn('-i', command)


class InstallTrial(unittest.TestCase):
    def run_check(self, env, returncode=0, output=''):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root/'modules.json').write_text('["demo", "extra"]')
            (root/'versions.json').write_text('{"demo": "1.0", "extra": "1.0"}')
            result = MagicMock(returncode=returncode, stdout=output)
            with patch.object(runner, 'WORK', root), patch.object(runner, 'validate_storage'), patch.object(runner, 'database_modules', return_value={'demo': '1.0'}), \
                    patch.object(runner, 'canonical_version', side_effect=lambda v: v), patch.object(runner, 'neutralize'), \
                    patch.object(runner.subprocess, 'run', return_value=result) as run, patch('builtins.print') as printed, \
                    patch.dict(os.environ, {'BUILD_ADDONS_PATH': '/addons', 'FRESH_DATABASE': 'false', **env}):
                runner.execute(True)
                return run, [str(call.args[0]) for call in printed.call_args_list if call.args]

    def test_check_tries_to_install_available_addons_and_warns_without_failing(self):
        output = "2026-11-17 1 INFO odoo odoo.modules.loading: loading extra/security/ir.model.access.csv\nTraceback\nKeyError: 'ir.model.access'\nPASSWORD=x\n"
        run, printed = self.run_check({}, returncode=1, output=output)
        trial = [call.args[0] for call in run.call_args_list if '-i' in call.args[0] and 'extra' in call.args[0]]
        self.assertEqual(len(trial), 1)
        warning = next(line for line in printed if line.startswith('BUILD_INSTALL_WARNING:'))
        self.assertEqual(json.loads(warning[22:]), {'modules': ['extra'], 'reason': "KeyError: 'ir.model.access' while loading extra/security/ir.model.access.csv"})
        self.assertIn('BUILD_CHECK_PASSED', printed)

    def test_no_trial_for_development_or_when_switched_off(self):
        for env in ({'BUILD_DEVELOPMENT': 'true', 'DEVELOPMENT_MODULE_POLICY': 'none'}, {'BUILD_INSTALL_CHECK': 'false'}):
            with self.subTest(env=env):
                run, printed = self.run_check(env)
                self.assertFalse([c for c in run.call_args_list if '-i' in c.args[0] and 'extra' in c.args[0]])


class OlderModuleWarning(unittest.TestCase):
    def test_older_modules_lists_only_lower_versions(self):
        self.assertEqual(runner.older_modules({'a': '20.0.1.0.2', 'b': '20.0.1.0.3', 'c': '20.0.1.0.4', 'new': '1.0'},
                                              {'a': '20.0.1.0.3', 'b': '20.0.1.0.3', 'c': '20.0.1.0.3'}),
                         [('a', '20.0.1.0.3', '20.0.1.0.2')])

    def test_check_warns_when_the_branch_is_behind_the_database(self):
        for env, expected in [({}, 1), ({'BUILD_DEVELOPMENT': 'true', 'DEVELOPMENT_MODULE_POLICY': 'none'}, 0)]:
            with self.subTest(env=env), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                (root/'modules.json').write_text('["demo"]')
                (root/'versions.json').write_text('{"demo": "20.0.1.0.2"}')
                with patch.object(runner, 'WORK', root), patch.object(runner, 'validate_storage'), patch.object(runner, 'database_modules', return_value={'demo': '20.0.1.0.3'}), \
                        patch.object(runner, 'canonical_version', side_effect=lambda v: v), patch.object(runner, 'neutralize'), \
                        patch.object(runner.subprocess, 'run', return_value=MagicMock(returncode=0, stdout='')), patch('builtins.print') as printed, \
                        patch.dict(os.environ, {'BUILD_ADDONS_PATH': '/addons', 'FRESH_DATABASE': 'false', **env}):
                    runner.execute(True)
                lines = [str(c.args[0]) for c in printed.call_args_list if c.args and str(c.args[0]).startswith('BUILD_WARNING:')]
                self.assertEqual(len(lines), expected)
                if expected:
                    self.assertEqual(json.loads(lines[0][14:]), 'demo: the database has 20.0.1.0.3 but this commit has 20.0.1.0.2 (older). '
                                     'Odoo does not downgrade modules; merge Production into this branch.')


    def test_production_branch_change_refuses_older_module_versions(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            (root/'modules.json').write_text('["demo"]')
            (root/'versions.json').write_text('{"demo": "20.0.1.0.2"}')
            with patch.object(runner, 'WORK', root), patch.object(runner, 'validate_storage'), patch.object(runner, 'database_modules', return_value={'demo': '20.0.1.0.3'}), \
                    patch.object(runner, 'canonical_version', side_effect=lambda v: v), patch.object(runner, 'neutralize'), \
                    patch.object(runner.subprocess, 'run', return_value=MagicMock(returncode=0, stdout='')), patch('builtins.print') as printed, \
                    patch.dict(os.environ, {'BUILD_ADDONS_PATH': '/addons', 'FRESH_DATABASE': 'false', 'BUILD_REFUSE_OLDER_MODULES': 'true'}):
                with self.assertRaisesRegex(ValueError, r'demo 20\.0\.1\.0\.3 > 20\.0\.1\.0\.2.*merge the current Production branch into it first'):
                    runner.execute(True)
            self.assertFalse(any(str(c.args[0]) == 'BUILD_CHECK_PASSED' for c in printed.call_args_list if c.args))


class DevelopmentDemoData(unittest.TestCase):
    def test_demo_data_only_on_a_new_development_database(self):
        cases = [({}, True, '--without-demo=all'),
                 ({'BUILD_DEMO_DATA': 'true', 'BUILD_DEVELOPMENT': 'true'}, True, '--with-demo'),
                 ({'BUILD_DEMO_DATA': 'false', 'BUILD_DEVELOPMENT': 'true'}, True, '--without-demo=all')]
        for env, fresh, expected in cases:
            with self.subTest(env=env), patch.dict(os.environ, env, clear=True), patch.object(runner, 'odoo_major', return_value=19):
                self.assertEqual(runner.demo_option(fresh), expected)

    def test_odoo_18_and_older_load_demo_data_without_the_option(self):
        """--with-demo only exists from Odoo 19 ("no such option: --with-demo" on 18)."""
        env = {'BUILD_DEMO_DATA': 'true', 'BUILD_DEVELOPMENT': 'true'}
        for major, expected in [(17, None), (18, None), (19, '--with-demo'), (20, '--with-demo')]:
            with self.subTest(major=major), patch.dict(os.environ, env, clear=True), patch.object(runner, 'odoo_major', return_value=major):
                self.assertEqual(runner.demo_option(True), expected)
        with patch.dict(os.environ, {}, clear=True), patch.object(runner, 'odoo_major', return_value=18):
            self.assertEqual(runner.demo_option(True), '--without-demo=all')

    def test_odoo_major_reads_saas_versions(self):
        import sys, types
        for info, expected in [((18, 0, 0, 'final', 0), 18), (('saas~18', 4, 0, 'final', 0), 18)]:
            fake = types.ModuleType('odoo.release'); fake.version_info = info
            package = types.ModuleType('odoo'); package.release = fake
            with self.subTest(info=info), patch.dict(sys.modules, {'odoo': package, 'odoo.release': fake}):
                self.assertEqual(runner.odoo_major(), expected)

    def test_demo_data_is_refused_for_production_staging_or_existing_databases(self):
        for env, fresh in [({'BUILD_DEMO_DATA': 'true', 'BUILD_DEVELOPMENT': 'false'}, True),
                           ({'BUILD_DEMO_DATA': 'true', 'BUILD_DEVELOPMENT': 'true'}, False)]:
            with self.subTest(env=env, fresh=fresh), patch.dict(os.environ, env, clear=True):
                with self.assertRaises(ValueError):
                    runner.demo_option(fresh)


class RetestModules(unittest.TestCase):
    def test_changed_installed_modules_are_retested_unless_already_planned(self):
        versions = {'e2e_probe': '20.0.1.0.8', 'other': '20.0.1.0.0', 'fresh': '20.0.1.0.0', 'bumped': '20.0.1.0.1'}
        installed = {'e2e_probe': '20.0.1.0.8', 'other': '20.0.1.0.0', 'bumped': '20.0.1.0.0', 'base': '20.0.1.3'}
        plan = {'install': ['fresh'], 'upgrade': ['bumped']}
        self.assertEqual(runner.retest_modules(['e2e_probe', 'fresh', 'bumped', 'gone', 'base'], versions, installed, plan), ['e2e_probe'])
        self.assertEqual(runner.retest_modules(['*'], versions, installed, plan), ['e2e_probe', 'other'])
        self.assertEqual(runner.retest_modules([], versions, installed, plan), [])


    def test_branch_settings_test_suite_options(self):
        tested = ['one', 'two']
        with patch.dict(os.environ, {'BUILD_TESTS': 'modules'}):
            self.assertIn('--test-tags=/one,/two', runner.test_options(True, True, tested))
            self.assertEqual(runner.test_options(False, True, tested), ['--no-http'])
        with patch.dict(os.environ, {'BUILD_TESTS': 'off'}):
            self.assertEqual(runner.test_options(True, True, tested), ['--no-http'])
            # Production and Staging ignore the Development setting.
            self.assertIn('--test-enable', runner.test_options(True, False, tested))
        with patch.dict(os.environ, {'BUILD_TESTS': 'tags', 'BUILD_TEST_TAGS': '/sale:TestSale.test_x, -slow,post_install[a,b]'}):
            self.assertIn('--test-tags=/sale:TestSale.test_x,-slow,post_install[a,b]', runner.test_options(True, True, tested))
        for bad in ['', '/sale;rm -rf /', '$(id)', 'a b', '-']:
            with self.subTest(tags=bad), patch.dict(os.environ, {'BUILD_TESTS': 'tags', 'BUILD_TEST_TAGS': bad}):
                with self.assertRaisesRegex(ValueError, 'test tags'):
                    runner.test_options(True, True, tested)
        with patch.dict(os.environ, {'BUILD_TESTS': 'everything'}), self.assertRaisesRegex(ValueError, 'test suite'):
            runner.test_options(True, True, tested)

    def test_standard_modules_leave_out_tests_hardware_localizations_and_the_repository(self):
        with tempfile.TemporaryDirectory() as directory:
            core, enterprise = Path(directory, 'odoo'), Path(directory, 'enterprise')
            for root, name, manifest in [(core / 'addons', 'sale', "{'name': 'Sales'}"), (core / 'addons', 'test_mail', "{}"),
                                         (core / 'addons', 'hw_drivers', "{}"), (core / 'addons', 'l10n_fr', "{}"),
                                         (core / 'addons', 'old', "{'installable': False}"),
                                         (core / 'addons', 'hidden', "{'category': 'Hidden/Tests'}"),
                                         (core / 'addons', 'mine', "{}"), (enterprise, 'helpdesk', "{}"),
                                         (core / 'addons', 'broken', "{oops"),
                                         (core / 'addons', 'winbooks', "{'external_dependencies': {'python': ['hmlab_missing_package']}}"),
                                         (core / 'addons', 'tool', "{'external_dependencies': {'bin': ['hmlab-missing-binary']}}"),
                                         (core / 'addons', 'present', "{'external_dependencies': {'python': ['json'], 'bin': ['sh']}}"),
                                         (enterprise, 'uses_winbooks', "{'depends': ['sale', 'winbooks']}"),
                                         (enterprise, 'uses_uses', "{'depends': ['uses_winbooks']}"),
                                         (enterprise, 'needs_old', "{'depends': ['old']}"),
                                         (enterprise, 'needs_missing', "{'depends': ['not_on_the_path']}")]:
                (root / name).mkdir(parents=True)
                (root / name / '__manifest__.py').write_text(manifest)
            # Odoo 18 (regular package) and Odoo 19+ (namespace package: __file__ is None, __path__ lists the directory).
            for odoo in [MagicMock(__file__=str(core / '__init__.py'), __path__=[str(core)]),
                         MagicMock(__file__=None, __path__=[str(core)])]:
                with self.subTest(file=odoo.__file__), patch.dict('sys.modules', {'odoo': odoo}):
                    self.assertEqual(runner.standard_modules(str(enterprise) + ',/mnt/extra-addons,/work/addons', {'mine': '1.0'}),
                                     ['helpdesk', 'present', 'sale'])
                    self.assertEqual(runner.standard_plan(str(enterprise), {'mine': '1.0'})[1], ['tool', 'winbooks'])
            # Blocked addons become not-installable stubs first on the addons path, so Odoo cannot auto-install them.
            shadow = runner.shadow_addons(['winbooks'], str(Path(directory, 'shadow')))
            self.assertEqual(ast.literal_eval(Path(shadow, 'winbooks', '__manifest__.py').read_text())['installable'], False)
            self.assertEqual(Path(shadow, 'winbooks', '__init__.py').read_text(), '')


    def test_develop_updates_a_kept_database_once_per_commit(self):
        base = {'BUILD_DEVELOPMENT': 'true', 'FRESH_DATABASE': 'true', 'BUILD_REVISION': 'b' * 40, 'BUILD_DEMO_DATA': 'true'}
        for update, stored, expect_run in [('true', 'a' * 40, True), ('true', 'b' * 40, False), ('false', 'a' * 40, False)]:
            with self.subTest(update=update, stored=stored), patch.dict(os.environ, {**base, 'BUILD_DEVELOPMENT_UPDATE': update}), \
                    patch.object(runner, 'database_modules', return_value={'base': '1.0'}), \
                    patch.object(runner, 'development_revision', side_effect=lambda value=None: stored if value is None else None) as revision, \
                    patch.object(runner, '_execute') as execute, patch.object(runner.subprocess, 'run') as run:
                seen = {}
                execute.side_effect = lambda check: seen.update(fresh=os.environ['FRESH_DATABASE'], demo=os.environ['BUILD_DEMO_DATA'])
                runner.develop()
                self.assertEqual(execute.called, expect_run)
                run.assert_not_called()  # demo logins are locked only on a new database
                if expect_run:
                    self.assertEqual(seen, {'fresh': 'false', 'demo': 'false'}, 'no demo data and no reinstall on a kept database')
                    revision.assert_called_with('b' * 40)

    def test_develop_initializes_a_new_database_and_records_its_commit(self):
        with patch.dict(os.environ, {'BUILD_DEVELOPMENT': 'true', 'FRESH_DATABASE': 'true', 'BUILD_REVISION': 'c' * 40,
                                     'BUILD_ADDONS_PATH': '/mnt/extra-addons'}), \
                patch.object(runner, 'database_modules', return_value={}), patch.object(runner, '_execute') as execute, \
                patch.object(runner, 'development_revision') as revision, patch.object(runner.subprocess, 'run') as run:
            runner.develop()
            execute.assert_called_once_with(False)
            run.assert_called_once()
            revision.assert_called_with('c' * 40)


if __name__ == '__main__': unittest.main()
