#!/usr/bin/env bash
set -euo pipefail

email=${1:-}
mode=${2:-}
if [[ ! $email =~ ^[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+$ ]] ||
   [[ -n $mode && $mode != --reset-password ]] || [[ $# -gt 2 ]]; then
  echo "Usage: bash scripts/set-store-admin-password.sh email@example.com [--reset-password]" >&2
  exit 2
fi

IFS= read -rsp 'New store admin password (12–128 characters): ' password </dev/tty
printf '\n' >&2
IFS= read -rsp 'Confirm password: ' confirm </dev/tty
printf '\n' >&2
if [[ $password != "$confirm" || ${#password} -lt 12 || ${#password} -gt 128 ]]; then
  echo 'Passwords must match and contain 12 to 128 characters.' >&2
  exit 2
fi

printf '%s\n' "$password" | ssh -T k8s-cp01 \
  "kubectl -n odootec-store exec -i deploy/odootec-store-web -- node server/create-admin.mjs '$email' $mode"
