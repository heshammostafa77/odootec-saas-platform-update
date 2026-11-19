#!/usr/bin/env python3
"""Keep single-use GitHub Actions runners on an HMLAB runner VM.

Runs on the Proxmox host (hmlab) as the unprivileged hmlab-ci user. The GitHub token stays here:
each runner gets a just-in-time (JIT) config that registers exactly one ephemeral runner, sent
over SSH to the VM's forced command. Nothing long-lived reaches the VM.

Every POLL_SECONDS:
  1. ask the VM which runner units are active (hmlab-ci-launch status);
  2. delete our offline runners on GitHub that no longer run on the VM (crashed or reset VM);
  3. MODE=pool (CI): start new runners until MAX_RUNNERS are active.
     MODE=on-demand (publishing): start a runner only for a queued job of WORKFLOW on BRANCH
     (push or manual runs) that asks for the label LABEL_PREFIX<run id>, and stop runners whose
     run has finished. No runner waits idle, so pull-request code cannot reach this VM.
"""
import argparse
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
        req.add_header('Authorization', f'Bearer {token}')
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


def reconcile(github, vm, max_runners, labels, name_factory=new_name):
    """One pass. Returns (active, started, deleted)."""
    active = vm.status()
    deleted = 0
    for runner in github.runners():
        if runner.get('status') == 'offline' and runner['name'] not in active:
            github.delete_runner(runner['id'])
            deleted += 1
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
    delay = poll
    last = None
    while True:
        try:
            if mode == 'pool':
                state = reconcile(github, vm, max_runners, labels, lambda: new_name(prefix))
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
