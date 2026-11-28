#!/usr/bin/env python3
"""Print the relative-import graph of one source folder (used for docs/diagrams module diagrams).

Usage: python3 docs/diagrams/tools/import-graph.py apps/portal/chart/app
Each line is "<file> -> <imported modules>". Only static `import ... from './x'` and `import('./x')`
are found; tests, node_modules, dist and runtime folders are skipped. Read-only.
"""
import re,sys,os
root=sys.argv[1]
pat=re.compile(r"""(?:import\s[^'"]*?from\s*|import\s*\(\s*|import\s+)['"](\.[^'"]+)['"]""")
for dp,dn,fn in os.walk(root):
  dn[:]=[d for d in dn if d not in('node_modules','tests','dist','runtime')]
  for f in sorted(fn):
    if not re.search(r'\.(mjs|js|jsx|ts|tsx)$',f) : continue
    p=os.path.join(dp,f); s=open(p,errors='ignore').read()
    deps=sorted(set(os.path.normpath(os.path.join(os.path.relpath(dp,root),m)) for m in pat.findall(s)))
    print(os.path.relpath(p,root),'->',' '.join(deps))
