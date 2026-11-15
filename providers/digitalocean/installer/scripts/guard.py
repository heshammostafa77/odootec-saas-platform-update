#!/usr/bin/env python3
"""Check exact staged/tracked Git blobs; never print recognized credential values."""
import gzip
from pathlib import PurePosixPath,Path
import re,subprocess,sys
root=Path(__file__).resolve().parents[1]
def git(*a):return subprocess.check_output(['git','-C',str(root),*a])
names=git('ls-files','-z')
patterns=[rb'-----BEGIN (?:OPENSSH |RSA |EC |DSA )?PRIVATE KEY-----',rb'(?:gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,})',rb'AKIA[0-9A-Z]{16}',rb'https?://[^\s/:]+:[^\s/@]+@',rb'(?m)^\s*(?:client-key-data|client-certificate-data):\s*\S+']
errors=[]
for raw in names.split(b'\0'):
 if not raw:continue
 name=raw.decode();p=PurePosixPath(name)
 if p.parts[0] in ['.local','deployments','state','image-exports','build','recovery','secret-bundles','.ssh','.kube'] or p.suffix.lower() in ['.pem','.key','.p12','.pfx','.zip','.tar','.tgz','.dump','.backup','.sql'] or '.tfstate' in p.name or '.terraform' in p.parts or p.name.endswith(('.tfstate','.tfstate.backup','.tfplan','.tfplan.json','.tfvars','.tfvars.json')) or p.name in ['admin.conf','kubeconfig','.env'] or p.name.startswith(('id_rsa','id_ed25519','.env.','kubeconfig.')):
  errors.append((name,'excluded local/binary/credential file'));continue
 blob=git('show',':./'+name)  # ':./' resolves from this directory, so the guard also works when the installer is a subfolder of a larger repository
 if len(blob)>5*1024*1024:errors.append((name,'oversized source file'))
 if p.suffix=='.gz' and str(p.parent)=='vendor/hmlab/chart/terminal':blob=gzip.decompress(blob)
 elif b'\0' in blob:errors.append((name,'unexpected binary'));continue
 if any(re.search(pattern,blob) for pattern in patterns):errors.append((name,'recognized credential pattern'))
if errors:
 for name,reason in errors:print('BLOCKED '+name+': '+reason,file=sys.stderr)
 sys.exit(1)
print('Repository publication guard passed.')
