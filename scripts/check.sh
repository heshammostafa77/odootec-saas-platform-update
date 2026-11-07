#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
python3 scripts/check-repository.py
node --test tests/*.test.mjs
python3 -m unittest discover -s tests -p 'test_*.py'
if command -v helm >/dev/null 2>&1; then
  helm lint ./chart -f values-hmlab.yaml -f values-hmlab-github.yaml
else
  echo 'Helm not installed locally; run Helm lint on the control-plane host before deploying.'
fi
