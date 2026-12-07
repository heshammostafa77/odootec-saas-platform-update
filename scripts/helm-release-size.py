#!/usr/bin/env python3
"""Estimate the Helm release record for a chart and fail near the 1 MiB Secret limit.

Helm stores each revision as base64(gzip(JSON)) in a Secret, and Kubernetes rejects
Secret data over 1048576 bytes. The record holds the rendered manifest and every
packaged chart file, so large or already-compressed assets count twice.

  scripts/helm-release-size.py <chart-dir> [helm template args...]
"""
import base64
import gzip
import io
import json
import subprocess
import sys
import tarfile
import tempfile

LIMIT = 1048576
# 94% since 2026-12-01 (owner's choice, live Development instances). github.mjs.gz moved to the terminal-assets
# modules ConfigMap the same day (portal ~76%), builds.mjs.gz on 2026-12-04 (shared demo database), project-imports.mjs.gz
# on 2026-12-07 (memory profile, PR 768); move the next largest module there before raising this again.
BUDGET = int(LIMIT * 0.94)


def record_size(manifest, files):
    chart = {'files': [{'name': n, 'data': base64.b64encode(d).decode()} for n, d in files]}
    record = json.dumps({'manifest': manifest, 'chart': chart}).encode()
    return len(base64.b64encode(gzip.compress(record)))


def main():
    chart, extra = sys.argv[1], sys.argv[2:]
    manifest = subprocess.check_output(['helm', 'template', 'release', chart, *extra], text=True)
    with tempfile.TemporaryDirectory() as out:
        subprocess.check_output(['helm', 'package', chart, '-d', out], text=True)
        package = subprocess.check_output(['sh', '-c', 'ls ' + out + '/*.tgz'], text=True).strip()
        with tarfile.open(package) as archive:
            files = [(m.name, archive.extractfile(m).read()) for m in archive.getmembers() if m.isfile()]
    size = record_size(manifest, files)
    print(f'{chart}: estimated Helm release record {size} bytes ({100 * size // LIMIT}% of {LIMIT})')
    if size > BUDGET:
        print(f'Over the {BUDGET}-byte budget: move large assets to their own release (see apps/portal/terminal-chart).')
        sys.exit(1)


if __name__ == '__main__':
    main()
