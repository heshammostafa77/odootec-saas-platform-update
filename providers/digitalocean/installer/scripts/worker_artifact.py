#!/usr/bin/env python3
"""Verify a locally built OCI snapshot-worker archive; never publishes/pulls it."""
import argparse,hashlib,json,re,tarfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def file_sha(path):
 h=hashlib.sha256()
 with open(path,'rb') as f:
  for data in iter(lambda:f.read(1024*1024),b''):h.update(data)
 return h.hexdigest()
def verify(path):
 with tarfile.open(path) as t:
  members={m.name:m for m in t.getmembers()}
  if len(members)!=len(t.getmembers()) or any(m.issym() or m.islnk() or m.name.startswith('/') or '..' in Path(m.name).parts for m in members.values()):raise ValueError('Unsafe OCI archive')
  def read(name):return t.extractfile(members[name]).read()
  if json.loads(read('oci-layout'))['imageLayoutVersion']!='1.0.0':raise ValueError('Unsupported OCI layout')
  for name,m in members.items():
   if name.startswith('blobs/sha256/'):
    h=hashlib.sha256();f=t.extractfile(m)
    for b in iter(lambda:f.read(1024*1024),b''):h.update(b)
    if name.rsplit('/',1)[1]!=h.hexdigest():raise ValueError('OCI blob checksum mismatch')
  index=json.loads(read('index.json'));descriptors=index['manifests']
  if len(descriptors)!=1:raise ValueError('Require a single reviewed Linux worker image')
  digest=descriptors[0]['digest'];manifest=json.loads(read('blobs/sha256/'+digest.split(':')[1]))
  for descriptor in [manifest['config'],*manifest['layers']]:
   name='blobs/sha256/'+descriptor['digest'].split(':')[1]
   if name not in members or members[name].size!=descriptor['size']:raise ValueError('OCI descriptor missing/wrong size')
  config=json.loads(read('blobs/sha256/'+manifest['config']['digest'].split(':')[1]))
  if (config['os'],config['architecture'])!=('linux','amd64') or config['config']['User']!='postgres':raise ValueError('Unexpected worker architecture/user')
 return {'schemaVersion':1,'platform':'linux/amd64','manifestDigest':digest,'configDigest':manifest['config']['digest'],
  'archiveSHA256':file_sha(path),'archiveBytes':Path(path).stat().st_size,
  'sourceSHA256':{str(p.relative_to(ROOT)):file_sha(p) for p in [ROOT/'workers'/n for n in ['Dockerfile','requirements.lock.txt','build_snapshot.py','primary_guard.py','smoke.py']]},
  'debianSnapshot':'20261109T000000Z','byteIntegrityVerified':True,'publishedToRegistry':False,'realS3PostgresAccepted':False}
if __name__=='__main__':
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--archive',required=True);a=p.parse_args();print(json.dumps(verify(a.archive),indent=2))
