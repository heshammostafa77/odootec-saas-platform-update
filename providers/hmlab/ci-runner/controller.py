#!/usr/bin/env python3
"""Keep single-use GitHub Actions runners on an HMLAB runner VM.

Runs on the Proxmox host (hmlab) as the unprivileged hmlab-ci user. The GitHub token stays here:
each runner gets a just-in-time (JIT) config that registers exactly one ephemeral runner, sent
over SSH to the VM's forced command. Nothing long-lived reaches the VM.

Every POLL_SECONDS:
  1. ask the VM which runner units are active (hmlab-ci-launch status);
  2. delete our offline runners on GitHub that no longer run on the VM (crashed or reset VM);
  3. MODE=pool (CI): retire the oldest idle runner once it is RECYCLE_SECONDS old (default 5 h),
     then start new runners until MAX_RUNNERS are active. The VM stops every runner unit after
     6 h (RuntimeMaxSec); without this, a pool that sat idle since one burst expires all at
     once, and jobs assigned in that minute fail with "lost communication with the server".
     A unit still running ORPHAN_SECONDS after its start (default 10 min) whose runner GitHub
     no longer lists is stopped: it can never get a job but would hold a pool slot until 6 h.
     MODE=on-demand (publishing): start a runner only for a queued job of WORKFLOW on BRANCH
     (push or manual runs) that asks for the label LABEL_PREFIX<run id>, and stop runners whose
     run has finished. No runner waits idle, so pull-request code cannot reach this VM.
"""
import argparse
import datetime
import json
import os
import pathlib
import secrets
import subprocess
import sys
import time
import urllib.error
import urllib.request

PREFIX = 'hmlab-ci-'
API = 'https://api.github.com'


def log(message):
    print(message, flush=True)


class GitHub:
    def __init__(self, repository, token_file, api=API, prefix=None):
        if repository.count('/') != 1:
            raise ValueError('GITHUB_REPOSITORY must be owner/name')
        self.repository = repository
        self.prefix = prefix or PREFIX
        self.token_file = pathlib.Path(token_file)
        self.api = api

    def request(self, method, path, body=None):
        # Re-read every call so a rotated token takes effect without a restart.
        token = self.token_file.read_text().strip()
        data = None if body is None else json.dumps(body).encode()
        req = urllib.request.Request(f'{self.api}/repos/{self.repository}{path}', data=data, method=method)
        req.add_header('Accept', 'application/vnd.github+json')
        # Unredirected: urllib does not copy it to a redirect target, so the token goes only to the API host
        # (security audit run 9).
        req.add_unredirected_header('Authorization', f'Bearer {token}')
        req.add_header('X-GitHub-Api-Version', '2022-11-28')
        req.add_header('User-Agent', 'hmlab-ci-controller')
        if data is not None:
            req.add_header('Content-Type', 'application/json')
        with urllib.request.urlopen(req, timeout=30) as response:
            raw = response.read()
        return json.loads(raw) if raw else None

    def runners(self):
        found, page = [], 1
        while True:
            result = self.request('GET', f'/actions/runners?per_page=100&page={page}')
            batch = result.get('runners', [])
            found += [r for r in batch if r.get('name', '').startswith(self.prefix)]
            if len(batch) < 100:
                return found
            page += 1

    def delete_runner(self, runner_id):
        self.request('DELETE', f'/actions/runners/{int(runner_id)}')

    def queued_jobs(self, workflow, branch, label_prefix):
        """{run_id: queued job count} for unfinished push/manual runs of workflow on branch whose
        queued jobs ask for label_prefix<run_id>; also returns the set of unfinished run ids."""
        queued, unfinished = {}, set()
        for status in ('queued', 'in_progress'):
            result = self.request('GET', f'/actions/workflows/{workflow}/runs?branch={branch}&status={status}&per_page=50')
            for run in result.get('workflow_runs', []):
                if run.get('head_branch') != branch or run.get('event') not in ('push', 'workflow_dispatch'):
                    continue
                run_id = int(run['id'])
                unfinished.add(run_id)
                jobs = self.request('GET', f'/actions/runs/{run_id}/jobs?filter=latest&per_page=100').get('jobs', [])
                count = sum(1 for job in jobs if job.get('status') == 'queued'
                            and f'{label_prefix}{run_id}' in job.get('labels', []))
                if count:
                    queued[run_id] = count
        return queued, unfinished

    def jit_config(self, name, labels):
        result = self.request('POST', '/actions/runners/generate-jitconfig', {
            'name': name, 'runner_group_id': 1, 'labels': labels, 'work_folder': '_work'})
        return result['encoded_jit_config']


class VM:
    def __init__(self, address, key_file, known_hosts, prefix=None):
        self.prefix = prefix or PREFIX
        self.base = ['ssh', '-i', key_file, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                     '-o', 'StrictHostKeyChecking=yes', '-o', f'UserKnownHostsFile={known_hosts}',
                     '-o', 'ConnectTimeout=10', f'root@{address}']

    def status(self):
        out = subprocess.run(self.base + ['status'], check=True, capture_output=True, text=True, timeout=30)
        return {line.strip() for line in out.stdout.splitlines() if line.strip().startswith(self.prefix)}

    def start(self, name, jit):
        subprocess.run(self.base + ['start', name], input=jit, check=True, capture_output=True, text=True, timeout=30)

    def stop(self, name):
        subprocess.run(self.base + ['stop', name], check=True, capture_output=True, text=True, timeout=90)


def new_name(prefix=None):
    return f'{prefix or PREFIX}{time.strftime("%m%d%H%M%S")}-{secrets.token_hex(3)}'


def started_at(name, prefix, now):
    """hmlab-ci-<MMDDHHMMSS>-<random> (local time) -> datetime, or None. The year is not in the
    name: a time more than a day ahead of now belongs to last year."""
    head = name[len(prefix):].split('-', 1)[0]
    if len(head) != 10 or not head.isdigit():
        return None
    try:
        when = datetime.datetime.strptime(f'{now.year}{head}', '%Y%m%d%H%M%S')
    except ValueError:  # 29 February outside a leap year
        when = None
    if when is None or when > now + datetime.timedelta(days=1):
        try:
            when = datetime.datetime.strptime(f'{now.year - 1}{head}', '%Y%m%d%H%M%S')
        except ValueError:
            return None
    return when


def run_of(name, prefix):
    """hmlab-pub-<run id>-<random> -> run id (int), or None."""
    head = name[len(prefix):].split('-', 1)[0]
    return int(head) if head.isdigit() else None


def reconcile_on_demand(github, vm, max_runners, workflow, branch, label_prefix, prefix):
    """One on-demand pass. Returns (active, started, deleted, stopped)."""
    active = vm.status()
    registered = github.runners()
    deleted = 0
    for runner in registered:
        if runner.get('status') == 'offline' and runner['name'] not in active:
            github.delete_runner(runner['id'])
            deleted += 1
    busy = {r['name'] for r in registered if r.get('busy')}
    queued, unfinished = github.queued_jobs(workflow, branch, label_prefix)
    stopped = 0
    for name in sorted(active):
        if run_of(name, prefix) not in unfinished and name not in busy:
            vm.stop(name)
            stopped += 1
    running = len(active) - stopped
    started = 0
    for run_id, count in sorted(queued.items()):
        mine = [n for n in active if run_of(n, prefix) == run_id]
        waiting = len([n for n in mine if n not in busy])  # starting or idle: will take a job
        for _ in range(max(0, count - waiting)):
            if running >= max_runners:
                break
            name = f'{prefix}{run_id}-{secrets.token_hex(3)}'
            vm.start(name, github.jit_config(name, [f'{label_prefix}{run_id}']))
            running += 1
            started += 1
    return len(active), started, deleted, stopped


def recycle_one(github, vm, active, registered, recycle_seconds, prefix, now):
    """Retire the oldest runner that is online, idle and at least recycle_seconds old. It is
    removed on GitHub first, so no job can be assigned to it while its unit stops; GitHub refuses
    (422) when a job reached it in the meantime, and then it is left alone. Returns its name."""
    candidates = []
    for runner in registered:
        name = runner['name']
        if name not in active or runner.get('status') != 'online' or runner.get('busy'):
            continue
        when = started_at(name, prefix, now)
        if when is not None and (now - when).total_seconds() >= recycle_seconds:
            candidates.append((when, name, runner['id']))
    for _, name, runner_id in sorted(candidates):
        try:
            github.delete_runner(runner_id)
        except urllib.error.HTTPError as error:
            if error.code == 422:  # a job reached it after the list was read
                continue
            raise
        vm.stop(name)
        return name
    return None


def stop_unlisted(vm, active, registered, orphan_seconds, prefix, now):
    """Stop units at least orphan_seconds old whose runner GitHub no longer lists (removed by a
    retirement whose stop failed, or by hand). A JIT runner is listed from the moment its config
    is made, so a young unit is never mistaken for one. Returns the names stopped."""
    listed = {runner['name'] for runner in registered}
    stopped = set()
    for name in sorted(active - listed):
        when = started_at(name, prefix, now)
        if when is not None and (now - when).total_seconds() >= orphan_seconds:
            vm.stop(name)
            log(f'stopped runner unit {name}: not registered on GitHub')
            stopped.add(name)
    return stopped


def reconcile(github, vm, max_runners, labels, name_factory=new_name, recycle_seconds=0,
              prefix=PREFIX, now=None, orphan_seconds=0):
    """One pass. Returns (active, started, deleted). recycle_seconds=0 recycles nothing and
    orphan_seconds=0 stops no unlisted units."""
    active = vm.status()
    registered = github.runners()
    deleted = 0
    for runner in registered:
        if runner.get('status') == 'offline' and runner['name'] not in active:
            github.delete_runner(runner['id'])
            deleted += 1
    now = now or datetime.datetime.now()
    if orphan_seconds > 0:
        active = active - stop_unlisted(vm, active, registered, orphan_seconds, prefix, now)
    if recycle_seconds > 0:
        retired = recycle_one(github, vm, active, registered, recycle_seconds, prefix, now)
        if retired:
            log(f'recycled idle runner {retired}')
            active = active - {retired}
    started = 0
    for _ in range(max(0, max_runners - len(active))):
        name = name_factory()
        vm.start(name, github.jit_config(name, labels))
        started += 1
    return len(active), started, deleted


def deregister_all(github):
    removed = 0
    for runner in github.runners():
        github.delete_runner(runner['id'])
        removed += 1
    return removed


def main(argv=None):
    parser = argparse.ArgumentParser(description='HMLAB CI runner pool controller')
    parser.add_argument('--once', action='store_true', help='run one reconcile pass and exit')
    parser.add_argument('--deregister-all', action='store_true',
                        help='delete every runner with this controller\'s RUNNER_PREFIX from GitHub (rollback); starts nothing')
    args = parser.parse_args(argv)
    env = os.environ
    prefix = env.get('RUNNER_PREFIX', PREFIX)
    github = GitHub(env['GITHUB_REPOSITORY'], env.get('TOKEN_FILE', '/etc/hmlab-ci/github-token'), prefix=prefix)
    if args.deregister_all:
        log(f'deregistered {deregister_all(github)} runner(s)')
        return 0
    vm = VM(env['VM_ADDRESS'], env.get('SSH_KEY', '/etc/hmlab-ci/id_ed25519'),
            env.get('KNOWN_HOSTS', '/etc/hmlab-ci/known_hosts'), prefix=prefix)
    mode = env.get('MODE', 'pool')
    if mode not in ('pool', 'on-demand'):
        raise SystemExit('MODE must be pool or on-demand')
    max_runners = int(env.get('MAX_RUNNERS', '14'))
    labels = ['self-hosted', 'linux', 'x64'] + [l for l in env.get('RUNNER_LABELS', 'hmlab-ci').split(',') if l]
    poll = int(env.get('POLL_SECONDS', '20'))
    recycle = int(env.get('RECYCLE_SECONDS', '18000'))  # well under the VM's 6 h RuntimeMaxSec
    orphan = int(env.get('ORPHAN_SECONDS', '600'))
    delay = poll
    last = None
    while True:
        try:
            if mode == 'pool':
                state = reconcile(github, vm, max_runners, labels, lambda: new_name(prefix),
                                  recycle_seconds=recycle, prefix=prefix, orphan_seconds=orphan)
                message = 'active=%d started=%d deleted=%d' % state
            else:
                state = reconcile_on_demand(github, vm, max_runners, env.get('WORKFLOW', 'publish-images.yml'),
                                            env.get('BRANCH', 'main'), env.get('LABEL_PREFIX', 'hmlab-publish-'), prefix)
                message = 'active=%d started=%d deleted=%d stopped=%d' % state
            if state != last:
                log(message)
                last = state
            delay = poll
        except urllib.error.HTTPError as error:
            # Status and path only: never the token or a JIT config.
            log(f'GitHub API error {error.code} {error.reason}')
            delay = min(delay * 2, 600)
        except subprocess.CalledProcessError as error:
            log(f'VM command failed ({error.returncode}): {(error.stderr or "").strip()[:200]}')
            delay = min(delay * 2, 600)
        except (OSError, subprocess.TimeoutExpired, ValueError, KeyError) as error:
            log(f'controller error: {type(error).__name__}: {error}')
            delay = min(delay * 2, 600)
        if args.once:
            return 0
        time.sleep(delay)


if __name__ == '__main__':
    sys.exit(main())
