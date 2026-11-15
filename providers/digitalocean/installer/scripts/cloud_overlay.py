#!/usr/bin/env python3
"""Build a provenance-checked cloud chart preview locally; never deploys it."""
import argparse
import hashlib
import json
import importlib.util
from pathlib import Path
import shutil

ROOT=Path(__file__).resolve().parents[1]
RUNTIME=['cloud-envoy.mjs','cloud-capacity.mjs','cloud-storage.mjs','cloud-snapshot.mjs','cloud-workloads.mjs','cloud-provisioner.mjs','cloud-build-snapshots.mjs','cloud-lifecycle.mjs','cloud-deletion.mjs','cloud-primary.mjs','cloud-portal.mjs','cloud-live-io.mjs','cloud-live-server.mjs']


def verify(source):
    provenance=json.loads((source/'UPSTREAM.json').read_text())
    if provenance['revision']!='4422bebb59184436c6dfc8765cfc2b8cbf1d366d':
        raise ValueError('Unknown upstream revision; review/rebase the overlay explicitly')
    actual={str(p.relative_to(source)).replace('\\','/') for p in source.rglob('*') if p.is_file() and '__pycache__' not in p.parts}
    if actual != set(provenance['files']) | {'UPSTREAM.json'} or any(p.is_symlink() for p in source.rglob('*')):
        raise ValueError('Frozen upstream file set or symlinks differ')
    for name,digest in provenance['files'].items():
        if hashlib.sha256((source/name).read_bytes()).hexdigest()!=digest:
            raise ValueError('Frozen upstream provenance mismatch: '+name)
    return provenance


def replace_once(text,old,new):
    if text.count(old)!=1:
        raise ValueError('Overlay anchor changed or repeated; explicit source review required')
    return text.replace(old,new,1)


def render(output,source=None):
    source=Path(source or ROOT/'vendor/hmlab')
    provenance=verify(source)
    spec=importlib.util.spec_from_file_location('envoy_provenance',ROOT/'overlays/envoy_patches.py')
    envoy_source=importlib.util.module_from_spec(spec);spec.loader.exec_module(envoy_source)
    envoy_provenance=envoy_source.verify()
    out=Path(output)
    if out.exists():
        raise ValueError('Output exists; never overwrite an earlier reviewed package')
    shutil.copytree(source/'chart',out,ignore=shutil.ignore_patterns('__pycache__'))
    app=out/'app'
    shutil.copyfile(app/'project-workload.mjs',app/'project-workload.lab.mjs')
    shutil.copyfile(ROOT/'overlays/project-workload.mjs',app/'project-workload.mjs')
    for name in RUNTIME:
        text=(ROOT/'runtime'/name).read_text()
        text=text.replace("'../overlays/envoy/project-envoy.mjs'","'./project-envoy.mjs'").replace("'../vendor/hmlab/chart/app/staging-capacity.mjs'","'./staging-capacity.mjs'").replace("'../vendor/hmlab/chart/app/backup-s3.mjs'","'./backup-s3.mjs'")
        (app/name).write_text(text,encoding='utf-8',newline='\n')
    p=app/'builds.mjs'
    text=p.read_text()
    text="import {boundBuildSpec} from './cloud-workloads.mjs';\n"+text
    text=replace_once(text,"  async function job(state, type) {","  function previewJob(state, type) {")
    old="""    await create(jobs, 'Job', name, state, { spec: { backoffLimit: 0, activeDeadlineSeconds: settings.buildTimeoutSeconds || 900,
      template: { metadata: { labels: labels(state) }, spec } } }, 'batch/v1');
    return name;
  }"""
    new="""    spec = boundBuildSpec(spec, settings);
    return {apiVersion:'batch/v1', kind:'Job', metadata:{name,labels:labels(state)}, spec:{
      backoffLimit:0,activeDeadlineSeconds:settings.buildTimeoutSeconds||900,
      template:{metadata:{labels:labels(state)},spec}}};
  }
  async function job(state,type) {
    const rendered=previewJob(state,type);
    await create(jobs,'Job',rendered.metadata.name,state,{spec:rendered.spec},'batch/v1');
    return rendered.metadata.name;
  }"""
    text=replace_once(text,old,new)
    text=replace_once(text,'return { enqueue, list, logs, retry, refresh, hasActive, step, sourceSpec, candidate, developmentBranches };',
        'return { enqueue, list, logs, retry, refresh, hasActive, step, sourceSpec, candidate, developmentBranches, previewJob };')
    spec=importlib.util.spec_from_file_location('snapshot_patches',ROOT/'overlays/build_snapshot_patches.py')
    patches=importlib.util.module_from_spec(spec);spec.loader.exec_module(patches)
    text=patches.patch_builds(text,replace_once)
    spec=importlib.util.spec_from_file_location('lifecycle_patches',ROOT/'overlays/lifecycle_patches.py')
    lifecycle=importlib.util.module_from_spec(spec);spec.loader.exec_module(lifecycle)
    text=lifecycle.patch_builds(text,replace_once)
    p.write_text(text,encoding='utf-8',newline='\n')
    runner=app/'build-runner.py';runner.write_text(lifecycle.patch_runner(runner.read_text(),replace_once),encoding='utf-8',newline='\n')
    shutil.copyfile(ROOT/'workers/build_snapshot.py',app/'build_snapshot.py')
    shutil.copyfile(ROOT/'workers/primary_guard.py',app/'primary_guard.py')
    p=out/'templates/setup.yaml';text=p.read_text()
    extra=''.join('  '+name+': |\n{{ .Files.Get "app/'+name+'" | indent 4 }}\n' for name in [*RUNTIME,'project-workload.lab.mjs','primary_guard.py'])
    text=replace_once(text,'  server.mjs: |',extra+'  server.mjs: |')
    p.write_text(text,encoding='utf-8',newline='\n')
    (out/'templates/build-snapshot-worker.yaml').write_text('''{{- with .Values.github.provisioning }}
apiVersion: v1
kind: ConfigMap
metadata:
  name: project-build-snapshot-worker
  namespace: {{ required "Set the project workload namespace" .namespace }}
data:
  build_snapshot.py: |
{{ $.Files.Get "app/build_snapshot.py" | indent 4 }}
  primary_guard.py: |
{{ $.Files.Get "app/primary_guard.py" | indent 4 }}
{{- end }}
''',encoding='utf-8',newline='\n')
    spec=importlib.util.spec_from_file_location('cloud_rbac',ROOT/'overlays/cloud_rbac.py')
    hardening=importlib.util.module_from_spec(spec);spec.loader.exec_module(hardening)
    hardening.patch(out,replace_once)
    spec=importlib.util.spec_from_file_location('portal_patches',ROOT/'overlays/portal_patches.py')
    portal=importlib.util.module_from_spec(spec);spec.loader.exec_module(portal)
    portal.patch(out,replace_once)
    spec=importlib.util.spec_from_file_location('manual_worker_patches',ROOT/'overlays/manual_worker_patches.py')
    manual=importlib.util.module_from_spec(spec);spec.loader.exec_module(manual)
    manual.patch(out,replace_once)
    shutil.copyfile(ROOT/'workers/manual_archive.py',app/'manual_archive.py')
    spec=importlib.util.spec_from_file_location('envoy_patches',ROOT/'overlays/envoy_patches.py')
    envoy=importlib.util.module_from_spec(spec);spec.loader.exec_module(envoy)
    envoy.patch(out,replace_once)
    report={'schemaVersion':1,'upstream':provenance['revision'],'checkpoint':'1F','proxyMode':'envoy-only','envoyUpstream':envoy_provenance,'cloudLifecycleEnabled':False,
        'productionTransportEnabled':False,'executedCloudActions':False,
        'files':{str(p.relative_to(out)).replace('\\','/'):hashlib.sha256(p.read_bytes()).hexdigest()
                 for p in sorted(out.rglob('*')) if p.is_file()}}
    (out/'cloud-overlay.json').write_text(json.dumps(report,indent=2)+'\n',encoding='utf-8',newline='\n')
    return report


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output',required=True)
    args=parser.parse_args()
    print(json.dumps(render(args.output),indent=2))
