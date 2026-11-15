#!/usr/bin/env python3
"""Offline solution-only recovery audit. No database backup/export or downloads."""
import argparse,hashlib,json,re,subprocess,sys,tarfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]


def file_hash(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()


def inside(base,relative):
    p=Path(relative)
    if p.is_absolute() or '..' in p.parts:raise ValueError('Asset paths must remain within the recovery directory')
    path=(base/p).resolve()
    if not path.is_relative_to(base.resolve()):raise ValueError('Asset path/symlink escapes recovery directory')
    return path


def verify_oci(path,expected,tag):
    if not re.fullmatch(r'sha256:[0-9a-f]{64}',expected):raise ValueError('Invalid image digest')
    with tarfile.open(path,'r:*') as archive:
        def metadata(name):
            member=archive.getmember(name)
            if not member.isfile() or member.size>1024*1024:raise ValueError('Invalid/oversized OCI metadata')
            return archive.extractfile(member).read()
        if json.loads(metadata('oci-layout')).get('imageLayoutVersion')!='1.0.0':raise ValueError('Unsupported OCI layout')
        index=json.loads(metadata('index.json'))
        tagged=[d for d in index.get('manifests',[]) if d.get('annotations',{}).get('org.opencontainers.image.ref.name')==tag]
        seen=set();matched=False
        def visit(descriptor):
            nonlocal matched
            digest=descriptor.get('digest','')
            if not re.fullmatch(r'sha256:[0-9a-f]{64}',digest):raise ValueError('Invalid descriptor digest')
            if digest in seen:return
            if len(seen)>=64:raise ValueError('OCI manifest graph too large')
            seen.add(digest);data=metadata('blobs/sha256/'+digest.split(':')[1])
            if 'sha256:'+hashlib.sha256(data).hexdigest()!=digest:raise ValueError('OCI metadata content hash mismatch')
            if digest==expected:matched=True
            obj=json.loads(data)
            if 'manifests' in obj:
                if not obj['manifests']:raise ValueError('Empty image index')
                for child in obj['manifests']:visit(child)
            else:
                if not isinstance(obj.get('config'),dict) or not isinstance(obj.get('layers'),list):raise ValueError('Incomplete image manifest')
                if len(obj['layers'])>1024:raise ValueError('Too many image layers')
                for blob in [obj['config'],*obj['layers']]:
                    sha=blob.get('digest','')
                    if not re.fullmatch(r'sha256:[0-9a-f]{64}',sha):raise ValueError('Invalid blob digest')
                    member=archive.getmember('blobs/sha256/'+sha.split(':')[1])
                    if not member.isfile() or member.size!=blob.get('size'):raise ValueError('Missing blob or size mismatch')
                    h=hashlib.sha256()
                    with archive.extractfile(member) as stream:
                        for chunk in iter(lambda:stream.read(1024*1024),b''):h.update(chunk)
                    if 'sha256:'+h.hexdigest()!=sha:raise ValueError('Image blob content hash mismatch')
        for descriptor in tagged:visit(descriptor)
        if not matched:raise ValueError('Expected source manifest not reachable from requested image tag')
    return True


def template():
    inventory=json.loads((ROOT/'images/odoo-images.lock.json').read_text())['images']
    return {'schemaVersion':1,'scope':'solution-only','source':{'path':'solution-source.tar','sha256':None,'revision':None},
        'images':[{'id':i['id'],'path':'images/'+i['id']+'.oci.tar','sha256':None,'sourceDigest':i['source'].split('@')[1]} for i in inventory],
        'existingOdooDataIncluded':False}


def audit(manifest,base):
    if set(manifest)!={'schemaVersion','scope','source','images','existingOdooDataIncluded'} or manifest['scope']!='solution-only' or manifest['schemaVersion']!=1 or manifest['existingOdooDataIncluded'] is not False:raise ValueError('Only the solution-only artifact inventory is accepted')
    source=manifest['source']
    if set(source)!={'path','sha256','revision'}:raise ValueError('Invalid source record')
    expected={x['id']:x['source'].split('@')[1] for x in json.loads((ROOT/'images/odoo-images.lock.json').read_text())['images']}
    if len(manifest['images'])!=len(expected) or {i['id'] for i in manifest['images']}!=set(expected):raise ValueError('Inventory must include exactly the four selected Odoo images')
    checks=[]
    for record in [source,*manifest['images']]:
        image='id' in record
        if image and (set(record)!={'id','path','sha256','sourceDigest'} or record['sourceDigest']!=expected[record['id']]):raise ValueError('Image identity/source digest changed')
        path=inside(base,record['path']);status='missing';detail='Supply artifact on home LAN or trusted transfer host'
        if path.is_file():
            if not re.fullmatch(r'[0-9a-f]{64}',record.get('sha256') or ''):status='unsealed';detail='Record an independently reviewed archive SHA256'
            elif file_hash(path)!=record['sha256']:status='mismatch';detail='Archive SHA256 mismatch'
            else:
                try:
                    if image:verify_oci(path,record['sourceDigest'],record['id'])
                    elif not re.fullmatch(r'[0-9a-f]{40}',source.get('revision') or ''):raise ValueError('Source commit revision is required')
                    else:
                        with tarfile.open(path,'r:*') as tar:
                            if tar.pax_headers.get('comment')!=source['revision']:raise ValueError('Source Git revision marker mismatch')
                            names={m.name for m in tar.getmembers()}
                            if not {'README.md','scripts/infrastructure.py','scripts/bootstrap.py','vendor/hmlab/UPSTREAM.json'}.issubset(names):raise ValueError('Source archive lacks required installer/portal files')
                    status='verified';detail='Archive checksum and source/image metadata verified; no extraction/import performed'
                except (ValueError,KeyError,tarfile.TarError,json.JSONDecodeError):status='invalid';detail='Invalid archive or expected manifest/tag is absent'
        checks.append({'id':record.get('id','source'),'status':status,'detail':detail})
    return {'scope':'solution-only','executedDownloads':False,'existingOdooDataRequired':False,'assetsVerified':all(x['status']=='verified' for x in checks),'deploymentVerified':False,'checks':checks,'note':'Fresh rebuild assets only. New credentials and a real installation/pull test are still required. No existing project database, attachment or session backup is requested.'}


def package_source(output):
    p=Path(output)
    if p.exists():raise ValueError('Refuse to overwrite an archive')
    # Only reviewed committed source; local configs/state/image layers are excluded.
    if subprocess.check_output(['git','status','--porcelain'],cwd=ROOT,text=True).strip():raise ValueError('Commit/review source first; do not package a dirty work tree')
    p.parent.mkdir(parents=True,exist_ok=True)
    revision=subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    # Archive only this installer's tree, also when it is a subfolder of a larger repository.
    prefix=subprocess.check_output(['git','rev-parse','--show-prefix'],cwd=ROOT,text=True).strip()
    subprocess.run(['git','archive','--format=tar','--output='+str(p.resolve()),revision+(':'+prefix if prefix else '')],cwd=ROOT,check=True)
    return {'path':str(p),'sha256':file_hash(p),'revision':revision,'scope':'solution-only','existingOdooDataIncluded':False}


def main():
    p=argparse.ArgumentParser(description=__doc__);sub=p.add_subparsers(dest='command',required=True)
    sub.add_parser('template')
    q=sub.add_parser('audit');q.add_argument('--manifest',required=True)
    q=sub.add_parser('package-source');q.add_argument('--output',required=True)
    a=p.parse_args()
    try:
        if a.command=='template':r=template()
        elif a.command=='package-source':r=package_source(a.output)
        else:
            path=Path(a.manifest);r=audit(json.loads(path.read_text(encoding='utf-8-sig')),path.resolve().parent)
        print(json.dumps(r,indent=2));return 2 if a.command=='audit' and not r['assetsVerified'] else 0
    except (ValueError,OSError,KeyError,TypeError) as e:print('ERROR: '+str(e),file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
