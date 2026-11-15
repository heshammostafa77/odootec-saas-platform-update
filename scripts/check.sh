#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/python.sh scripts/check-repository.py
node --test apps/portal/tests/*.test.mjs
sh scripts/python.sh -m unittest discover -s apps/portal/tests -p 'test_*.py'
if command -v helm >/dev/null 2>&1; then
  helm lint ./apps/portal/chart -f environments/hmlab/values-hmlab.yaml -f environments/hmlab/values-hmlab-github.yaml -f environments/hmlab/values-hmlab-capacity.yaml
else
  echo 'Helm not installed locally; run Helm lint on the control-plane host before deploying.'
fi
