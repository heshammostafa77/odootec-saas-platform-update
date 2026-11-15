"""Version-pinned logical build snapshots. No I/O occurs on import.

The runtime image must contain matching PostgreSQL client tools, psycopg2 and
boto3. Unit tests inject in-memory S3 and database adapters; never use real data.
"""
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
from urllib.parse import urlsplit
import uuid
import importlib.util

guard_spec=importlib.util.spec_from_file_location('snapshot_primary_guard',Path(__file__).with_name('primary_guard.py'))
primary_guard=importlib.util.module_from_spec(guard_spec);guard_spec.loader.exec_module(primary_guard)

CHUNK=1024*1024
PART=16*CHUNK
MAX_JSON=16384
LOCK=704821914241


def require(ok,message):
    if not ok:
        raise ValueError(message)


def canonical(value):
    return json.dumps(value,sort_keys=True,separators=(',',':')).encode()


def digest_file(path):
    h=hashlib.sha256()
    with Path(path).open('rb') as stream:
        for block in iter(lambda:stream.read(CHUNK),b''):
            h.update(block)
    return h.hexdigest()


def validate_store(store):
    require(set(store)=={'endpoint','bucket','region','prefix','trustRef'},'Invalid snapshot storage schema')
    u=urlsplit(store['endpoint'])
    require(u.scheme=='https' and u.hostname and not u.username and not u.password and
            not u.query and not u.fragment and u.path in ['', '/'] and not u.port,
            'Snapshot endpoint must be an exact HTTPS origin without credentials, port or path')
    require(store['endpoint']==u.scheme+'://'+u.netloc,'Use the canonical HTTPS origin without a trailing slash')
    require(bool(re.fullmatch(r'[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]',store['bucket'])),'Invalid snapshot bucket')
    require(bool(re.fullmatch(r'[a-z0-9-]{1,40}',store['region'])),'Invalid snapshot region')
    require(bool(re.fullmatch(r'[a-z0-9-]+(?:/[a-z0-9-]+)*',store['prefix'])) and len(store['prefix'])<=120,'Invalid snapshot prefix')
    require(store['trustRef']=='system' or bool(re.fullmatch(r'[a-z0-9.-]{1,63}/[a-zA-Z0-9._-]{1,63}',store['trustRef'])),'Invalid snapshot CA reference')
    return store


def validate_context(context):
    required={'clusterUID','stateUID','databaseUID','buildRecordUID','buildId','revision','environment','kind'}
    require(set(context)==required,'Invalid snapshot context schema')
    for name in ['clusterUID','stateUID','databaseUID','buildRecordUID','environment']:
        require(isinstance(context[name],str) and bool(re.fullmatch(r'[a-zA-Z0-9-]{1,63}',context[name])),'Invalid snapshot identity')
    require(bool(re.fullmatch(r'build-[a-f0-9]{32}',context['buildId'])),'Invalid immutable build ID')
    require(bool(re.fullmatch(r'[a-f0-9]{40,64}',context['revision'])),'Invalid build revision')
    require(context['kind'] in ['check','rollback'],'Invalid snapshot kind')
    return context


def version(value):
    require(isinstance(value,str) and value not in ['', 'null'] and len(value)<=256 and not any(ord(c)<32 for c in value),'Versioned object evidence is missing')
    return value


def enforce_origin(request,store):
    target=urlsplit(request.url)
    expected=urlsplit(store['endpoint'])
    require(target.scheme=='https' and target.netloc==expected.netloc and not target.username and not target.password,
            'S3 request or redirect differs from the configured HTTPS origin')


class SnapshotStore:
    def __init__(self,client,store,context,ca_sha='system'):
        self.client=client
        self.store=validate_store(store)
        self.context=validate_context(context)
        require(ca_sha=='system' or bool(re.fullmatch(r'[a-f0-9]{64}',ca_sha)),'Invalid CA bundle hash')
        self.ca_sha=ca_sha

    def enabled(self):
        require(self.client.get_bucket_versioning(Bucket=self.store['bucket']).get('Status')=='Enabled','Snapshot bucket versioning must be enabled')

    def put(self,key,path):
        """New random keys only; no mutable latest pointer, overwrite or delete."""
        size=path.stat().st_size
        if size<=PART:
            with path.open('rb') as body:
                return version(self.client.put_object(Bucket=self.store['bucket'],Key=key,Body=body,ACL='private')['VersionId'])
        upload=self.client.create_multipart_upload(Bucket=self.store['bucket'],Key=key,ACL='private')['UploadId']
        try:
            parts=[]
            with path.open('rb') as source:
                for number,block in enumerate(iter(lambda:source.read(PART),b''),1):
                    require(number<=10000,'Multipart snapshot exceeds the part bound')
                    p=self.client.upload_part(Bucket=self.store['bucket'],Key=key,UploadId=upload,PartNumber=number,Body=block)
                    parts.append({'PartNumber':number,'ETag':p['ETag']})
            result=self.client.complete_multipart_upload(Bucket=self.store['bucket'],Key=key,UploadId=upload,MultipartUpload={'Parts':parts})
            return version(result.get('VersionId'))
        except Exception:
            # Never delete a completed version, including an ambiguous/lost
            # completion response. Abort only an outstanding multipart upload.
            try:
                self.client.abort_multipart_upload(Bucket=self.store['bucket'],Key=key,UploadId=upload)
            except Exception:
                pass
            raise

    def read(self,ref,maximum,destination=None):
        require(set(ref)=={'key','version','size','sha256'},'Invalid pinned object reference')
        version(ref['version'])
        require(isinstance(ref['size'],int) and not isinstance(ref['size'],bool) and 0<ref['size']<=maximum,'Snapshot exceeds the configured size bound')
        require(bool(re.fullmatch(r'[a-f0-9]{64}',ref['sha256'])),'Missing SHA-256 evidence')
        response=self.client.get_object(Bucket=self.store['bucket'],Key=ref['key'],VersionId=ref['version'])
        stream=response['Body']
        try:
            require(response.get('VersionId')==ref['version'] and response.get('ContentLength')==ref['size'],'Pinned version or content length changed')
            count=0;digest=hashlib.sha256();blocks=[]
            output=destination.open('xb') if destination else None
            try:
                while True:
                    block=stream.read(CHUNK)
                    if not block:
                        break
                    count+=len(block)
                    require(count<=ref['size'],'Snapshot response exceeded its verified size')
                    digest.update(block)
                    if output:
                        output.write(block)
                    elif maximum<=MAX_JSON:
                        blocks.append(block)
                require(count==ref['size'] and digest.hexdigest()==ref['sha256'],'Snapshot readback size/checksum mismatch')
            finally:
                if output:
                    output.close()
            return b''.join(blocks)
        finally:
            stream.close()

    def capture(self,path,major,workdir,max_bytes):
        self.enabled()
        size=path.stat().st_size
        require(0<size<=max_bytes,'Dump exceeds the snapshot archive bound')
        require(isinstance(major,int) and 10<=major<=99,'Invalid PostgreSQL major version')
        c=self.context
        base='/'.join([self.store['prefix'],c['clusterUID'],c['stateUID'],c['databaseUID'],c['buildRecordUID'],c['buildId'],c['kind'],uuid.uuid4().hex])
        archive={'key':base+'/database.dump','version':self.put(base+'/database.dump',path),'size':size,'sha256':digest_file(path)}
        # HEAD/ETag are not a substitute for reading the exact uploaded version.
        self.read(archive,max_bytes)
        manifest={'schemaVersion':1,'format':'postgres-custom','store':self.store,'context':c,'caSHA256':self.ca_sha,'postgresMajor':major,'archive':archive}
        raw=canonical(manifest);require(len(raw)<=MAX_JSON,'Snapshot manifest exceeds the metadata bound')
        manifest_path=workdir/('manifest-'+uuid.uuid4().hex+'.json')
        with manifest_path.open('xb') as out:
            out.write(raw)
        completion={'key':base+'/complete.json','version':self.put(base+'/complete.json',manifest_path),'size':len(raw),'sha256':hashlib.sha256(raw).hexdigest()}
        require(self.read(completion,MAX_JSON)==raw,'Completion manifest readback failed')
        receipt={'schemaVersion':1,'verified':True,'context':c,'store':self.store,'completion':completion}
        require(len(canonical(receipt))<=3800,'Snapshot completion receipt exceeds Kubernetes termination-message budget')
        return receipt

    def restore(self,receipt,workdir,max_bytes,budget):
        require(set(receipt)=={'schemaVersion','verified','context','store','completion'} and receipt['schemaVersion']==1 and receipt['verified'] is True,'Incomplete snapshot receipt')
        require(receipt['context']==self.context and receipt['store']==self.store,'Snapshot belongs to a different build, database or storage endpoint')
        self.enabled()
        c=self.context
        base='/'.join([self.store['prefix'],c['clusterUID'],c['stateUID'],c['databaseUID'],c['buildRecordUID'],c['buildId'],c['kind']])+'/'
        require(bool(re.fullmatch(re.escape(base)+r'[a-f0-9]{32}/complete\.json',receipt['completion']['key'])),'Completion key is outside the owned build prefix')
        raw=self.read(receipt['completion'],MAX_JSON)
        manifest=json.loads(raw)
        require(set(manifest)=={'schemaVersion','format','store','context','caSHA256','postgresMajor','archive'} and manifest['schemaVersion']==1 and manifest['format']=='postgres-custom','Invalid snapshot manifest')
        require(manifest['store']==self.store and manifest['context']==c and manifest['caSHA256']==self.ca_sha,'Snapshot scope or endpoint trust changed')
        require(manifest['archive']['key']==receipt['completion']['key'].rsplit('/',1)[0]+'/database.dump','Archive key differs from its immutable manifest')
        size=manifest['archive']['size']
        require(isinstance(size,int) and 0<size<=max_bytes,'Snapshot archive exceeds the configured restore bound')
        require(sum(p.stat().st_size for p in workdir.iterdir() if p.is_file())+size+MAX_JSON<=budget,'Restore scratch budget is insufficient')
        require(shutil.disk_usage(workdir).free>=size+64*CHUNK,'Restore filesystem has insufficient headroom')
        target=workdir/('restore-'+uuid.uuid4().hex+'.dump')
        self.read(manifest['archive'],max_bytes,target)
        return target,manifest['postgresMajor']


class Postgres:
    def __init__(self,fresh=False,timeout=900):
        import psycopg2
        self.c=psycopg2.connect(connect_timeout=15)
        self.c.autocommit=True
        self.c.cursor().execute('SELECT pg_advisory_lock(%s)',(LOCK,))
        primary_guard.assert_primary(self.c)
        self.fresh=fresh;self.timeout=timeout

    def major(self):
        cur=self.c.cursor();cur.execute('SHOW server_version_num')
        return int(cur.fetchone()[0])//10000

    def client_major(self,tool):
        result=subprocess.run([tool,'--version'],check=True,capture_output=True,text=True,timeout=15)
        match=re.search(r'PostgreSQL\) (\d+)\.',result.stdout)
        require(match,'Cannot verify PostgreSQL client version')
        return int(match[1])

    def dump(self,path,budget):
        major=self.major();require(self.client_major('pg_dump')==major,'pg_dump major differs from the source database')
        self.c.set_session(autocommit=False,isolation_level='REPEATABLE READ',readonly=True)
        cur=self.c.cursor();cur.execute('SELECT pg_export_snapshot(), pg_database_size(current_database())')
        snapshot,size=cur.fetchone()
        cur.execute("SELECT to_regclass('public.ir_attachment'),to_regclass('public.ir_config_parameter'),to_regclass('public.hmlab_http_session')")
        tables=cur.fetchone()
        if not any(tables):
            require(self.fresh,'Uninitialized database requires an explicit fresh-build context')
        else:
            require(all(tables),'Database attachment/session schema is incomplete')
            cur.execute('SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')
            require(cur.fetchone()[0]==0,'File-backed attachments require original filestore migration before build snapshots')
            cur.execute("SELECT value FROM ir_config_parameter WHERE key='ir_attachment.location'")
            require(cur.fetchone()==('db',),'PostgreSQL attachment storage must be enabled')
        require(max(64*CHUNK,int(size)*2)<=budget,'Database snapshot does not fit its bounded scratch space')
        require(shutil.disk_usage(path.parent).free>=max(64*CHUNK,int(size)*2),'Snapshot filesystem has insufficient free space')
        def limit_file():
            import resource
            resource.setrlimit(resource.RLIMIT_FSIZE,(budget,budget))
        primary_guard.run_fenced(['pg_dump','--format=custom','--no-owner','--no-acl','--snapshot='+snapshot,'--file='+str(path)],self.c,
                       check=True,stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL,timeout=self.timeout,preexec_fn=limit_file)
        self.c.rollback()
        return major

    def restore(self,path,major,check=False):
        require(self.major()==major and self.client_major('pg_restore')==major,'Restore client or target PostgreSQL major differs from the snapshot')
        listing=path.with_suffix('.list')
        def limit_listing():
            import resource
            resource.setrlimit(resource.RLIMIT_FSIZE,(16*CHUNK,16*CHUNK))
        with listing.open('xb') as out:
            primary_guard.run_fenced(['pg_restore','--list',str(path)],self.c,check=True,stdout=out,stderr=subprocess.DEVNULL,timeout=60,preexec_fn=limit_listing)
        require(listing.stat().st_size<=16*CHUNK,'Restore archive list exceeds its validation bound')
        # Verify all remote bytes and the archive TOC before creating/checking or
        # dropping any database schema. Never destroy first and then download.
        filtered=listing.read_text().splitlines()
        listing.write_text('\n'.join(line for line in filtered if ' SCHEMA - public ' not in line)+'\n')
        if check:
            primary_guard.run_fenced(['createdb','odoo'],self.c,check=True,stderr=subprocess.DEVNULL,timeout=60)
        else:
            primary_guard.assert_primary(self.c)
            self.c.cursor().execute('DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION odoo')
        primary_guard.run_fenced(['pg_restore','--exit-on-error','--no-owner','--no-acl','--use-list='+str(listing),'--dbname=odoo',str(path)],self.c,
                       check=True,stderr=subprocess.DEVNULL,stdout=subprocess.DEVNULL,timeout=self.timeout)

    def close(self):
        self.c.close()


def run(mode,store,context,client,pg,workdir,budget,max_bytes,ca_sha='system',receipt=None):
    require(mode in ['capture-check','capture-rollback','restore-check','restore-rollback'],'Invalid snapshot operation')
    require(context['kind']==('check' if mode.endswith('check') else 'rollback'),'Operation differs from the bound snapshot kind')
    require(isinstance(budget,int) and isinstance(max_bytes,int) and 0<max_bytes<=budget<=64*1024**3,'Invalid bounded scratch/archive sizes')
    workdir=Path(workdir);require(workdir.is_dir(),'Snapshot scratch directory is missing')
    archive=SnapshotStore(client,store,context,ca_sha)
    if mode.startswith('capture'):
        archive.enabled()
        require(sum(p.stat().st_size for p in workdir.iterdir() if p.is_file())+max_bytes+MAX_JSON<=budget,'Insufficient scratch budget for capture')
        path=workdir/('capture-'+uuid.uuid4().hex+'.dump')
        major=pg.dump(path,max_bytes)
        result=archive.capture(path,major,workdir,max_bytes)
        path.unlink()  # only this worker's verified-upload scratch file
        return result
    path,major=archive.restore(receipt,workdir,max_bytes,budget)
    pg.restore(path,major,check=mode.endswith('check'))
    return {'schemaVersion':1,'restored':True,'context':context}


def main():
    import sys
    import boto3
    from botocore.config import Config
    mode=sys.argv[1]
    store=validate_store(json.loads(os.environ['SNAPSHOT_STORE']))
    context=validate_context(json.loads(os.environ['SNAPSHOT_CONTEXT']))
    ca='/snapshot-ca/ca.crt' if store['trustRef']!='system' else None
    if ca:
        require(Path(ca).is_file(),'Configured snapshot CA file is missing')
    ca_sha=hashlib.sha256(Path(ca).read_bytes()).hexdigest() if ca else 'system'
    # No credential fallback, insecure TLS, HTTP redirect or metadata-service auth.
    require(os.environ.get('ACCESS_KEY_ID') and os.environ.get('ACCESS_SECRET_KEY'),'Snapshot credential Secret is missing')
    client=boto3.client('s3',endpoint_url=store['endpoint'],region_name=store['region'],
        aws_access_key_id=os.environ['ACCESS_KEY_ID'],aws_secret_access_key=os.environ['ACCESS_SECRET_KEY'],verify=ca or True,
        config=Config(signature_version='s3v4',s3={'addressing_style':'path'},connect_timeout=15,read_timeout=120,retries={'total_max_attempts':1},
                      request_checksum_calculation='when_required',response_checksum_validation='when_required'))
    client.meta.events.register('before-send.s3',lambda request,**kwargs:enforce_origin(request,store))
    receipt_path=Path('/backups/check.receipt.json' if context['kind']=='check' else '/cloud-snapshot-input/receipt.json')
    receipt=None
    if mode.startswith('restore'):
        require(receipt_path.stat().st_size<=3800,'Snapshot receipt exceeds the metadata bound')
        receipt=json.loads(receipt_path.read_text())
    pg=Postgres(fresh=os.environ.get('SNAPSHOT_FRESH')=='true',timeout=int(os.environ.get('SNAPSHOT_TIMEOUT','900')))
    try:
        result=run(mode,store,context,client,pg,'/backups',int(os.environ['SNAPSHOT_SCRATCH_BYTES']),int(os.environ['SNAPSHOT_MAX_BYTES']),ca_sha,receipt)
        primary_guard.assert_primary(pg.c)
    finally:
        pg.close()
    if mode.startswith('capture'):
        if context['kind']=='check':
            with Path('/backups/check.receipt.json').open('x') as out:
                out.write(canonical(result).decode())
        Path('/dev/termination-log').write_bytes(canonical(result))
        print('SNAPSHOT_VERIFIED',flush=True)
    else:
        print('SNAPSHOT_RESTORE_VERIFIED',flush=True)


if __name__=='__main__':
    try:
        main()
    except Exception:
        # Never print SDK responses, SQL rows, tokens, passwords or authenticated
        # URLs into Job logs / portal diagnostics.
        print('SNAPSHOT_FAILED: snapshot verification or restore stopped',file=__import__('sys').stderr,flush=True)
        raise SystemExit(1)
