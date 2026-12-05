"""Isolated ZIP validation, PostgreSQL attachment migration, and reviewed database replacement."""
import hashlib
import json
import os
from pathlib import Path,PurePosixPath
import re
import secrets
import shutil
import stat
import subprocess
import sys
import tarfile
import zipfile

ROOT=Path('/work')

def extract_zip(source,root,expected_version,max_bytes,upgraded=False):
    """manifest.json is optional: Odoo.sh downloads and databases Odoo's upgrade service returned (upgraded,
    IMPORT_SOURCE_MEMBER) may lack it. The version is then checked on the restored database (PREPARE)."""
    with zipfile.ZipFile(source) as archive:
        entries=archive.infolist()
        if len(entries)>100000 or sum(x.file_size for x in entries)>max_bytes:
            raise ValueError('Expanded import exceeds the configured size or file-count limit')
        seen=set()
        for item in entries:
            path=PurePosixPath(item.filename)
            if path.is_absolute() or '..' in path.parts or '\\' in item.filename or item.filename in seen or stat.S_ISLNK(item.external_attr>>16) or item.flag_bits&1:
                raise ValueError('Unsafe, duplicate, linked or encrypted ZIP entry')
            seen.add(item.filename)
        if 'dump.sql' not in seen:
            # Names only (no content), so an unexpected layout can be seen in the import status.
            names=sorted({PurePosixPath(n).parts[0] for n in seen if PurePosixPath(n).parts})
            shown=', '.join(re.sub(r'[^A-Za-z0-9._ -]','?',n)[:60] for n in names[:15])
            raise ValueError('Choose an Odoo ZIP backup containing dump.sql; this ZIP holds: '+(shown or 'nothing'))
        manifest={}
        if 'manifest.json' in seen:
            if archive.getinfo('manifest.json').file_size>1024*1024:
                raise ValueError('Backup manifest is too large')
            manifest=json.loads(archive.read('manifest.json'))
        version=manifest.get('major_version') or manifest.get('version')
        if (version or ('manifest.json' in seen and not upgraded)) and version!=expected_version:
            raise ValueError('Backup Odoo version '+str(version)+' does not match project '+expected_version)
        total=0
        for item in entries:
            if item.is_dir():continue
            if item.filename=='dump.sql':target=root/'dump.sql'
            elif item.filename.startswith('filestore/'):
                relative=item.filename[len('filestore/'):]
                # Odoo includes empty garbage collection markers in ZIP backups.
                if (item.file_size == 0
                        and stat.S_IFMT(item.external_attr >> 16) in (0, stat.S_IFREG)
                        and re.fullmatch(r'checklist/[0-9a-f]{2}/[0-9a-f]{40}', relative)):
                    continue
                if not re.fullmatch(r'[0-9a-f]{2}/[0-9a-f]{40}',relative):raise ValueError('Unsupported filestore path')
                target=root/'data/filestore/odoo'/relative
            else:continue
            target.parent.mkdir(parents=True,exist_ok=True)
            with archive.open(item) as source_file,target.open('wb') as out:
                for block in iter(lambda:source_file.read(1024*1024),b''):
                    total+=len(block)
                    if total>max_bytes:raise ValueError('Expanded ZIP exceeded the size limit')
                    out.write(block)
        return manifest


def extract_member(archive,member,destination,max_bytes):
    """Copy one regular file out of an Odoo upgrade result (upgraded.tar.gz from upgrade-runner.py): the upgraded dump."""
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._-]{0,199}',member or ''):raise ValueError('Invalid upgraded dump name')
    with tarfile.open(archive,'r:gz') as tar:
        found=None
        for item in tar:
            if item.name==member or item.name=='./'+member:
                if found is not None:raise ValueError('The upgrade result holds the dump twice')
                found=item
        if found is None or not found.isreg():raise ValueError('The upgrade result has no upgraded dump '+member)
        if found.size>max_bytes:raise ValueError('The upgraded dump exceeds the configured size limit')
        with tar.extractfile(found) as source_file,destination.open('wb') as out:
            for block in iter(lambda:source_file.read(1024*1024),b''):out.write(block)


def s3():
    import boto3
    from botocore.config import Config
    return boto3.client('s3',endpoint_url=os.environ['BACKUP_ENDPOINT'],region_name=os.environ.get('BACKUP_REGION','us-east-1'),aws_access_key_id=os.environ['ACCESS_KEY_ID'],aws_secret_access_key=os.environ['ACCESS_SECRET_KEY'],verify='/cert/ca.crt' if Path('/cert/ca.crt').exists() else True,config=Config(signature_version='s3v4',s3={'addressing_style':'path'},connect_timeout=15,read_timeout=120))


def download(key,destination,expected_hash=None):
    client=s3()
    if key==os.environ.get('IMPORT_SOURCE_KEY') and os.environ.get('IMPORT_SOURCE_SIZE'):
        response=client.get_object(Bucket=os.environ['BACKUP_BUCKET'],Key=key)
        expected_size=int(os.environ['IMPORT_SOURCE_SIZE'])
        try:
            if response['ContentLength']!=expected_size:raise ValueError('Import archive size mismatch')
            size=0
            with destination.open('wb') as output:
                for block in response['Body'].iter_chunks(1024*1024):
                    size+=len(block)
                    if size>expected_size:raise ValueError('Import archive exceeds verified size')
                    output.write(block)
            if size!=expected_size:raise ValueError('Import archive size mismatch')
        finally:
            response['Body'].close()
    else:
        client.download_file(os.environ['BACKUP_BUCKET'],key,str(destination))
    if expected_hash:
        digest=hashlib.sha256()
        with destination.open('rb') as stream:
            for block in iter(lambda:stream.read(1024*1024),b''):digest.update(block)
        if digest.hexdigest()!=expected_hash:raise ValueError('Import archive checksum mismatch')


# Empties the application database as its owner (odoo, or a demo login on the shared demo database). Extensions another role installed in public (vector, for Odoo's ai module) stay:
# odoo cannot create them again. Same text as clearSchema in builds.mjs; no single quotes (shell) and no $$ (Kubernetes).
CLEAR_SCHEMA='''DO $hmlab$
DECLARE q text; qs text[]; keep oid[]; me oid := (SELECT oid FROM pg_roles WHERE rolname = current_user);
BEGIN
  SELECT array_agg(format($q$DROP SCHEMA IF EXISTS %I CASCADE$q$, nspname)) INTO qs FROM pg_namespace WHERE nspowner = me AND nspname <> $q$public$q$ AND nspname !~ $q$^pg_$q$;
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  keep := ARRAY(SELECT e.oid FROM pg_extension e LEFT JOIN pg_available_extension_versions v ON v.name = e.extname AND v.version = e.extversion
    WHERE e.extnamespace = to_regnamespace($q$public$q$) AND (e.extowner <> me OR (v.superuser AND NOT v.trusted)));
  IF cardinality(keep) = 0 THEN
    DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION CURRENT_USER; RETURN;
  END IF;
  SELECT array_agg(format($q$DROP EXTENSION IF EXISTS %I CASCADE$q$, extname)) INTO qs FROM pg_extension WHERE extnamespace = to_regnamespace($q$public$q$) AND NOT oid = ANY(keep);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP %s IF EXISTS public.%I CASCADE$q$, CASE relkind WHEN $q$v$q$ THEN $q$VIEW$q$ WHEN $q$m$q$ THEN $q$MATERIALIZED VIEW$q$ WHEN $q$S$q$ THEN $q$SEQUENCE$q$ WHEN $q$f$q$ THEN $q$FOREIGN TABLE$q$ ELSE $q$TABLE$q$ END, relname) ORDER BY relkind = $q$S$q$) INTO qs
    FROM pg_class c WHERE relnamespace = to_regnamespace($q$public$q$) AND relkind IN ($q$r$q$, $q$p$q$, $q$v$q$, $q$m$q$, $q$S$q$, $q$f$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_class$q$) AND objid = c.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP ROUTINE IF EXISTS %s CASCADE$q$, p.oid::regprocedure)) INTO qs FROM pg_proc p WHERE pronamespace = to_regnamespace($q$public$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_proc$q$) AND objid = p.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
  SELECT array_agg(format($q$DROP TYPE IF EXISTS public.%I CASCADE$q$, typname)) INTO qs FROM pg_type t WHERE typnamespace = to_regnamespace($q$public$q$) AND typtype IN ($q$e$q$, $q$d$q$)
    AND NOT EXISTS (SELECT 1 FROM pg_depend WHERE classid = to_regclass($q$pg_type$q$) AND objid = t.oid AND deptype = $q$e$q$);
  FOREACH q IN ARRAY coalesce(qs, ARRAY[]::text[]) LOOP EXECUTE q; END LOOP;
END $hmlab$;
'''


def restricted_sql(source,target,skip_extension_comments=False):
    # Strip pg_dump's transport guards and replace them with an unpredictable psql guard.
    # Uploaded SQL cannot run client-side shell commands or read container credentials.
    key=secrets.token_hex(32)
    with source.open('rb') as incoming,target.open('wb') as out:
        out.write(('\\restrict '+key+'\n').encode())
        copying=False
        for line in incoming:
            if re.fullmatch(rb'\\(?:un)?restrict [A-Za-z0-9]+\s*',line):continue
            # Only an extension's owner may comment on it (vector belongs to the superuser).
            if skip_extension_comments and not copying and line.startswith(b'COMMENT ON EXTENSION '):continue
            if copying:copying=line.rstrip(b'\r\n')!=b'\\.'
            elif line.startswith(b'COPY ') and line.rstrip().endswith(b'FROM stdin;'):copying=True
            out.write(line)
        out.write(('\n\\unrestrict '+key+'\n').encode())


def restore(source,replace=False):
    import psycopg2
    connection=psycopg2.connect(connect_timeout=15);connection.autocommit=True
    try:
        connection.cursor().execute('SELECT pg_advisory_lock(704821914241)')
        if replace:subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1','-c',CLEAR_SCHEMA],check=True,stdout=subprocess.DEVNULL)
        restricted_sql(source,ROOT/'restricted.sql',skip_extension_comments=replace)
        source.unlink()  # Attachments make the SQL large; keep one copy within the pod's scratch space.
        # Each dump statement commits on its own; waiting for a disk flush per commit made a 34 MB dump take
        # 152 s instead of 5 s (measured 2026-11-26). synchronous_commit=off for this session only skips that
        # wait and, unlike --single-transaction, holds no lock per created table, so large databases cannot run
        # out of lock slots. A failed replay is handled as before (throwaway check database; safety backup).
        subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1','-f',str(ROOT/'restricted.sql')],check=True,stdout=subprocess.DEVNULL,
                       env={**os.environ,'PGOPTIONS':(os.environ.get('PGOPTIONS','')+' -c synchronous_commit=off').strip()})
        (ROOT/'restricted.sql').unlink()
        # One synchronous commit flushes the whole replay to disk before the next step relies on it.
        connection.cursor().execute('CREATE TEMP TABLE hmlab_restore_flush(); DROP TABLE hmlab_restore_flush')
    finally:connection.close()


PREPARE='''
import os,hashlib,re
from pathlib import Path
from psycopg2 import Binary
from odoo.modules.module import get_modules
p=env['ir.config_parameter'].sudo()
get=getattr(p,'get_str',None) or p.get_param
set_parameter=getattr(p,'set_str',None) or p.set_param
installed=env['ir.module.module'].sudo().search([('state','=','installed')])
# Imported modules (Odoo Studio's studio_customization) live in the database and have no code on disk.
in_database=installed.filtered('imported') if 'imported' in installed._fields else installed.browse()
missing=sorted(set((installed-in_database).mapped('name'))-set(get_modules()))
if missing:raise ValueError('Installed addon code is missing: '+', '.join(missing[:50]))
base=installed.filtered(lambda m:m.name=='base').latest_version
if not base.startswith(os.environ['ODOO_VERSION']+'.'):raise ValueError('Restored database version does not match the project')
set_parameter('ir_attachment.location','db')
# One row at a time in SQL: writing through the ORM keeps every file in memory and indexes every PDF again.
env.flush_all()
env.cr.execute('SELECT id,store_fname,checksum FROM ir_attachment WHERE store_fname IS NOT NULL ORDER BY id')
for attachment_id,name,expected in env.cr.fetchall():
    if not re.fullmatch(r'[0-9a-f]{2}/[0-9a-f]{40}',name):raise ValueError('Unsupported attachment storage path')
    path=Path('/work/data/filestore/odoo')/name
    if not path.is_file():raise ValueError('The backup is missing filestore attachment '+str(attachment_id))
    content=path.read_bytes()
    checksum=hashlib.sha1(content).hexdigest()
    if expected and checksum!=expected:raise ValueError('Attachment checksum differs: '+str(attachment_id))
    env.cr.execute('UPDATE ir_attachment SET db_datas=%s,store_fname=NULL,checksum=%s,file_size=%s WHERE id=%s',(Binary(content) if content else None,checksum,len(content),attachment_id))
env.invalidate_all()
set_parameter('ir_attachment.location','db')
env['ir.attachment'].sudo().force_storage()
env.flush_all()
env.cr.execute('SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')
if env.cr.fetchone()[0]:raise ValueError('Attachment migration did not complete')
set_parameter('web.base.url','https://'+os.environ['IMPORT_HOST'])
set_parameter('report.url','http://127.0.0.1:8069')
# Restoring this environment's own backup (IMPORT_RESTORE_BACKUP) keeps its mail servers and catch-all domain;
# a database from elsewhere has them switched off so it cannot send or fetch mail as another system.
restore_own=os.environ.get('IMPORT_RESTORE_BACKUP')=='true'
p.search([('key','in',['hmlab.connect_initialized'] if restore_own else ['mail.catchall.domain','hmlab.connect_initialized'])]).unlink()
if not restore_own and 'active' in env['ir.mail_server']._fields:env['ir.mail_server'].sudo().search([]).write({'active':False})
if not restore_own and 'fetchmail.server' in env and 'active' in env['fetchmail.server']._fields:env['fetchmail.server'].sudo().search([]).write({'active':False})
env.cr.execute('TRUNCATE hmlab_http_session,hmlab_connect_ticket')
env.cr.execute("CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS SELECT COALESCE(sum(octet_length(db_datas)),0) AS database_bytes FROM public.ir_attachment WHERE db_datas IS NOT NULL")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname='cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter")
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
if os.environ.get('IMPORT_STAGING')=='true' or os.environ.get('IMPORT_MANAGED_RESTORE')=='true':
    from odoo.modules.neutralize import neutralize_database
    neutralize_database(env.cr)
if os.environ.get('IMPORT_MANAGED_RESTORE')=='true' and 'active' in env['ir.mail_server']._fields:
    env['ir.mail_server'].sudo().search([]).write({'active':False})
set_parameter('hmlab.deployed_revision',os.environ['IMPORT_REVISION'])
env.cr.commit()
'''


def odoo_script(script):
    if os.environ.get('HOST'):
        os.environ['PGHOST']=os.environ['HOST']
        os.environ['PGPASSWORD']=os.environ.get('PASSWORD','')
    # HMLAB_DATABASE: the client's own database name on a shared SaaS server (odoo in an own cluster).
    subprocess.run(['/entrypoint.sh','odoo','shell','-d',os.environ.get('HMLAB_DATABASE') or 'odoo','--no-http','--workers=0','--max-cron-threads=0','--data-dir=/work/data','--addons-path='+os.environ['IMPORT_ADDONS_PATH']],input=script,text=True,check=True)


def finalize():
    """Report, normalized dump and validated.zip of the prepared database. Runs after PREPARE in the Odoo image,
    or in the PostgreSQL image's publish step for Odoo 10 (whose pg_dump cannot dump PostgreSQL 18)."""
    import psycopg2
    # The publish container (PostgreSQL image) has no HMLAB_SESSION_DSN; libpq reads PGHOST/PGUSER/PGDATABASE.
    database=psycopg2.connect(os.environ['HMLAB_SESSION_DSN']) if os.environ.get('HMLAB_SESSION_DSN') else psycopg2.connect(connect_timeout=15)
    with database as connection:
        with connection.cursor() as cursor:
            cursor.execute("SELECT name,latest_version FROM ir_module_module WHERE state='installed'");modules=dict(cursor.fetchall())
            cursor.execute('SELECT count(*),coalesce(sum(octet_length(db_datas)),0) FROM ir_attachment WHERE db_datas IS NOT NULL');count,size=cursor.fetchone()
            cursor.execute('SELECT count(*) FROM res_partner');partners=cursor.fetchone()[0]
            cursor.execute('SELECT pg_database_size(current_database())');database_bytes=cursor.fetchone()[0]
            cursor.execute("SELECT md5(string_agg(id::text || '|' || coalesce(checksum,'') || '|' || md5(db_datas::text), ',' ORDER BY id)) FROM ir_attachment WHERE db_datas IS NOT NULL");attachment_hash=cursor.fetchone()[0]
    report={'id':os.environ['IMPORT_ID'],'version':os.environ['ODOO_VERSION'],'attachmentCount':count,'attachmentBytes':size,'databaseBytes':database_bytes,'partnerCount':partners,'attachmentDigest':attachment_hash,'moduleCount':len(modules),'revision':os.environ['IMPORT_REVISION'],'mailServersDisabled':os.environ.get('IMPORT_RESTORE_BACKUP')!='true'}
    shutil.rmtree(ROOT/'data/filestore',ignore_errors=True)  # Now in the database.
    with zipfile.ZipFile(ROOT/'validated.zip','w',compression=zipfile.ZIP_DEFLATED,allowZip64=True) as archive:
        dump=subprocess.Popen(['pg_dump','--no-owner','--no-acl'],stdout=subprocess.PIPE)
        with archive.open('dump.sql','w',force_zip64=True) as out:shutil.copyfileobj(dump.stdout,out,1024*1024)
        if dump.wait():raise subprocess.CalledProcessError(dump.returncode,'pg_dump')
        archive.writestr('manifest.json',json.dumps({'odoo_dump':'1','major_version':report['version'],'version':report['version'],'modules':modules,'hmlab':report}))
    digest=hashlib.sha256()
    with (ROOT/'validated.zip').open('rb') as stream:
        for block in iter(lambda:stream.read(1024*1024),b''):digest.update(block)
    report['sha256']=digest.hexdigest();(ROOT/'report.json').write_text(json.dumps(report))


def main(mode):
    ROOT.mkdir(exist_ok=True)
    if mode=='download':
        member=os.environ.get('IMPORT_SOURCE_MEMBER')
        if member:
            # Upgraded by Odoo (upgrade-transfer.mjs): the stored object is the transfer's tar.gz, checked by its sha256.
            download(os.environ['IMPORT_SOURCE_KEY'],ROOT/'upgrade.tar.gz',os.environ['IMPORT_SOURCE_SHA256'])
            extract_member(ROOT/'upgrade.tar.gz',member,ROOT/'source.zip',int(os.environ.get('IMPORT_MAX_EXPANDED','10737418240')))
            (ROOT/'upgrade.tar.gz').unlink()
        else:download(os.environ['IMPORT_SOURCE_KEY'],ROOT/'source.zip',os.environ['IMPORT_SOURCE_SHA256'])
        extract_zip(ROOT/'source.zip',ROOT,os.environ['ODOO_VERSION'],int(os.environ.get('IMPORT_MAX_EXPANDED','10737418240')),upgraded=bool(member))
        (ROOT/'source.zip').unlink()
    elif mode=='restore-test':
        subprocess.run(['createdb','odoo'],check=True)
        restore(ROOT/'dump.sql')
    elif mode=='validate':
        subprocess.run(['/entrypoint.sh','odoo','-d','odoo','--stop-after-init','--workers=0','--max-cron-threads=0','--load=base,web,hmlab_shared_state','--data-dir=/work/data','--addons-path='+os.environ['IMPORT_ADDONS_PATH'],'-i','hmlab_shared_state,'+os.environ.get('BUILD_WEB_MODULE','web')],check=True)
        odoo_script(PREPARE)
        finalize()
    elif mode=='publish':
        if not (ROOT/'validated.zip').exists():finalize()  # Odoo 10: validated by import-worker-10.py
        client=s3();bucket=os.environ['BACKUP_BUCKET'];prefix=os.environ['IMPORT_KEY_PREFIX']
        client.upload_file(str(ROOT/'validated.zip'),bucket,prefix+'/validated.zip')
        client.upload_file(str(ROOT/'report.json'),bucket,prefix+'/report.json')
        print('IMPORT_VALIDATED:'+(ROOT/'report.json').read_text(),flush=True)
    elif mode in ('apply','rollback'):
        download(os.environ['IMPORT_APPLY_KEY'],ROOT/'source.zip',os.environ.get('IMPORT_APPLY_SHA256'))
        extract_zip(ROOT/'source.zip',ROOT,os.environ['ODOO_VERSION'],int(os.environ.get('IMPORT_MAX_EXPANDED','10737418240')))
        (ROOT/'source.zip').unlink()
        restore(ROOT/'dump.sql',replace=True)
        print('IMPORT_DATABASE_RESTORED',flush=True)
    elif mode=='connect':
        odoo_script("""
import os
p=env['ir.config_parameter'].sudo()
set_parameter=getattr(p,'set_str',None) or p.set_param
set_parameter('web.base.url','https://'+os.environ['IMPORT_HOST'])
set_parameter('report.url','http://127.0.0.1:8069')
# Versioned rollout retains the previous import behavior only for explicit v1 rollback.
if os.environ.get('SAAS_LOGIN'):
    from uuid import uuid4
    users=env['res.users'].sudo().with_context(active_test=False)
    admin=env.ref('base.user_admin').sudo()
    # A restored database may already use the account email on a different user.
    for duplicate in users.search([('id','!=',admin.id),('login','=ilike',os.environ['SAAS_LOGIN'])]):
        duplicate.write({'login':'restored-'+uuid4().hex+'@example.invalid','active':False})
    service_users=[env.ref(xmlid,raise_if_not_found=False) for xmlid in
                   ('base.user_root','base.public_user','base.default_user','base.template_portal_user')]
    users.search([('id','not in',[admin.id]+[user.id for user in service_users if user])]).write({'active':False})
    for model in ('res.users.apikeys','auth_totp.device','auth.passkey.key'):
        if model in env:
            env[model].sudo().search([]).unlink()
    if 'totp_secret' in users._fields:
        env.cr.execute('UPDATE res_users SET totp_secret=NULL,totp_last_counter=NULL WHERE totp_secret IS NOT NULL')
    if 'auth.oauth.provider' in env:
        env['auth.oauth.provider'].sudo().search([]).write({'enabled':False})
    admin.write({'login':os.environ['SAAS_LOGIN'],'email':os.environ['SAAS_LOGIN'],
                 'password':os.environ['SAAS_PASSWORD'],'active':True})
    set_parameter('database.uuid',str(uuid4()))
    set_parameter('database.secret',uuid4().hex+uuid4().hex)
    set_parameter('web.base.url.freeze','True')
elif getattr(env['res.users'], '_hmlab_connect_version', 1) < 2:
    env.ref('base.user_admin').sudo().write({'password':os.environ['HMLAB_CONNECT_PASSWORD'],'active':True})
# v2 preserves the imported administrator password and active state.
set_parameter('hmlab.connect_initialized','1')
env.cr.execute('TRUNCATE hmlab_http_session,hmlab_connect_ticket')
env.cr.execute("CREATE OR REPLACE VIEW public.hmlab_filestore_metrics AS SELECT COALESCE(sum(octet_length(db_datas)),0) AS database_bytes FROM public.ir_attachment WHERE db_datas IS NOT NULL")
env.cr.execute("SELECT 1 FROM pg_roles WHERE rolname='cnpg_metrics_exporter'")
if env.cr.fetchone():
    env.cr.execute("GRANT USAGE ON SCHEMA public TO cnpg_metrics_exporter")
    env.cr.execute("GRANT SELECT ON public.hmlab_filestore_metrics TO cnpg_metrics_exporter")
env.cr.commit()
""")
        print('IMPORT_CONNECT_READY',flush=True)
    else:raise ValueError('Unknown import worker mode')


if __name__=='__main__':main(sys.argv[1])
