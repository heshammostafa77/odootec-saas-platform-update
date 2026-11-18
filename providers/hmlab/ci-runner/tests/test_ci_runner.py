"""Offline tests for the HMLAB CI runner controller and cloud-init renderer."""
import importlib.util
import json
import pathlib
import subprocess
import tempfile
import unittest

HERE = pathlib.Path(__file__).resolve().parents[1]


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, HERE / file)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


controller = load('ci_controller', 'controller.py')
renderer = load('ci_render', 'render-user-data.py')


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
        self.assertEqual(files['/usr/local/sbin/hmlab-ci-job']['permissions'], '0755')
        self.assertEqual(self.out.stat().st_mode & 0o777, 0o600)
        self.assertNotIn('token', json.dumps(config['write_files']).lower().replace('tokens', ''))

    def test_rejects_bad_input(self):
        self.assertEqual(self.render(**{'--lan': 'not-a-network'}), 2)
        self.assertEqual(self.render(**{'--dns': ''}), 2)
        self.assertEqual(self.render(**{'--job-memory': '3g; rm -rf /'}), 2)
        self.controller_key.write_text('ssh-rsa AAAA other\n')
        self.assertEqual(self.render(), 2)
        self.assertFalse(self.out.exists())


if __name__ == '__main__':
    unittest.main()
