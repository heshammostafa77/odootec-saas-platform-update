#!/usr/bin/env python3
"""Build-pipeline regression run on the disposable HMLAB test projects.

Pushes scripted commits to the test repositories and checks each build's
outcome, the database module version and the site's availability during the
rollout. It only ever touches the projects in TARGETS below; never point it at
a customer project.

Requirements on the admin machine: kubectl access to the HMLAB cluster (set
KUBECTL, default uses /etc/kubernetes/admin.conf through sudo), `gh` signed in
with push access to the test repositories, git and curl.

    scripts/build-regression.py                  # project + SaaS suites
    scripts/build-regression.py --suite project  # build-e2e-test only
    scripts/build-regression.py --suite saas     # disposable SaaS tenant only

Setup for the project suite: a portal project `build-e2e-test` on that repository
with e2e_probe installed on Production (Odoo Apps, or `odoo -i e2e_probe` once) and a
Staging forked as branch STG-1 (its STG-1 must not be behind PRD when forking).

Takes about 30 minutes. Exit status 0 only when every case passes. Results are
also written as JSON to --output (default: a new temporary directory).
"""
import argparse
import hashlib
import json
import os
import re
import shlex
import subprocess
import sys
import tempfile
import threading
import time
import urllib.error
import urllib.request

NAMESPACE = 'hmlab-projects'
KUBECTL = shlex.split(os.environ.get('KUBECTL', 'sudo -n kubectl --kubeconfig /etc/kubernetes/admin.conf'))
TERMINAL = {'succeeded', 'failed', 'superseded', 'skipped', 'rolled_back', 'recovery_required'}



def staging_environment(project, branch):
    """The portal names a Staging environment <project>-stg-<first 12 hex of sha256(branch)> (forkStaging)."""
    return project + '-stg-' + hashlib.sha256(branch.encode()).hexdigest()[:12]


# Disposable test targets only.
TARGETS = {
    'project': {
        'repository': 'heshammostafa77/build-e2e-test',
        'module': 'e2e_probe',
        'production': {'branch': 'PRD', 'environment': 'build-e2e-test',
                       'host': 'build-e2e-test.dev.odootec.com'},
        'staging': {'branch': 'STG-1', 'environment': staging_environment('build-e2e-test', 'STG-1'),
                    'host': staging_environment('build-e2e-test', 'STG-1') + '.dev.odootec.com'},
    },
    'saas': {
        # "Disposable isolation c" SaaS subscription. Its Kit modules are only
        # changed temporarily; the last case restores the starting files.
        'repository': 'heshammostafa77/saas-1d76ed31cc8e4879a5a39fc95',
        'module': 'mdx_backup_lite',
        'production': {'branch': 'PRD', 'environment': 'saas-1d76ed31cc8e4879a5a39fc95',
                       'host': 'isolation-58a6ec1e-c.dev.odootec.com'},
    },
}
CUSTOMER_GUARD = re.compile(r'^saas-(786e8cec|ff65dbe7)')  # talabat, عقارى

BROKEN_XML = '''<odoo>
  <record id="hmlab_regression_broken" model="ir.config_parameter">
    <field name="key">hmlab.regression.broken</field>
    <field name="value" ref="does_not_exist.nowhere"/>
  </record>
</odoo>
'''
FAILING_MIGRATION = '''import os


def migrate(cr, version):
    # HMLAB regression drill: fails only in the Production upgrade Job, never in the check.
    if '-upgrade-' in os.environ.get('HOSTNAME', ''):
        raise RuntimeError('HMLAB regression drill: Production-only upgrade failure')
'''
NEVER_READY = '''
import sys as _hmlab_sys
if '--proxy-mode' in _hmlab_sys.argv:
    # HMLAB regression drill: the server never starts; checks and Jobs are unaffected.
    raise RuntimeError('HMLAB regression drill: this revision never becomes ready')
'''


def run(*args, cwd=None, check=True):
    result = subprocess.run(args, cwd=cwd, capture_output=True, text=True)
    if check and result.returncode:
        raise RuntimeError(' '.join(args[:3]) + ' failed: ' + (result.stderr or result.stdout).strip()[-400:])
    return result.stdout


def kubectl(*args, check=True):
    return run(*KUBECTL, '-n', NAMESPACE, *args, check=check)


def build_records():
    items = json.loads(kubectl('get', 'cm', '-l', 'hmlab.io/build-record=true', '-o', 'json'))['items']
    return [json.loads(item['data']['state']) for item in items if 'state' in item.get('data', {})]


def active_builds(environments):
    return [s for s in build_records() if s.get('environment') in environments and s.get('phase') not in TERMINAL]


def module_version(environment, module):
    primary = kubectl('get', 'cluster.postgresql.cnpg.io', environment + '-db',
                      '-o', 'jsonpath={.status.currentPrimary}').strip()
    out = kubectl('exec', primary, '-c', 'postgres', '--', 'psql', '-U', 'postgres', '-d', 'odoo', '-At', '-c',
                  "SELECT coalesce(latest_version, '') FROM ir_module_module WHERE name='%s' AND state='installed'" % module)
    return out.strip() or None


class Probe:
    """Requests the login page every 0.5 s while a build runs."""

    def __init__(self, host):
        self.url = 'https://' + host + '/web/login'
        self.ok = self.failed = 0
        self.errors = []
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True)

    def _loop(self):
        while not self._stop.is_set():
            try:
                with urllib.request.urlopen(self.url, timeout=5) as response:
                    status = response.status
            except urllib.error.HTTPError as error:
                status = error.code
            except Exception as error:  # timeouts and resets count as failures
                status = type(error).__name__
            if status == 200:
                self.ok += 1
            else:
                self.failed += 1
                if len(self.errors) < 5:
                    self.errors.append(time.strftime('%H:%M:%S') + ' ' + str(status))
            self._stop.wait(0.5)

    def __enter__(self):
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join()


class Repo:
    def __init__(self, workdir, repository):
        self.path = os.path.join(workdir, repository.split('/')[1])
        run('git', '-c', 'credential.helper=', '-c', 'credential.helper=!gh auth git-credential',
            'clone', '-q', 'https://github.com/' + repository + '.git', self.path)
        self.git('config', 'credential.helper', '')
        self.git('config', '--add', 'credential.helper', '!gh auth git-credential')
        self.git('config', 'user.name', 'HMLAB regression')
        self.git('config', 'user.email', 'regression@odootec.com')

    def git(self, *args, check=True):
        return run('git', *args, cwd=self.path, check=check).strip()

    def checkout(self, branch):
        self.git('fetch', '-q', 'origin')
        self.git('checkout', '-q', '-B', branch, 'origin/' + branch)

    def file(self, relative):
        return os.path.join(self.path, relative)

    def read(self, relative):
        with open(self.file(relative)) as handle:
            return handle.read()

    def write(self, relative, text):
        os.makedirs(os.path.dirname(self.file(relative)), exist_ok=True)
        with open(self.file(relative), 'w') as handle:
            handle.write(text)

    def manifest(self, module):
        for name in (module + '/__manifest__.py', 'addons/' + module + '/__manifest__.py'):
            if os.path.exists(self.file(name)):
                return name
        raise RuntimeError('Module ' + module + ' not found in the repository')

    def version(self, module):
        match = re.search(r'''(['"])version\1\s*:\s*(['"])([0-9.]+)\2''', self.read(self.manifest(module)))
        return match.group(3)

    def set_version(self, module, version):
        name = self.manifest(module)
        text = re.sub(r'''((['"])version\2\s*:\s*(['"]))[0-9.]+(\3)''', r'\g<1>' + version + r'\4',
                      self.read(name), count=1)
        self.write(name, text)

    def commit_push(self, branch, message):
        self.git('add', '-A')
        self.git('commit', '-q', '--allow-empty', '-m', message)
        self.git('push', '-q', 'origin', 'HEAD:' + branch)
        return self.git('rev-parse', 'HEAD')


def bump(version, step=1):
    parts = version.split('.')
    parts[-1] = str(int(parts[-1]) + step)
    return '.'.join(parts)


def add_data_file(repo, module, relative, content):
    """Write a data file and list it in the module manifest's data entry."""
    repo.write(module_dir(repo, module) + '/' + relative, content)
    name = repo.manifest(module)
    text = repo.read(name)
    new = re.sub(r'''(['"]data['"]\s*:\s*\[)''', lambda m: m.group(1) + "\n        '" + relative + "',", text, count=1)
    if new == text:
        new = re.sub(r'\{', "{\n    'data': ['" + relative + "'],", text, count=1)
    repo.write(name, new)


def module_dir(repo, module):
    return os.path.dirname(repo.manifest(module))


def reset_module(repo, module, commit):
    """Make the module directory exactly as it was at commit (drops added files)."""
    path = module_dir(repo, module)
    repo.git('rm', '-rq', path)
    repo.git('checkout', commit, '--', path)


def wait_build(environment, sha, timeout=1800):
    deadline = time.time() + timeout
    seen = None
    while time.time() < deadline:
        matches = [s for s in build_records() if s.get('environment') == environment and s.get('sha') == sha]
        if matches:
            state = max(matches, key=lambda s: s['createdAt'])
            if state['phase'] != seen:
                seen = state['phase']
                print('    ' + time.strftime('%H:%M:%S') + ' ' + seen, flush=True)
            if seen in TERMINAL:
                return state
        time.sleep(5)
    raise RuntimeError('Timed out waiting for the build of ' + sha[:7])


class Runner:
    def __init__(self, output):
        self.output = output
        self.results = []

    def case(self, name, target, side, repo, message, change, expect):
        """Apply change(repo) on the side's branch, push, watch the build and check expect(result)."""
        env = target[side]
        print('\n=== ' + name + ' (' + env['environment'] + ' ' + env['branch'] + ')', flush=True)
        started = time.time()
        record = {'case': name, 'environment': env['environment']}
        try:
            repo.checkout(env['branch'])
            change(repo)
            sha = repo.commit_push(env['branch'], 'HMLAB regression: ' + message)
            record['sha'] = sha[:7]
            with Probe(env['host']) as probe:
                state = wait_build(env['environment'], sha)
            record.update(phase=state['phase'], seconds=round(time.time() - started),
                          probe_ok=probe.ok, probe_failed=probe.failed, probe_errors=probe.errors,
                          live=bool(state.get('live')), backup=state.get('backup'),
                          warnings=state.get('warnings') or [], reason=state.get('failureReason'),
                          message=(state.get('message') or '')[-300:],
                          db_version=module_version(env['environment'], target['module']))
            problems = [p for p in expect(record) if p]
        except Exception as error:  # report and continue with the next case
            problems = ['error: ' + str(error)]
        record['passed'] = not problems
        record['problems'] = problems
        self.results.append(record)
        print('    ' + ('PASS' if record['passed'] else 'FAIL ' + '; '.join(problems)) +
              ' | ' + str(record.get('phase')) + ' ' + str(record.get('seconds')) + 's'
              ' | probe ' + str(record.get('probe_ok')) + ' ok / ' + str(record.get('probe_failed')) + ' failed'
              ' | db ' + str(record.get('db_version')), flush=True)
        return record

    def report(self):
        width = max(len(r['case']) for r in self.results)
        print('\n' + 'Case'.ljust(width) + '  Result  Phase          Time   Probe fails  DB version')
        for r in self.results:
            print(r['case'].ljust(width) + '  ' + ('PASS  ' if r['passed'] else 'FAIL  ') + '  ' +
                  str(r.get('phase')).ljust(13) + '  ' + (str(r.get('seconds', '-')) + 's').rjust(5) + '  ' +
                  str(r.get('probe_failed', '-')).rjust(11) + '  ' + str(r.get('db_version')))
        path = os.path.join(self.output, 'build-regression.json')
        with open(path, 'w') as handle:
            json.dump(self.results, handle, indent=2)
        print('\nResults: ' + path)
        return all(r['passed'] for r in self.results)


def expect(phase, live=None, backup=None, max_probe_failures=None, version=None, warning=None, reason=None):
    def check(r):
        yield None if r['phase'] == phase else 'phase ' + r['phase'] + ', expected ' + phase
        if live is not None:
            yield None if r['live'] == live else ('expected a live rollout' if live else 'expected the full path')
        if backup is not None:
            yield None if bool(r['backup']) == backup else ('expected a backup' if backup else 'unexpected backup')
        if max_probe_failures is not None:
            yield None if r['probe_failed'] <= max_probe_failures else str(r['probe_failed']) + ' failed requests'
        if version is not None:
            yield None if r['db_version'] == version() else 'database has ' + str(r['db_version']) + ', expected ' + version()
        if warning is True:
            yield None if any('older' in w for w in r['warnings']) else 'expected an older-code warning'
        if warning is False:
            yield None if not r['warnings'] else 'unexpected warnings: ' + '; '.join(r['warnings'])
        if reason:
            yield None if reason in (r['reason'] or '') + r['message'] else 'expected "' + reason + '" in the failure'
    return check


def project_suite(runner, workdir):
    target = TARGETS['project']
    module = target['module']
    repo = Repo(workdir, target['repository'])
    prd, stg = target['production']['environment'], target['staging']['environment']
    repo.checkout('PRD')
    start = module_version(prd, module)
    v = {'prd': start, 'next': bump(start)}
    print('Production database has ' + module + ' ' + start)
    stamp = time.strftime('%Y-%m-%dT%H:%M:%S')
    keep = {}

    def code_only(r):
        r.write('REGRESSION-RUN.txt', 'Last regression run: ' + stamp + '\n')

    def upgrade(r):
        r.set_version(module, v['next'])

    def remember(r):
        keep['good'] = r.git('rev-parse', 'HEAD')

    def broken(r):
        remember(r)
        r.set_version(module, bump(v['next']))
        add_data_file(r, module, 'data/hmlab_regression_broken.xml', BROKEN_XML)

    def prod_only_failure(r):
        reset_module(r, module, keep['good'])
        failing = bump(v['next'])
        r.set_version(module, failing)
        r.write(module_dir(r, module) + '/migrations/' + failing + '/post-migrate.py', FAILING_MIGRATION)

    def restore_good(r):
        reset_module(r, module, keep['good'])
        r.write('REGRESSION-RUN.txt', 'Last regression run: ' + stamp + ' (cleaned up)\n')

    def sync_from_production(r):
        r.git('merge', '-q', '--no-edit', '-X', 'theirs', 'origin/PRD')

    def staging_ahead(r):
        r.set_version(module, bump(v['next']))

    def staging_behind(r):
        r.set_version(module, v['next'])

    def staging_fixed(r):
        r.set_version(module, bump(v['next']))

    def merge_to_production(r):
        r.git('merge', '-q', '--no-edit', 'origin/STG-1')

    nxt = lambda: v['next']
    ahead = lambda: bump(v['next'])
    runner.case('P1 code-only push', target, 'production', repo, 'code-only change', code_only,
                expect('succeeded', live=True, backup=False, max_probe_failures=0, version=lambda: start))
    runner.case('P2 version bump', target, 'production', repo, 'version bump ' + v['next'], upgrade,
                expect('succeeded', live=False, backup=True, version=nxt))
    runner.case('P3 broken code', target, 'production', repo, 'broken data file', broken,
                expect('failed', max_probe_failures=0, version=nxt, reason='ParseError'))
    runner.case('P4 Production-only failure', target, 'production', repo, 'upgrade fails in Production only',
                prod_only_failure, expect('rolled_back', backup=True, version=nxt, reason='Production-only upgrade failure'))
    runner.case('P5 restore good code', target, 'production', repo, 'back to the good release', restore_good,
                expect('succeeded', live=True, max_probe_failures=0, version=nxt))
    runner.case('S1 sync Staging from Production', target, 'staging', repo, 'merge PRD into STG-1',
                sync_from_production, expect('succeeded', version=nxt, warning=False))
    runner.case('S2 Staging ahead', target, 'staging', repo, 'Staging version ' + bump(v['next']), staging_ahead,
                expect('succeeded', live=False, version=ahead, warning=False))
    runner.case('S3 Staging behind its database', target, 'staging', repo, 'Staging back to ' + v['next'],
                staging_behind, expect('succeeded', live=True, version=ahead, warning=True))
    runner.case('S4 Staging fixed', target, 'staging', repo, 'Staging version ' + bump(v['next']) + ' again',
                staging_fixed, expect('succeeded', live=True, max_probe_failures=0, version=ahead, warning=False))
    runner.case('M1 merge Staging into Production', target, 'production', repo, 'merge STG-1 into PRD',
                merge_to_production, expect('succeeded', live=False, backup=True, version=ahead, warning=False))


def saas_suite(runner, workdir):
    target = TARGETS['saas']
    module = target['module']
    repo = Repo(workdir, target['repository'])
    env = target['production']['environment']
    repo.checkout('PRD')
    base = repo.git('rev-parse', 'HEAD')
    start = module_version(env, module)
    print('SaaS tenant database has ' + module + ' ' + start + '; starting code ' + base[:7])
    stamp = time.strftime('%Y-%m-%dT%H:%M:%S')
    same = lambda: start

    def code_only(r):
        r.write('REGRESSION-RUN.txt', 'Last regression run: ' + stamp + '\n')

    def broken(r):
        r.set_version(module, bump(r.version(module)))
        add_data_file(r, module, 'data/hmlab_regression_broken.xml', BROKEN_XML)

    def never_ready(r):
        reset_module(r, module, base)
        r.write(module_dir(r, module) + '/__init__.py', r.read(module_dir(r, module) + '/__init__.py') + NEVER_READY)

    def restore(r):
        reset_module(r, module, base)
        r.write('REGRESSION-RUN.txt', 'Last regression run: ' + stamp + ' (cleaned up)\n')

    runner.case('T1 SaaS code-only push', target, 'production', repo, 'code-only change', code_only,
                expect('succeeded', live=True, backup=False, max_probe_failures=0, version=same))
    runner.case('T2 SaaS broken code', target, 'production', repo, 'broken data file', broken,
                expect('failed', max_probe_failures=0, version=same, reason='ParseError'))
    runner.case('T3 SaaS revision never ready', target, 'production', repo, 'revision that never starts',
                never_ready, expect('rolled_back', live=True, max_probe_failures=0, version=same))
    runner.case('T4 SaaS restore starting code', target, 'production', repo, 'back to the starting code', restore,
                expect('succeeded', live=True, max_probe_failures=0, version=same))


def main():
    parser = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    parser.add_argument('--suite', choices=['all', 'project', 'saas'], default='all')
    parser.add_argument('--output', help='directory for build-regression.json')
    args = parser.parse_args()
    suites = ['project', 'saas'] if args.suite == 'all' else [args.suite]

    environments = set()
    for name in suites:
        for side in ('production', 'staging'):
            if side in TARGETS[name]:
                environments.add(TARGETS[name][side]['environment'])
    if any(CUSTOMER_GUARD.match(e) for e in environments):
        sys.exit('Refusing to run against a customer environment.')
    busy = active_builds(environments)
    if busy:
        sys.exit('A build is already running on ' + ', '.join(sorted({b['environment'] for b in busy})) + '; try later.')

    output = args.output or tempfile.mkdtemp(prefix='build-regression-')
    os.makedirs(output, exist_ok=True)
    runner = Runner(output)
    with tempfile.TemporaryDirectory(prefix='build-regression-git-') as workdir:
        if 'project' in suites:
            project_suite(runner, workdir)
        if 'saas' in suites:
            saas_suite(runner, workdir)
    sys.exit(0 if runner.report() else 1)


if __name__ == '__main__':
    main()
