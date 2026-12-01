#!/usr/bin/env python3
"""Print (or --write) the digest of the portal modules shipped by apps/portal/terminal-chart (modules/*.gz).

The terminal-assets release names its modules ConfigMap <name>-modules-<digest>; the portal mounts the same name
from apps/portal/chart/app/modules.digest. Same formula as templates/modules.yaml: sha256 over the hex sha256 of
each file in name order, first 12 characters.
"""
import hashlib
import pathlib
import sys

ROOT = pathlib.Path(__file__).resolve().parent.parent
MODULES = ROOT / 'apps/portal/terminal-chart/modules'
DIGEST = ROOT / 'apps/portal/chart/app/modules.digest'


def digest(read=lambda path: path.read_bytes()):
    joined = ''.join(hashlib.sha256(read(path)).hexdigest() for path in sorted(MODULES.glob('*.gz')))
    return hashlib.sha256(joined.encode()).hexdigest()[:12]


if __name__ == '__main__':
    value = digest()
    if sys.argv[1:] == ['--write']:
        DIGEST.write_text(value + '\n')
    print(value)
