#!/usr/bin/env python3
"""Build/verify an offline source candidate from a clean commit. No deploy command."""
import argparse,hashlib,importlib.util,json,re,subprocess
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
VERSION='0.4.2-react-preparation.1'
GATES={'resourceCreationEnabled':False,'productionTransportEnabled':False,'providerAcceptance':False,'independentOdooImagesVerified':False,'existingOdooDataIncluded':False}
def sha(path):return hashlib.sha256(Path(path).read_bytes()).hexdigest()
def load(name):
 s=importlib.util.spec_from_file_location('candidate_'+name,ROOT/'scripts'/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m

def source_revision():
 if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise ValueError('Commit and review source before packaging; working tree is dirty')
 revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
 if not re.fullmatch('[a-f0-9]{40}',revision):raise ValueError('Invalid source revision')
 return revision

def create(output):
 revision=source_revision();subprocess.run([__import__('sys').executable,str(ROOT/'scripts/guard.py')],cwd=ROOT,check=True)
 out=Path(output)
 if out.exists():raise ValueError('Candidate output exists; use a new directory')
 out.mkdir(parents=True)
 package=load('portal_package');manifest=package.package(out/'portal');package.archive(out/'portal',out/'portal-source.tgz')
 load('solution').package_source(out/'solution-source.tar')
 files={name:sha(out/name) for name in ['portal-source.tgz','solution-source.tar','portal/portal-package.json']}
 result={'schemaVersion':1,'candidateVersion':VERSION,'sourceRevision':revision,'upstreamRevision':manifest['upstream'],'files':files,'locks':{str(p.relative_to(ROOT)):sha(p) for p in [ROOT/'dependencies/artifacts.lock.json',ROOT/'dependencies/tools.lock.json',ROOT/'images/odoo-images.lock.json',ROOT/'workers/image.lock.json']},**GATES}
 (out/'candidate.json').write_text(json.dumps(result,indent=2,sort_keys=True)+'\n',encoding='utf-8')
 return verify(out)

def verify(output):
 out=Path(output);m=json.loads((out/'candidate.json').read_text())
 if set(m)!={'schemaVersion','candidateVersion','sourceRevision','upstreamRevision','files','locks',*GATES} or m['schemaVersion']!=1 or m['candidateVersion']!=VERSION or not re.fullmatch('[a-f0-9]{40}',m['sourceRevision']):raise ValueError('Unknown candidate format or revision')
 if any(m[k] is not False for k in GATES):raise ValueError('Candidate cannot enable live actions or claim image/provider acceptance')
 if set(m['files'])!={'portal-source.tgz','solution-source.tar','portal/portal-package.json'}:raise ValueError('Candidate file set differs')
 for name,digest in m['files'].items():
  path=out/name
  if path.is_symlink() or not path.is_file() or not re.fullmatch('[a-f0-9]{64}',digest) or sha(path)!=digest:raise ValueError('Candidate bytes differ: '+name)
 load('portal_package').verify(out/'portal')
 return m
if __name__=='__main__':
 q=argparse.ArgumentParser(description=__doc__);q.add_argument('command',choices=['create','verify']);q.add_argument('--output',required=True);a=q.parse_args()
 try:print(json.dumps(create(a.output) if a.command=='create' else verify(a.output),indent=2))
 except (ValueError,KeyError,OSError,subprocess.CalledProcessError):q.exit(2,'Offline candidate refused; check clean source, format and artifact checksums.\n')
