"""Maintain versioned ZIP backup/import workers; no data or service calls here."""
def patch(out,replace):
 app=out/'app'
 p=app/'backup-worker.py';s=p.read_text();s='from manual_archive import upload_verified\nfrom primary_guard import run_fenced\n'+s
 s=replace(s,"        subprocess.run(['pg_dump',", "        run_fenced(['pg_dump',")
 s=replace(s,"'--file=/work/dump.sql'], check=True)","'--file=/work/dump.sql'], connection, check=True)")
 a=s.index('    # Publish metadata only after the archive upload succeeds.')
 s=s[:a]+'''    # A completed backup is published only after exact-version byte readback.
    maximum=int(os.environ['CLOUD_ARCHIVE_MAX_BYTES'])
    ref=upload_verified(s3,record['key'],archive,maximum)
    record['versionId']=ref['version']
    metadata=root/'complete.json'
    metadata.write_text(json.dumps(record),encoding='utf-8')
    completion=upload_verified(s3,prefix+backup_id+'.json',metadata,16384)
    print('BACKUP_COMPLETED:'+json.dumps({**record,'metadataVersionId':completion['version']}),flush=True)

if __name__ == '__main__':
    main()
'''
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'import-worker.py';s=p.read_text();s='from manual_archive import upload_verified, download_verified\nfrom primary_guard import run_fenced\n'+s
 a=s.index('def download(key,');b=s.index('\n\ndef restricted_sql',a)
 s=s[:a]+'''def download(key,destination,expected_hash=None):
    source=key==os.environ.get('IMPORT_SOURCE_KEY')
    version=os.environ['IMPORT_SOURCE_VERSION' if source else 'IMPORT_APPLY_VERSION']
    size=int(os.environ['IMPORT_SOURCE_SIZE' if source else 'IMPORT_APPLY_SIZE'])
    download_verified(s3(),key,version,size,expected_hash,destination,int(os.environ['CLOUD_ARCHIVE_MAX_BYTES']))
'''+s[b:]
 s=replace(s,"if replace:subprocess.run(['psql',", "if replace:run_fenced(['psql',")
 s=replace(s,"'DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION odoo;'],check=True", "'DROP SCHEMA public CASCADE; CREATE SCHEMA public AUTHORIZATION odoo;'],connection,check=True")
 s=replace(s,"        subprocess.run(['psql','-X','-v','ON_ERROR_STOP=1','-f',str(ROOT/'restricted.sql')],check=True", "        run_fenced(['psql','-X','-v','ON_ERROR_STOP=1','-f',str(ROOT/'restricted.sql')],connection,check=True")
 old="    subprocess.run(['/entrypoint.sh','odoo','shell','-d','odoo','--no-http','--workers=0','--max-cron-threads=0','--data-dir=/work/data','--addons-path='+os.environ['IMPORT_ADDONS_PATH']],input=script,text=True,check=True)"
 new="""    command=['/entrypoint.sh','odoo','shell','-d','odoo','--no-http','--workers=0','--max-cron-threads=0','--data-dir=/work/data','--addons-path='+os.environ['IMPORT_ADDONS_PATH']]
    if os.environ.get('CLOUD_PRIMARY'):
        import psycopg2
        with psycopg2.connect(connect_timeout=15) as connection:
            run_fenced(command,connection,input=script,text=True,check=True)
    else:
        subprocess.run(command,input=script,text=True,check=True)"""
 s=replace(s,old,new)
 s=replace(s,"        client.upload_file(str(ROOT/'validated.zip'),bucket,prefix+'/validated.zip')\n        client.upload_file(str(ROOT/'report.json'),bucket,prefix+'/report.json')", """        ref=upload_verified(client,prefix+'/validated.zip',ROOT/'validated.zip',int(os.environ['CLOUD_ARCHIVE_MAX_BYTES']))
        report=json.loads((ROOT/'report.json').read_text());report.update(versionId=ref['version'],size=ref['size'])
        (ROOT/'report.json').write_text(json.dumps(report),encoding='utf-8')
        upload_verified(client,prefix+'/report.json',ROOT/'report.json',16384)""")
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-imports.mjs';s=p.read_text()
 s=replace(s,'s.sourceSha256=uploaded.sha256;s.size=uploaded.size;', 'if(!uploaded.versionId)fail("Version-pinned upload evidence is required.");s.sourceVersionId=uploaded.versionId;s.sourceSha256=uploaded.sha256;s.size=uploaded.size;')
 s=replace(s,"IMPORT_SOURCE_KEY:s.sourceKey,IMPORT_SOURCE_SHA256:s.sourceSha256,", "IMPORT_SOURCE_KEY:s.sourceKey,IMPORT_SOURCE_SHA256:s.sourceSha256,IMPORT_SOURCE_VERSION:s.sourceVersionId,IMPORT_SOURCE_SIZE:String(s.size),")
 s=replace(s,"{name:'IMPORT_APPLY_SHA256',value:archiveSha}", "{name:'IMPORT_APPLY_SHA256',value:archiveSha},{name:'IMPORT_APPLY_VERSION',value:type==='apply'?s.report.versionId:s.rollbackVersionId},{name:'IMPORT_APPLY_SIZE',value:String(type==='apply'?s.report.size:s.rollbackSize)}")
 s=replace(s,'s.rollbackKey=metadata.key;s.rollbackSha=metadata.sha256;', 'if(!metadata.versionId)fail("Verified safety backup version missing");s.rollbackKey=metadata.key;s.rollbackSha=metadata.sha256;s.rollbackVersionId=metadata.versionId;s.rollbackSize=metadata.size;')
 p.write_text(s,encoding='utf-8',newline='\n')
 p=app/'project-backups.mjs';s=p.read_text();s=replace(s,"retention:'7 daily, 4 weekly, 3 monthly; manual backups 7 days'", "retention:'Versioned backups retained; removal requires separate administrator review'")
 s=replace(s,'const remote=await s3.get(entry.key);', 'if(!entry.versionId)fail("Backup lacks verified version evidence",409);\n    const remote=await s3.get(entry.key,{versionId:entry.versionId});')
 p.write_text(s,encoding='utf-8',newline='\n')

 s=replace(s,"if(remote.statusCode!==200){","if(remote.statusCode!==200||remote.headers?.['x-amz-version-id']!==entry.versionId||Number(remote.headers?.['content-length'])!==entry.size){");p.write_text(s,encoding='utf-8',newline='\n')
