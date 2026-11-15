#!/usr/bin/env python3
"""Read the committed work queue and show the next checkpoint. No cluster calls."""
import argparse
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]


def validate(queue):
    if queue.get('schemaVersion') != 1 or queue.get('constraints') != {
        'digitalOceanCreationAuthorized': False,
        'existingOdooDataMigration': False,
        'livePortalChangesAuthorized': False,
    }:
        raise ValueError('Unexpected scope or authorization in work queue')
    tasks = queue.get('tasks', [])
    ids = [t['id'] for t in tasks]
    if not tasks or len(set(ids)) != len(ids):
        raise ValueError('Empty queue or duplicate work-package IDs')
    seen = set()
    complete = set()
    for task in tasks:
        if not re.fullmatch(r'[1234][A-Z]', task['id']) or task['status'] not in ['pending', 'complete']:
            raise ValueError('Invalid work-package ID/status')
        if not task.get('title') or not task.get('acceptance') or not task.get('handover'):
            raise ValueError('Every package requires title, acceptance and handover instructions')
        if not set(task['dependsOn']).issubset(seen):
            raise ValueError('Dependencies must appear earlier; cycles/unknown dependencies are invalid')
        if task['status'] == 'complete':
            if not set(task['dependsOn']).issubset(complete) or not task.get('evidence'):
                raise ValueError('Completed package lacks completed dependencies or evidence')
            complete.add(task['id'])
        seen.add(task['id'])
    return tasks


def report(queue):
    tasks = validate(queue)
    completed = {t['id'] for t in tasks if t['status'] == 'complete'}
    eligible = [t for t in tasks if t['status'] == 'pending' and set(t['dependsOn']).issubset(completed)]
    return {
        'scope': 'offline-development-only', 'cloudCreationAuthorized': False,
        'completed': len(completed), 'total': len(tasks),
        'next': eligible[0] if eligible else None,
        'parallelCandidates': [t['id'] for t in eligible[1:]],
        'instruction': 'Inspect Git status, pull main fast-forward while clean, read AGENTS.md and docs/CHECKPOINT.md; continue the next package. Do not mark runtime wiring or live acceptance complete from planner tests.',
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json', action='store_true')
    args = parser.parse_args()
    try:
        result = report(json.loads((ROOT/'docs/WORK-PACKAGES.json').read_text(encoding='utf-8-sig')))
        result['localRevision'] = subprocess.check_output(['git', 'rev-parse', '--short', 'HEAD'], cwd=ROOT, text=True).strip()
        result['worktreeClean'] = not subprocess.check_output(['git', 'status', '--porcelain'], cwd=ROOT, text=True).strip()
        if args.json:
            print(json.dumps(result, indent=2))
        else:
            print(f"Offline checkpoints: {result['completed']}/{result['total']} complete; local revision {result['localRevision']}")
            print('Work tree clean: '+str(result['worktreeClean'])+'; this command does not fetch or certify remote synchronization.')
            task = result['next']
            print('Next: '+task['id']+' - '+task['title'] if task else 'No pending development package; cloud acceptance is still a separate gate.')
            if task:
                print('Acceptance: '+task['acceptance'])
                print('Handover: '+task['handover'])
            print('No DigitalOcean resource creation or existing-data migration is authorized.')
        return 0
    except (ValueError, KeyError, OSError, subprocess.CalledProcessError) as exc:
        print('Invalid handover state: '+str(exc))
        return 2


if __name__ == '__main__':
    raise SystemExit(main())
