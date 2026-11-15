#!/usr/bin/env python3
"""Verify/package/build pinned React UI locally. No cloud/cluster/deploy commands."""
import argparse,hashlib,importlib.util,json,re,shutil,subprocess,sys
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
PIN=ROOT/'overlays/react-ui'
REVISION='6017ed578aee7158a32e61b6050d9910892966b8'
def sha(path):return hashlib.sha256(path.read_bytes()).hexdigest()
def load_config(value):
 spec=importlib.util.spec_from_file_location('react_platform_config',ROOT/'scripts/platform.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);m.validate(value);return value

def verify_source(base=None):
 base=Path(base) if base else PIN
 if base.is_symlink() or any(p.is_symlink() for p in base.rglob('*')):raise ValueError('React source symlinks refused')
 m=json.loads((base/'UPSTREAM.json').read_text());source=base/'source'
 actual={p.relative_to(source).as_posix():sha(p) for p in source.rglob('*') if p.is_file()}
 if m.get('schemaVersion')!=1 or m.get('repository')!='heshammostafa77/hmlab-odoo-platform' or m.get('revision')!=REVISION or not actual or actual!=m.get('files'):raise ValueError('React source provenance/file inventory mismatch')
 if any(m.get(k) is not False for k in ['resourceCreationEnabled','liveDeploymentEnabled','providerAcceptance']):raise ValueError('React source cannot authorize activation')
 if 'environments/hmlab-live.yaml' in actual or any('node_modules' in Path(p).parts or 'runtime' in Path(p).parts or 'dist' in Path(p).parts for p in actual):raise ValueError('Operational values/generated dependencies must not be vendored')
 return m

def source_package(output):
 m=verify_source();out=Path(output)
 if out.exists():raise ValueError('React source output exists; never overwrite')
 shutil.copytree(PIN/'source',out);(out/'upstream-source.json').write_text(json.dumps(m,indent=2,sort_keys=True)+'\n');return m

def values(c,image,envoy_namespace):
 load_config(c)
 if not re.fullmatch(re.escape(c['registry']['destination'])+r'/[a-z0-9/-]+@sha256:[a-f0-9]{64}',image) or image.endswith('0'*64):raise ValueError('Explicit pinned static Node image in the selected private registry required')
 if not re.fullmatch(r'[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?',envoy_namespace):raise ValueError('Explicit Envoy namespace required')
 return {'image':image,'host':'portal.'+c['baseDomain'],'installation':c['installation'],'imagePullSecrets':[{'name':c['registry']['pullSecret']}],
 'gateway':{'name':c['installation']+'-gateway','namespace':c['platformNamespace'],'listener':'https'},'envoyNamespace':envoy_namespace,'live':{'enabled':False,'serve':False},
 'resources':{'requests':{'cpu':'25m','memory':'64Mi'},'limits':{'cpu':'200m','memory':'128Mi'}}}

def adapt_chart(chart):
 p=chart/'templates/preview.yaml';s=p.read_text()
 anchor='      automountServiceAccountToken: false'
 if s.count(anchor)!=1:raise ValueError('React Pod security anchor changed')
 s=s.replace(anchor,anchor+'\n      imagePullSecrets:\n{{ .Values.imagePullSecrets | toYaml | indent 8 }}')
 s=s.replace('app.kubernetes.io/name: ui-preview,','odoo-platform.io/installation: {{ .Values.installation | quote }}, app.kubernetes.io/name: ui-preview,')
 anchor='  name: {{ .Release.Name }}\nspec:'
 if s.count(anchor)!=3:raise ValueError('React service/route/policy ownership anchors changed')
 s=s.replace(anchor,'  name: {{ .Release.Name }}\n  labels: {odoo-platform.io/installation: {{ .Values.installation | quote }}, app.kubernetes.io/instance: {{ .Release.Name }}}\nspec:')
 p.write_text(s)


def prepare(c,image,envoy_namespace,output,install_dependencies=False,offline=False):
 # Output is a local build workspace. Nothing invokes Helm install/upgrade or APIs.
 selected=values(c,image,envoy_namespace);m=verify_source();out=Path(output)
 if out.exists():raise ValueError('React build output exists; choose a new output')
 out.mkdir(parents=True);source_package(out/'react-ui')
 # Original compressed/licensed Shell assets are needed only for local dev preview.
 spec=importlib.util.spec_from_file_location('react_frozen_reference',ROOT/'scripts/cloud_overlay.py');frozen=importlib.util.module_from_spec(spec);spec.loader.exec_module(frozen);frozen.verify(ROOT/'vendor/hmlab')
 shutil.copytree(ROOT/'vendor/hmlab/chart/terminal',out/'chart/terminal')
 (out/'chart/app').mkdir(parents=True)
 for name in ['projects.html','project-monitor.json']:shutil.copyfile(ROOT/'vendor/hmlab/chart/app'/name,out/'chart/app'/name)
 npm=shutil.which('npm.cmd' if sys.platform=='win32' else 'npm')
 if not npm:raise ValueError('Node 24/npm are required for the local React build')
 ui=out/'react-ui'
 if not install_dependencies:raise ValueError('Explicit --install-dependencies required in a fresh local build workspace')
 subprocess.run([npm,'ci','--ignore-scripts',*(['--offline'] if offline else [])],cwd=ui,check=True)
 subprocess.run([npm,'run','package'],cwd=ui,check=True)
 chart=out/'chart-release';shutil.copytree(ui/'chart',chart);adapt_chart(chart)
 # Replace lab example defaults in the generated portable chart, not in frozen source.
 (chart/'values.yaml').write_text(json.dumps(selected,indent=2)+'\n')
 (out/'react-ui.values.json').write_text(json.dumps(selected,indent=2)+'\n')
 report={'schemaVersion':1,'upstreamRevision':m['revision'],'sourceFiles':len(m['files']),'host':selected['host'],'releaseName':c['installation']+'-ui','namespace':c['platformNamespace'],
  'resourceCreationEnabled':False,'liveDeploymentEnabled':False,'providerAcceptance':False,'backendParityAcceptance':False,
  'files':{p.relative_to(chart).as_posix():sha(p) for p in chart.rglob('*') if p.is_file()},
  'next':'Local Helm lint/template only. Review backend/API parity, selected image pulls, TLS/network and pilot gates before separately authorizing activation.'}
 (out/'react-ui-build.json').write_text(json.dumps(report,indent=2,sort_keys=True)+'\n');return report

if __name__=='__main__':
 q=argparse.ArgumentParser(description=__doc__);q.add_argument('command',choices=['verify-source','package-source','prepare']);q.add_argument('--output');q.add_argument('--config');q.add_argument('--image');q.add_argument('--envoy-namespace');q.add_argument('--install-dependencies',action='store_true');q.add_argument('--offline',action='store_true');a=q.parse_args()
 try:
  if a.command=='verify-source':m=verify_source();print(json.dumps({'revision':m['revision'],'sourceFiles':len(m['files']),'resourceCreationEnabled':False,'liveDeploymentEnabled':False}))
  elif a.command=='package-source':m=source_package(a.output);print(json.dumps({'revision':m['revision'],'sourceFiles':len(m['files']),'resourceCreationEnabled':False,'liveDeploymentEnabled':False}))
  else:print(json.dumps(prepare(json.loads(Path(a.config).read_text()),a.image,a.envoy_namespace,a.output,a.install_dependencies,a.offline),indent=2))
 except (ValueError,OSError,TypeError,subprocess.CalledProcessError) as e:q.exit(2,'React UI preparation refused: '+str(e)+'\n')
