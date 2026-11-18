#!/usr/bin/env python3
"""Keep a pool of single-use GitHub Actions runners alive on the HMLAB CI VM.

Runs on the Proxmox host (hmlab) as the unprivileged hmlab-ci user. The GitHub token stays here:
each runner gets a just-in-time (JIT) config that registers exactly one ephemeral runner, sent
over SSH to the VM's forced command. Nothing long-lived reaches the VM.

Every POLL_SECONDS:
  1. ask the VM which runner units are active (hmlab-ci-launch status);
  2. delete our offline runners on GitHub that no longer run on the VM (crashed or reset VM);
  3. start new runners until MAX_RUNNERS are active.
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
    def __init__(self, repository, token_file, api=API):
        if repository.count('/') != 1:
            raise ValueError('GITHUB_REPOSITORY must be owner/name')
        self.repository = repository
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
            found += [r for r in batch if r.get('name', '').startswith(PREFIX)]
            if len(batch) < 100:
                return found
            page += 1

    def delete_runner(self, runner_id):
        self.request('DELETE', f'/actions/runners/{int(runner_id)}')

    def jit_config(self, name, labels):
        result = self.request('POST', '/actions/runners/generate-jitconfig', {
            'name': name, 'runner_group_id': 1, 'labels': labels, 'work_folder': '_work'})
        return result['encoded_jit_config']


class VM:
    def __init__(self, address, key_file, known_hosts):
        self.base = ['ssh', '-i', key_file, '-o', 'BatchMode=yes', '-o', 'IdentitiesOnly=yes',
                     '-o', 'StrictHostKeyChecking=yes', '-o', f'UserKnownHostsFile={known_hosts}',
                     '-o', 'ConnectTimeout=10', f'root@{address}']

    def status(self):
        out = subprocess.run(self.base + ['status'], check=True, capture_output=True, text=True, timeout=30)
        return {line.strip() for line in out.stdout.splitlines() if line.strip().startswith(PREFIX)}

    def start(self, name, jit):
        subprocess.run(self.base + ['start', name], input=jit, check=True, capture_output=True, text=True, timeout=30)


def new_name():
    return f'{PREFIX}{time.strftime("%m%d%H%M%S")}-{secrets.token_hex(3)}'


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
                        help=f'delete every {PREFIX}* runner from GitHub (rollback); starts nothing')
    args = parser.parse_args(argv)
    env = os.environ
    github = GitHub(env['GITHUB_REPOSITORY'], env.get('TOKEN_FILE', '/etc/hmlab-ci/github-token'))
    if args.deregister_all:
        log(f'deregistered {deregister_all(github)} runner(s)')
        return 0
    vm = VM(env['VM_ADDRESS'], env.get('SSH_KEY', '/etc/hmlab-ci/id_ed25519'),
            env.get('KNOWN_HOSTS', '/etc/hmlab-ci/known_hosts'))
    max_runners = int(env.get('MAX_RUNNERS', '8'))
    labels = ['self-hosted', 'linux', 'x64'] + [l for l in env.get('RUNNER_LABELS', 'hmlab-ci').split(',') if l]
    poll = int(env.get('POLL_SECONDS', '20'))
    delay = poll
    last = None
    while True:
        try:
            state = reconcile(github, vm, max_runners, labels)
            if state != last:
                log('active=%d started=%d deleted=%d' % state)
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
