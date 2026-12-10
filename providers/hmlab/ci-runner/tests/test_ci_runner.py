"""Offline tests for the HMLAB CI runner controller and cloud-init renderer."""
import importlib.machinery
import importlib.util
import io
import json
import pathlib
import re
import subprocess
import tarfile
import tempfile
import time
import unittest

HERE = pathlib.Path(__file__).resolve().parents[1]


def load(name, file):
    # The VM scripts have no .py suffix, so name the loader explicitly.
    loader = importlib.machinery.SourceFileLoader(name, str(HERE / file))
    spec = importlib.util.spec_from_file_location(name, HERE / file, loader=loader)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


controller = load('ci_controller', 'controller.py')
renderer = load('ci_render', 'render-user-data.py')
prefetch = load('ci_prefetch', 'vm/hmlab-ci-prefetch-actions')


class FakeGitHub:
    def __init__(self, runners):
        self._runners = runners
        self.deleted, self.jit_for = [], []

    def runners(self):
        return list(self._runners)

    def delete_runner(self, runner_id):
        self.deleted.append(runner_id)

    def jit_config(self, name, labels):
        self.jit_for.append((name, tuple(labels)))
        return f'jit-{name}'


class FakeVM:
    def __init__(self, active):
        self.active = set(active)
        self.started = []

    def status(self):
        return set(self.active)

    def start(self, name, jit):
        self.started.append((name, jit))


class ReconcileTest(unittest.TestCase):
    def names(self):
        counter = iter(range(100))
        return lambda: f'hmlab-ci-test-{next(counter)}'

    def test_fills_pool_up_to_max(self):
        gh, vm = FakeGitHub([]), FakeVM({'hmlab-ci-a'})
        result = controller.reconcile(gh, vm, 3, ['self-hosted', 'hmlab-ci'], self.names())
        self.assertEqual(result, (1, 2, 0))
        self.assertEqual([n for n, _ in vm.started], ['hmlab-ci-test-0', 'hmlab-ci-test-1'])
        self.assertEqual(vm.started[0][1], 'jit-hmlab-ci-test-0')

    def test_never_exceeds_max(self):
        gh, vm = FakeGitHub([]), FakeVM({'hmlab-ci-a', 'hmlab-ci-b', 'hmlab-ci-c', 'hmlab-ci-d'})
        self.assertEqual(controller.reconcile(gh, vm, 3, [], self.names()), (4, 0, 0))
        self.assertEqual(vm.started, [])

    def test_deletes_only_offline_runners_missing_from_vm(self):
        gh = FakeGitHub([
            {'id': 1, 'name': 'hmlab-ci-gone', 'status': 'offline'},
            {'id': 2, 'name': 'hmlab-ci-starting', 'status': 'offline'},
            {'id': 3, 'name': 'hmlab-ci-busy', 'status': 'online'},
        ])
        vm = FakeVM({'hmlab-ci-starting', 'hmlab-ci-busy'})
        self.assertEqual(controller.reconcile(gh, vm, 2, [], self.names()), (2, 0, 1))
        self.assertEqual(gh.deleted, [1])

    def test_vm_failure_deletes_nothing(self):
        class Down(FakeVM):
            def status(self):
                raise subprocess.CalledProcessError(255, 'ssh')
        gh = FakeGitHub([{'id': 1, 'name': 'hmlab-ci-x', 'status': 'offline'}])
        with self.assertRaises(subprocess.CalledProcessError):
            controller.reconcile(gh, Down(set()), 3, [], self.names())
        self.assertEqual(gh.deleted, [])

    def test_generated_names_match_vm_validation(self):
        import re
        for _ in range(20):
            self.assertRegex(controller.new_name(), re.compile(r'^hmlab-ci-[a-z0-9-]{1,40}$'))

    def test_github_runners_filters_prefix(self):
        gh = controller.GitHub('owner/repo', '/nonexistent')
        gh.request = lambda method, path, body=None: {'runners': [
            {'id': 1, 'name': 'hmlab-ci-a'}, {'id': 2, 'name': 'laptop'}]}
        self.assertEqual([r['id'] for r in gh.runners()], [1])


class OnDemandGitHub(FakeGitHub):
    def __init__(self, runners, queued, unfinished):
        super().__init__(runners)
        self._queued, self._unfinished = queued, unfinished

    def queued_jobs(self, workflow, branch, label_prefix):
        self.asked = (workflow, branch, label_prefix)
        return dict(self._queued), set(self._unfinished)


class StoppableVM(FakeVM):
    def __init__(self, active):
        super().__init__(active)
        self.stopped = []

    def stop(self, name):
        self.stopped.append(name)


class OnDemandTest(unittest.TestCase):
    P = 'hmlab-pub-'

    def run_once(self, gh, vm, max_runners=3):
        return controller.reconcile_on_demand(gh, vm, max_runners, 'publish-images.yml', 'main', 'hmlab-publish-', self.P)

    def test_nothing_queued_starts_nothing(self):
        gh, vm = OnDemandGitHub([], {}, set()), StoppableVM(set())
        self.assertEqual(self.run_once(gh, vm), (0, 0, 0, 0))
        self.assertEqual(vm.started, [])
        self.assertEqual(gh.asked, ('publish-images.yml', 'main', 'hmlab-publish-'))

    def test_starts_one_runner_per_queued_job_with_run_label(self):
        gh, vm = OnDemandGitHub([], {123: 2}, {123}), StoppableVM(set())
        self.assertEqual(self.run_once(gh, vm), (0, 2, 0, 0))
        for name, jit in vm.started:
            self.assertTrue(name.startswith('hmlab-pub-123-'))
        self.assertEqual({labels for _, labels in gh.jit_for}, {('hmlab-publish-123',)})

    def test_idle_runner_for_the_run_counts_and_cap_applies(self):
        gh = OnDemandGitHub([{'id': 9, 'name': 'hmlab-pub-123-aaaaaa', 'status': 'online', 'busy': False}], {123: 3}, {123})
        vm = StoppableVM({'hmlab-pub-123-aaaaaa'})
        self.assertEqual(self.run_once(gh, vm, max_runners=2), (1, 1, 0, 0))

    def test_stops_idle_runners_of_finished_runs_only(self):
        gh = OnDemandGitHub([
            {'id': 1, 'name': 'hmlab-pub-100-aaaaaa', 'status': 'online', 'busy': False},
            {'id': 2, 'name': 'hmlab-pub-200-bbbbbb', 'status': 'online', 'busy': True},
        ], {}, {200})
        vm = StoppableVM({'hmlab-pub-100-aaaaaa', 'hmlab-pub-200-bbbbbb'})
        self.assertEqual(self.run_once(gh, vm), (2, 0, 0, 1))
        self.assertEqual(vm.stopped, ['hmlab-pub-100-aaaaaa'])

    def test_queued_jobs_filters_branch_event_and_label(self):
        gh = controller.GitHub('owner/repo', '/nonexistent', prefix=self.P)
        runs = {'queued': [
            {'id': 1, 'head_branch': 'main', 'event': 'push'},
            {'id': 2, 'head_branch': 'feature', 'event': 'push'},
            {'id': 3, 'head_branch': 'main', 'event': 'pull_request'},
        ], 'in_progress': [{'id': 4, 'head_branch': 'main', 'event': 'workflow_dispatch'}]}
        jobs = {1: [{'status': 'queued', 'labels': ['hmlab-publish-1']},
                    {'status': 'queued', 'labels': ['hmlab-publish-999']},
                    {'status': 'in_progress', 'labels': ['hmlab-publish-1']}],
                4: [{'status': 'queued', 'labels': ['ubuntu-latest']}]}
        def request(method, path, body=None):
            if '/workflows/' in path:
                return {'workflow_runs': runs['queued' if 'status=queued' in path else 'in_progress']}
            run_id = int(path.split('/runs/')[1].split('/')[0])
            return {'jobs': jobs[run_id]}
        gh.request = request
        queued, unfinished = gh.queued_jobs('publish-images.yml', 'main', 'hmlab-publish-')
        self.assertEqual(queued, {1: 1})
        self.assertEqual(unfinished, {1, 4})

    def test_run_of(self):
        self.assertEqual(controller.run_of('hmlab-pub-44399403947-abc123', self.P), 44399403947)
        self.assertIsNone(controller.run_of('hmlab-pub-x-1', self.P))


class RecycleTest(unittest.TestCase):
    NOW = controller.datetime.datetime(2026, 11, 20, 10, 38, 0)
    OLD = 'hmlab-ci-1120043800-aaaaaa'      # 6 h old
    OLDER = 'hmlab-ci-1120043000-bbbbbb'    # 6 h 8 min old
    YOUNG = 'hmlab-ci-1120090000-cccccc'    # 1 h 38 min old

    def names(self):
        counter = iter(range(100))
        return lambda: f'hmlab-ci-test-{next(counter)}'

    def run_once(self, gh, vm, max_runners=3):
        return controller.reconcile(gh, vm, max_runners, [], self.names(), recycle_seconds=5 * 3600,
                                    prefix='hmlab-ci-', now=self.NOW)

    def test_retires_the_oldest_idle_runner_and_replaces_it(self):
        gh = FakeGitHub([
            {'id': 1, 'name': self.OLD, 'status': 'online', 'busy': False},
            {'id': 2, 'name': self.OLDER, 'status': 'online', 'busy': False},
            {'id': 3, 'name': self.YOUNG, 'status': 'online', 'busy': False},
        ])
        vm = StoppableVM({self.OLD, self.OLDER, self.YOUNG})
        self.assertEqual(self.run_once(gh, vm), (2, 1, 0))
        self.assertEqual(gh.deleted, [2])            # one per pass, oldest first
        self.assertEqual(vm.stopped, [self.OLDER])
        self.assertEqual([n for n, _ in vm.started], ['hmlab-ci-test-0'])

    def test_busy_offline_and_young_runners_are_kept(self):
        gh = FakeGitHub([
            {'id': 1, 'name': self.OLD, 'status': 'online', 'busy': True},
            {'id': 2, 'name': self.OLDER, 'status': 'offline', 'busy': False},
            {'id': 3, 'name': self.YOUNG, 'status': 'online', 'busy': False},
        ])
        vm = StoppableVM({self.OLD, self.OLDER, self.YOUNG})
        self.assertEqual(self.run_once(gh, vm), (3, 0, 0))
        self.assertEqual((gh.deleted, vm.stopped), ([], []))

    def test_a_runner_that_just_got_a_job_is_left_alone(self):
        class Refusing(FakeGitHub):
            def delete_runner(self, runner_id):
                if runner_id == 2:
                    raise controller.urllib.error.HTTPError('u', 422, 'busy', None, None)
                super().delete_runner(runner_id)
        gh = Refusing([
            {'id': 1, 'name': self.OLD, 'status': 'online', 'busy': False},
            {'id': 2, 'name': self.OLDER, 'status': 'online', 'busy': False},
        ])
        vm = StoppableVM({self.OLD, self.OLDER})
        self.run_once(gh, vm)
        self.assertEqual((gh.deleted, vm.stopped), ([1], [self.OLD]))

    def test_other_github_errors_stop_the_pass(self):
        class Failing(FakeGitHub):
            def delete_runner(self, runner_id):
                raise controller.urllib.error.HTTPError('u', 500, 'error', None, None)
        gh = Failing([{'id': 1, 'name': self.OLD, 'status': 'online', 'busy': False}])
        vm = StoppableVM({self.OLD})
        with self.assertRaises(controller.urllib.error.HTTPError):
            self.run_once(gh, vm)
        self.assertEqual(vm.stopped, [])

    def test_recycling_is_off_by_default(self):
        gh = FakeGitHub([{'id': 1, 'name': self.OLDER, 'status': 'online', 'busy': False}])
        vm = StoppableVM({self.OLDER})
        self.assertEqual(controller.reconcile(gh, vm, 1, [], self.names()), (1, 0, 0))
        self.assertEqual(vm.stopped, [])

    def test_units_github_no_longer_lists_are_stopped_and_replaced(self):
        gh = FakeGitHub([{'id': 3, 'name': self.YOUNG, 'status': 'online', 'busy': False}])
        fresh = 'hmlab-ci-1120103500-dddddd'  # 3 min old: may not be listed yet
        vm = StoppableVM({self.OLD, self.YOUNG, fresh})
        result = controller.reconcile(gh, vm, 3, [], self.names(), prefix='hmlab-ci-',
                                      now=self.NOW, orphan_seconds=600)
        self.assertEqual(vm.stopped, [self.OLD])
        self.assertEqual(result, (2, 1, 0))
        self.assertEqual(gh.deleted, [])

    def test_a_failed_stop_is_retried_on_the_next_pass(self):
        class Flaky(StoppableVM):
            fail = True
            def stop(self, name):
                if Flaky.fail:
                    Flaky.fail = False
                    raise subprocess.CalledProcessError(64, 'ssh')
                super().stop(name)
        gh = FakeGitHub([{'id': 1, 'name': self.OLD, 'status': 'online', 'busy': False}])
        vm = Flaky({self.OLD})
        with self.assertRaises(subprocess.CalledProcessError):
            controller.reconcile(gh, vm, 1, [], self.names(), recycle_seconds=5 * 3600,
                                 prefix='hmlab-ci-', now=self.NOW, orphan_seconds=600)
        self.assertEqual(gh.deleted, [1])
        gh._runners = []  # GitHub removed it, the unit still runs
        self.assertEqual(controller.reconcile(gh, vm, 1, [], self.names(), recycle_seconds=5 * 3600,
                                              prefix='hmlab-ci-', now=self.NOW, orphan_seconds=600), (0, 1, 0))
        self.assertEqual(vm.stopped, [self.OLD])

    def test_started_at(self):
        dt = controller.datetime.datetime
        f = controller.started_at
        self.assertEqual(f(self.OLD, 'hmlab-ci-', self.NOW), dt(2026, 11, 20, 4, 38, 0))
        self.assertEqual(f('hmlab-ci-1231235900-ab', 'hmlab-ci-', dt(2027, 1, 1, 1, 0)), dt(2026, 12, 31, 23, 59))
        self.assertIsNone(f('hmlab-ci-test-1', 'hmlab-ci-', self.NOW))
        self.assertIsNone(f('hmlab-ci-1399000000-ab', 'hmlab-ci-', self.NOW))
        now = dt.now()
        self.assertLess(abs((f(controller.new_name(), 'hmlab-ci-', now) - now).total_seconds()), 60)


class RenderTest(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        tmp = pathlib.Path(self.tmp.name)
        self.host_key = tmp / 'host'
        # Placeholder key material built at runtime so no key-shaped literal sits in Git.
        self.host_key.write_text('-----BEGIN OPENSSH ' + 'PRIVATE KEY-----\nplaceholder\n')
        (tmp / 'host.pub').write_text('ssh-ed25519 AAAAhost hmlab-ci-runner\n')
        self.controller_key = tmp / 'controller.pub'
        self.controller_key.write_text('ssh-ed25519 AAAAcontroller hmlab-ci-controller\n')
        self.out = tmp / 'user-data.yaml'

    def tearDown(self):
        self.tmp.cleanup()

    def render(self, **overrides):
        args = {'--controller-key': self.controller_key, '--controller-address': '10.0.0.50',
                '--host-key': self.host_key, '--lan': '10.0.0.0/24', '--dns': '10.0.0.1',
                '--output': self.out}
        args.update(overrides)
        argv = [str(v) for pair in args.items() for v in pair]
        return renderer.main(argv)

    def test_renders_cloud_config(self):
        self.assertEqual(self.render(), 0)
        text = self.out.read_text()
        self.assertTrue(text.startswith('#cloud-config\n'))
        config = json.loads(text.split('\n', 1)[1])
        files = {f['path']: f for f in config['write_files']}
        self.assertEqual(files['/root/.ssh/authorized_keys']['content'],
                         'restrict,command="/usr/local/sbin/hmlab-ci-launch" ssh-ed25519 AAAAcontroller hmlab-ci-controller\n')
        firewall = files['/etc/hmlab-ci/firewall.nft']['content']
        self.assertIn('elements = { 10.0.0.0/24 }', firewall)
        self.assertIn('ip saddr 10.0.0.50 tcp dport 22 accept', firewall)
        self.assertNotIn('flush ruleset', [l.strip() for l in firewall.splitlines()])
        self.assertNotRegex(text, r'@[A-Z_]+@')
        self.assertIn('JOB_MEMORY=3g', files['/etc/hmlab-ci/vm.env']['content'])
        self.assertIn('DNS_RESOLVER=169.254.53.53', files['/etc/hmlab-ci/vm.env']['content'])
        self.assertIn('ip daddr 169.254.53.53 ip saddr != @lan', firewall)
        self.assertIn('tcp option maxseg size set 1452', firewall)
        self.assertEqual(firewall.count('jump clamp'), 2)
        self.assertIn('tcp_mtu_probing = 1', files['/etc/sysctl.d/60-hmlab-ci.conf']['content'])
        self.assertIn('interface: 169.254.53.53', files['/etc/unbound/unbound.conf.d/hmlab-ci.conf']['content'])
        self.assertIn('169.254.53.53/32', files['/etc/systemd/system/hmlab-ci-dns.service']['content'])
        self.assertEqual(files['/etc/hmlab-ci/resolv.conf']['content'].splitlines()[1:3],
                         ['nameserver 127.0.0.1', 'nameserver 10.0.0.1'])
        self.assertIn('unbound', config['packages'])
        self.assertIn('PKG_CACHE_IMAGE=nginx:1.28-alpine', files['/etc/hmlab-ci/vm.env']['content'])
        pkg = files['/etc/hmlab-ci/pkg-cache.conf']['content']
        self.assertIn('max_size=20g', pkg)
        self.assertIn('resolver 169.254.53.53', pkg)
        self.assertIn('listen 8073;', pkg)
        # A recreated package cache is reattached to runners already waiting for a job.
        self.assertIn('docker network connect --alias pkgcache "$net" hmlab-ci-pkg-cache',
                      files['/usr/local/sbin/hmlab-ci-refresh']['content'])
        self.assertIn('set $alpine dl-cdn.alpinelinux.org;', pkg)
        self.assertEqual(files['/usr/local/sbin/hmlab-ci-job']['permissions'], '0755')
        # Local copies: Trivy database and pinned actions, refreshed every 6 hours, read-only in jobs.
        for script in ('hmlab-ci-cache-refresh', 'hmlab-ci-prefetch-actions'):
            self.assertEqual(files['/usr/local/sbin/' + script]['permissions'], '0755')
        self.assertIn('OnCalendar=*-*-* 01/6:30:00', files['/etc/systemd/system/hmlab-ci-cache-refresh.timer']['content'])
        self.assertIn(['systemctl', 'enable', 'hmlab-ci-cache-refresh.timer'], config['runcmd'])
        job = files['/usr/local/sbin/hmlab-ci-job']['content']
        self.assertIn('/var/lib/hmlab-ci/trivy:/opt/hmlab-ci/trivy:ro', job)
        self.assertIn('ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE=/opt/hmlab-ci/actions', job)
        actions = files['/etc/hmlab-ci/actions.list']['content'].splitlines()[1:]
        self.assertTrue(actions)
        self.assertTrue(all(re.fullmatch(r'[\w.-]+/[\w.-]+@[0-9a-f]{40}', line) for line in actions))
        self.assertTrue(any(line.startswith('aquasecurity/trivy-action@') for line in actions))
        self.assertIn('ARG TRIVY_VERSION=', files['/etc/hmlab-ci/runner/Dockerfile']['content'])
        # The mirror check drops layer entries whose file expired (empty layers, 2026-12-09).
        check = files['/usr/local/sbin/hmlab-ci-mirror-check']
        self.assertEqual(check['permissions'], '0755')
        self.assertIn("-path '*/_layers/sha256/*/link'", check['content'])
        self.assertIn('docker restart hmlab-ci-mirror', check['content'])
        self.assertIn('OnUnitActiveSec=15min', files['/etc/systemd/system/hmlab-ci-mirror-check.timer']['content'])
        self.assertIn(['systemctl', 'enable', '--now', 'hmlab-ci-mirror-check.timer'], config['runcmd'])
        # gitleaks in the runner image must be the version and checksum ci.yml expects.
        dockerfile = files['/etc/hmlab-ci/runner/Dockerfile']['content']
        workflow = (HERE.parents[2] / '.github/workflows/ci.yml').read_text()
        for name in ('GITLEAKS_VERSION', 'GITLEAKS_SHA256'):
            value = re.search(rf'^ARG {name}=(\S+)$', dockerfile, re.M).group(1)
            self.assertIn(f'{name}: {value}', workflow)
        self.assertIn('git.hmlab-real', files['/etc/hmlab-ci/runner/Dockerfile']['content'])
        self.assertIn('HMLAB_GIT_STALL_SECONDS', files['/etc/hmlab-ci/runner/git-watchdog']['content'])
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o600)
        self.assertNotIn('token', json.dumps(config['write_files']).lower().replace('tokens', ''))

    def test_rejects_bad_input(self):
        self.assertEqual(self.render(**{'--lan': 'not-a-network'}), 2)
        self.assertEqual(self.render(**{'--dns': ''}), 2)
        self.assertEqual(self.render(**{'--job-memory': '3g; rm -rf /'}), 2)
        self.assertEqual(self.render(**{'--pkg-cache-size': '20g; x'}), 2)
        self.assertEqual(self.render(**{'--mss': '1500'}), 2)
        self.controller_key.write_text('ssh-rsa AAAA other\n')
        self.assertEqual(self.render(), 2)
        self.assertFalse(self.out.exists())



def tarball(top, files):
    buffer = io.BytesIO()
    with tarfile.open(fileobj=buffer, mode='w:gz') as archive:
        for name, text in files.items():
            data = text.encode()
            info = tarfile.TarInfo(f'{top}/{name}')
            info.size = len(data)
            archive.addfile(info, io.BytesIO(data))
    return buffer.getvalue()


class PrefetchActionsTest(unittest.TestCase):
    A, B, C = 'a' * 40, 'b' * 40, 'c' * 40

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.dir = pathlib.Path(self.tmp.name)
        self.fetched = []
        archives = {
            ('o', 'outer', self.A): tarball('outer-' + self.A, {'action.yml': f'runs:\n  steps:\n    - uses: o/inner@{self.B} # v1\n'}),
            ('o', 'inner', self.B): tarball('inner-' + self.B, {'action.yaml': 'runs: {using: node24}\n'}),
        }
        real = prefetch.download

        def fake(owner, repo, sha):
            self.fetched.append((owner, repo, sha))
            return archives[(owner, repo, sha)]
        prefetch.download = fake
        self.addCleanup(setattr, prefetch, 'download', real)
        self.addCleanup(self.tmp.cleanup)

    def test_caches_listed_and_nested_actions_and_prunes_old_ones(self):
        listing = self.dir / 'actions.list'
        listing.write_text(f'# comment\no/outer@{self.A}\n')
        cache = self.dir / 'cache'
        (cache / 'o_old').mkdir(parents=True)
        (cache / 'o_old' / (self.C + '.tar.gz')).write_bytes(b'stale')
        self.assertEqual(prefetch.main(listing, cache), 0)
        self.assertTrue((cache / 'o_outer' / (self.A + '.tar.gz')).is_file())
        self.assertTrue((cache / 'o_inner' / (self.B + '.tar.gz')).is_file())
        self.assertFalse((cache / 'o_old' / (self.C + '.tar.gz')).exists())
        self.assertEqual(prefetch.main(listing, cache), 0)
        self.assertEqual(len(self.fetched), 2)  # second run: everything already cached

    def test_a_failed_download_is_reported_and_others_still_cached(self):
        listing = self.dir / 'actions.list'
        listing.write_text(f'o/missing@{self.C}\no/inner@{self.B}\n')
        cache = self.dir / 'cache'
        self.assertEqual(prefetch.main(listing, cache), 1)
        self.assertTrue((cache / 'o_inner' / (self.B + '.tar.gz')).is_file())

    def test_archive_layout_is_checked(self):
        bad = tarball('something-else', {'action.yml': ''})

        class Response(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *exc):
                return False
        real = prefetch.urllib.request.urlopen
        prefetch.urllib.request.urlopen = lambda url, timeout: Response(bad)
        self.addCleanup(setattr, prefetch.urllib.request, 'urlopen', real)
        with self.assertRaises(ValueError):
            type(self).real_download('o', 'outer', self.A)

    real_download = staticmethod(prefetch.download)



class GitWatchdogTest(unittest.TestCase):
    """vm/git-watchdog, run as a process against a fake real git."""
    WATCHDOG = HERE / 'vm' / 'git-watchdog'

    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.fake = pathlib.Path(self.tmp.name) / 'git-real'
        # The fake records its arguments; "fetch" stalls silently or keeps doing I/O for 6 s.
        self.fake.write_text(
            '#!/usr/bin/env python3\n'
            'import os, sys, time\n'
            'args = sys.argv[1:]\n'
            'open(os.environ["ARGS_FILE"], "w").write("\\n".join([sys.argv[0]] + args))\n'
            'mode = os.environ.get("FAKE_MODE", "")\n'
            'if "fetch" in args and mode == "stall":\n'
            '    time.sleep(30)\n'
            'if "fetch" in args and mode == "busy":\n'
            '    end = time.time() + 6\n'
            '    while time.time() < end:\n'
            '        os.read(os.open("/dev/zero", os.O_RDONLY), 4096)\n'
            '        time.sleep(0.5)\n'
            'calls = os.environ.get("CALLS_FILE")\n'
            'if calls:\n'
            '    with open(calls, "a") as f: f.write("x")\n'
            '    count = len(open(calls).read())\n'
            '    if count <= int(os.environ.get("FAIL_TIMES", "0")):\n'
            '        sys.stderr.write(os.environ["FAIL_TEXT"] + "\\n")\n'
            '        sys.exit(128)\n'
            'sys.stdout.write("out:" + " ".join(args))\n'
            'sys.exit(int(os.environ.get("FAKE_EXIT", "0")))\n')
        self.calls_file = pathlib.Path(self.tmp.name) / 'calls'
        self.fake.chmod(0o755)
        self.args_file = pathlib.Path(self.tmp.name) / 'args'

    def run_git(self, *args, **env):
        environ = {'PATH': '/usr/bin:/bin', 'HMLAB_GIT_REAL': str(self.fake), 'ARGS_FILE': str(self.args_file),
                   'HMLAB_GIT_STALL_SECONDS': '5', **env}
        started = time.monotonic()
        result = subprocess.run([str(self.WATCHDOG), *args], capture_output=True, text=True, env=environ, timeout=40)
        return result, time.monotonic() - started

    def recorded(self):
        # Arguments after argv[0] (a #! script always sees its own path as argv[0]).
        return self.args_file.read_text().split('\n')[1:]

    def test_other_commands_run_the_real_git_unchanged(self):
        result, _ = self.run_git('config', '--local', 'gc.auto', '0', FAKE_EXIT='3')
        self.assertEqual(result.returncode, 3)
        self.assertEqual(result.stdout, 'out:config --local gc.auto 0')
        self.assertEqual(self.recorded(), ['config', '--local', 'gc.auto', '0'])

    def test_network_commands_get_low_speed_limits_and_keep_exit_code(self):
        result, _ = self.run_git('-c', 'protocol.version=2', 'fetch', '--depth=1', 'origin', FAKE_EXIT='1')
        self.assertEqual(result.returncode, 1)
        self.assertEqual(self.recorded(), ['-c', 'http.lowSpeedLimit=1000', '-c', 'http.lowSpeedTime=30',
                                           '-c', 'protocol.version=2', 'fetch', '--depth=1', 'origin'])

    def test_a_silent_fetch_is_stopped(self):
        result, took = self.run_git('-C', '/tmp', 'fetch', 'origin', FAKE_MODE='stall', HMLAB_GIT_FETCH_ATTEMPTS='1')
        self.assertEqual(result.returncode, 128)
        self.assertIn('hmlab git watchdog', result.stderr)
        self.assertLess(took, 15)

    def test_a_fetch_that_keeps_moving_is_not_stopped(self):
        result, took = self.run_git('fetch', 'origin', FAKE_MODE='busy')
        self.assertEqual(result.returncode, 0)
        self.assertGreaterEqual(took, 6)

    CURL_28 = ('error: RPC failed; curl 28 Operation too slow. Less than 100000 bytes/sec transferred '
               'the last 30 seconds')

    def calls(self):
        return len(self.calls_file.read_text()) if self.calls_file.exists() else 0

    def test_a_fetch_that_hits_a_network_error_is_retried(self):
        result, _ = self.run_git('fetch', 'origin', CALLS_FILE=str(self.calls_file), FAIL_TIMES='2',
                                 FAIL_TEXT=self.CURL_28)
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.calls(), 3)
        self.assertEqual(result.stdout, 'out:-c http.lowSpeedLimit=1000 -c http.lowSpeedTime=30 fetch origin')
        # git's own error still reaches the caller's log, followed by the retry notice.
        self.assertIn('curl 28', result.stderr)
        self.assertIn('attempt 2 of 4', result.stderr)

    def test_retries_stop_after_the_configured_attempts(self):
        result, _ = self.run_git('ls-remote', 'origin', CALLS_FILE=str(self.calls_file), FAIL_TIMES='9',
                                 FAIL_TEXT='fatal: early EOF', HMLAB_GIT_FETCH_ATTEMPTS='2')
        self.assertEqual(result.returncode, 128)
        self.assertEqual(self.calls(), 2)

    def test_other_fetch_errors_are_not_retried(self):
        result, _ = self.run_git('fetch', 'origin', 'nope', CALLS_FILE=str(self.calls_file), FAIL_TIMES='9',
                                 FAIL_TEXT="fatal: couldn't find remote ref nope")
        self.assertEqual(result.returncode, 128)
        self.assertEqual(self.calls(), 1)
        self.assertIn("couldn't find remote ref", result.stderr)

    def test_clone_is_not_retried(self):
        result, _ = self.run_git('clone', 'https://example.invalid/x', CALLS_FILE=str(self.calls_file),
                                 FAIL_TIMES='9', FAIL_TEXT=self.CURL_28)
        self.assertEqual(result.returncode, 128)
        self.assertEqual(self.calls(), 1)

    def test_a_stopped_fetch_is_retried(self):
        result, _ = self.run_git('fetch', 'origin', FAKE_MODE='stall', HMLAB_GIT_FETCH_ATTEMPTS='2')
        self.assertEqual(result.returncode, 128)
        self.assertEqual(result.stderr.count('hmlab git watchdog'), 2)
        self.assertIn('attempt 1 of 2', result.stderr)

    def test_the_watchdog_can_be_turned_off(self):
        result, _ = self.run_git('fetch', 'origin', HMLAB_GIT_WATCHDOG='0')
        self.assertEqual(result.returncode, 0)
        self.assertEqual(self.recorded(), ['fetch', 'origin'])

    def test_subcommand_parsing(self):
        watchdog = load('ci_git_watchdog', 'vm/git-watchdog')
        self.assertEqual(watchdog.subcommand(['-c', 'a=b', '-C', 'dir', '--no-pager', 'ls-remote', 'x']), 'ls-remote')
        self.assertEqual(watchdog.subcommand(['--git-dir', 'fetch', 'log']), 'log')
        self.assertIsNone(watchdog.subcommand(['--version']))


if __name__ == '__main__':
    unittest.main()
