#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
sh scripts/python.sh scripts/check-repository.py
node --test tests/*.test.mjs
sh scripts/python.sh -m unittest discover -s tests -p 'test_*.py'
if command -v helm >/dev/null 2>&1; then
  helm lint ./chart -f values-hmlab.yaml -f values-hmlab-github.yaml -f values-hmlab-capacity.yaml
else
  echo 'Helm not installed locally; run Helm lint on the control-plane host before deploying.'
fi
