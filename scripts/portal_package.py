#!/usr/bin/env python3
"""Reproducible maintained portal source package, never an install/deploy command."""
import argparse
import gzip
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import re
import shutil
import tarfile
ROOT=Path(__file__).resolve().parents[1]
BASELINE_ONLY={
 'odoo-releases.test.mjs':'Lab provisionProject is disabled; selected-target release routing is covered by cloud portal/parity tests.',
 'project-delete.test.mjs':'Lab scrub/PV cleanup is forbidden; covered by cloud lifecycle/CSI tests.',
 'staging-capacity.test.mjs':'Local-slot placement is disabled; covered by cloud admission/runtime tests.',
 'staging-build-dedup.test.mjs':'Lab GitHub entry point is disabled cloud simulation replaces the legacy entry point.',
 'volume-recycling.test.mjs':'Local PV recycling is deliberately absent from cloud packages.'}

def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def overlay():
    s=importlib.util.spec_from_file_location('package_overlay',ROOT/'scripts/cloud_overlay.py')
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def react_ui():
    s=importlib.util.spec_from_file_location('package_react_ui',ROOT/'scripts/react_ui.py')
    m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def package(output):
    out=Path(output)
    if out.exists():raise ValueError('Output exists; never overwrite a reviewed package')
    source=ROOT/'vendor/hmlab';provenance=overlay().verify(source)
    for base in [source,ROOT/'runtime',ROOT/'overlays',ROOT/'workers']:
        if any(p.is_symlink() for p in base.rglob('*')):raise ValueError('Symlink package inputs refused')
    out.mkdir(parents=True)
    try:
        report=overlay().render(out/'chart')
        react=react_ui().source_package(out/'react-ui')
        shutil.copytree(source/'tests',out/'tests',ignore=shutil.ignore_patterns('__pycache__'))
        # Frozen baseline remains in the repository, not duplicated into the active chart.
        inputs={str(p.relative_to(ROOT)).replace('\\','/'):sha(p) for folder in ['runtime','overlays','workers'] for p in sorted((ROOT/folder).rglob('*')) if p.is_file() and '__pycache__' not in p.parts}
        for name in ['scripts/cloud_overlay.py','scripts/portal_package.py','scripts/react_ui.py']:
            inputs[name]=sha(ROOT/name)
        compatible=sorted(p.name for p in (out/'tests').glob('*.test.mjs') if p.name not in BASELINE_ONLY)
        manifest={'schemaVersion':1,'packageVersion':'0.4.2-react-preparation','upstream':provenance['revision'],'envoyUpstream':report['envoyUpstream'],'proxyMode':'envoy-only',
          'overlayInputs':inputs,'packagedNodeTests':compatible,'baselineOnlyNodeTests':BASELINE_ONLY,
          'pythonTests':'Frozen reference only in this package; full upstream Python suite runs from verified repository snapshot.',
          'uiAssetsUnchanged':True,'reactUi':{'upstream':react['revision'],'sourceFiles':len(react['files']),'liveDeploymentEnabled':False,'backendParityAcceptance':False},'productionTransportEnabled':False,'providerAcceptance':False,
          'files':{str(p.relative_to(out)).replace('\\','/'):sha(p) for p in sorted(out.rglob('*')) if p.is_file()}}
        # Byte parity, not text matching: layout/indicators/scripts/terminal/addons are preserved.
        for relative in ['app/projects.html','app/index.html']:
            if (source/'chart'/relative).exists() and sha(out/'chart'/relative)!=sha(source/'chart'/relative):raise ValueError('UI byte parity failed')
        for folder in ['terminal','modules']:
            for p in (source/'chart'/folder).rglob('*'):
                if p.is_file() and '__pycache__' not in p.parts and sha(p)!=sha(out/'chart'/p.relative_to(source/'chart')):raise ValueError('Terminal/addon byte parity failed')
        (out/'portal-package.json').write_text(json.dumps(manifest,indent=2,sort_keys=True)+'\n',encoding='utf-8')
        return manifest
    except Exception:
        shutil.rmtree(out);raise

def verify(output):
    out=Path(output);m=json.loads((out/'portal-package.json').read_text())
    actual={str(p.relative_to(out)).replace('\\','/'):sha(p) for p in out.rglob('*') if p.is_file() and p.name!='portal-package.json' and '__pycache__' not in p.parts}
    if actual!=m['files'] or any(p.is_symlink() for p in out.rglob('*')):raise ValueError('Package file set/content mismatch')
    if m['productionTransportEnabled'] is not False or m['providerAcceptance'] is not False:raise ValueError('Unexpected package enablement')
    return m

def archive(package_dir,output):
    m=verify(package_dir);base=Path(package_dir);output=Path(output)
    if output.exists():raise ValueError('Archive exists')
    output.parent.mkdir(parents=True,exist_ok=True)
    # Sorting, normalized modes/ownership and zero timestamps make bytes repeatable.
    with output.open('xb') as raw,gzip.GzipFile(filename='',mode='wb',fileobj=raw,mtime=0) as zipped,tarfile.open(fileobj=zipped,mode='w|',format=tarfile.USTAR_FORMAT) as tar:
        for name in sorted([*m['files'],'portal-package.json']):
            data=(base/name).read_bytes();entry=tarfile.TarInfo(name);entry.size=len(data);entry.mode=0o644;entry.mtime=0;entry.uid=entry.gid=0;entry.uname=entry.gname=''
            tar.addfile(entry,io.BytesIO(data))
    return {'sha256':sha(output),'bytes':output.stat().st_size,'productionTransportEnabled':False}

if __name__=='__main__':
    q=argparse.ArgumentParser(description=__doc__);q.add_argument('--output',required=True);q.add_argument('--archive');a=q.parse_args()
    m=package(a.output)
    print(json.dumps({'packagedFiles':len(m['files']),'providerAcceptance':False,'archive':archive(a.output,a.archive) if a.archive else None}))
