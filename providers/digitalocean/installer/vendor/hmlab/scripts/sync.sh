#!/bin/sh
# No auto-stage, auto-commit, force push, stash, reset or production deployment.
set -eu
cd "$(dirname "$0")/.."
case "${1:-}" in
  start)
    test -z "$(git status --porcelain)" || { echo 'Commit or resolve local changes first.' >&2; exit 1; }
    git fetch --prune origin
    git pull --ff-only
    git status --short --branch
    ;;
  finish)
    test -z "$(git status --porcelain)" || { echo 'Review and commit local changes before pushing.' >&2; exit 1; }
    sh scripts/python.sh scripts/check-repository.py
    git push --set-upstream origin HEAD
    git status --short --branch
    ;;
  *) echo 'Usage: scripts/sync.sh start|finish' >&2; exit 2;;
esac
