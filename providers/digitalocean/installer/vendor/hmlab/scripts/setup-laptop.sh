#!/bin/sh
# Local Git setup only. Never creates keys, copies secrets or contacts Kubernetes.
set -eu
cd "$(dirname "$0")/.."
git config --local core.hooksPath .githooks
git config --local pull.ff only
git config --local fetch.prune true
printf '%s\n' 'Repository hooks and fast-forward-only pulls enabled.'
printf '%s\n' 'Check git user.name/user.email, GitHub SSH access and docs/TWO-LAPTOP-WORKFLOW.md.'
for command in git node ssh tar; do
  command -v "$command" >/dev/null || { printf 'Missing tool: %s\n' "$command"; exit 1; }
done

sh scripts/python.sh --version
