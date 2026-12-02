"""Full, transaction-consistent Odoo SQL ZIP backups to a private S3 prefix."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import zipfile
from datetime import datetime, timezone, timedelta


def retained_automatic(records):
    """GFS: seven daily points, four earlier weekly points, three earlier monthly points."""
    ordered = sorted(records, key=lambda x: x['createdAt'], reverse=True)
    keep, seen = set(), set()
    for record in ordered:
        day = record['createdAt'][:10]
        if day not in seen and len(seen) < 7:
            seen.add(day); keep.add(record['id'])
    cutoff = min(seen, default='9999')
    weeks = set()
    for record in ordered:
        if record['createdAt'][:10] >= cutoff:
            continue
        date = datetime.fromisoformat(record['createdAt'].replace('Z', '+00:00'))
        week = date.isocalendar()[:2]
        if week not in weeks and len(weeks) < 4:
            weeks.add(week); keep.add(record['id'])
    weekly = [r['createdAt'][:10] for r in ordered if r['id'] in keep]
    cutoff = min(weekly, default='9999')
    months = set()
    for record in ordered:
        if record['createdAt'][:10] >= cutoff:
            continue
        month = record['createdAt'][:7]
        if month not in months and len(months) < 3:
            months.add(month); keep.add(record['id'])
    return keep


def expired_backups(records, now):
    # One policy for every project, SaaS tenants included: GFS for automatic backups,
    # 7 days for manual, rollback, update and import (safety before a database import) backups;
    # Final backups are never pruned here.
    # 90 days for branch-change backups (Before Production branch change, docs/PRODUCTION-BRANCH-CHANGE.md) and
    # upgrade backups (Before upgrade, the final backup of a Production upgrade, production-upgrade.mjs).
    cutoff = now - timedelta(days=7)
    long_cutoff = now - timedelta(days=90)
    keep = retained_automatic([r for r in records if r.get('type') == 'automatic'])
    for record in records:
        kind = record.get('type')
        if kind not in ('automatic', 'manual', 'rollback', 'update', 'import', 'branch-change', 'upgrade'):
            continue
        if kind == 'automatic':
            if record['id'] not in keep:
                yield record
        elif datetime.fromisoformat(record['createdAt'].replace('Z', '+00:00')) < (long_cutoff if kind in ('branch-change', 'upgrade') else cutoff):
            yield record


def main():
    import boto3
    from botocore.config import Config
    import psycopg2
    root = Path('/work'); root.mkdir(exist_ok=True)
    project, backup_id = os.environ['BACKUP_PROJECT'], os.environ['BACKUP_JOB_NAME']
    prefix = os.environ['BACKUP_PREFIX'].strip('/') + '/' + project + '/'
    bucket = os.environ['BACKUP_BUCKET']
    s3 = boto3.client('s3', endpoint_url=os.environ['BACKUP_ENDPOINT'], region_name=os.environ.get('BACKUP_REGION', 'us-east-1'),
                      aws_access_key_id=os.environ['ACCESS_KEY_ID'], aws_secret_access_key=os.environ['ACCESS_SECRET_KEY'],
                      verify='/cert/ca.crt' if Path('/cert/ca.crt').exists() else True,
                      config=Config(signature_version='s3v4', s3={'addressing_style': 'path'}, connect_timeout=15, read_timeout=120, retries={'max_attempts': 4}))
    connection = psycopg2.connect(connect_timeout=15)
    connection.autocommit = True
    with connection.cursor() as cursor:
        cursor.execute('SELECT pg_advisory_lock_shared(704821914241)')
    connection.set_session(autocommit=False, isolation_level='REPEATABLE READ', readonly=True)
    with connection.cursor() as cursor:
        cursor.execute('SELECT pg_export_snapshot(), current_database(), version()')
        snapshot, database, pg_version = cursor.fetchone()
        cursor.execute('SELECT count(*) FROM ir_attachment WHERE store_fname IS NOT NULL')
        if cursor.fetchone()[0]:
            raise ValueError('File-backed attachments exist. Migrate the original filestore to PostgreSQL before taking a full backup.')
        cursor.execute("SELECT value FROM ir_config_parameter WHERE key='ir_attachment.location'")
        if cursor.fetchone() != ('db',):
            raise ValueError('PostgreSQL attachment storage is not enabled')
        cursor.execute("SELECT name,latest_version FROM ir_module_module WHERE state='installed' ORDER BY name")
        modules = dict(cursor.fetchall())
        cursor.execute('SELECT count(*),coalesce(sum(octet_length(db_datas)),0) FROM ir_attachment WHERE db_datas IS NOT NULL')
        attachment_count, attachment_bytes = cursor.fetchone()
        cursor.execute("SELECT value FROM ir_config_parameter WHERE key='hmlab.deployed_revision'")
        revision = cursor.fetchone()
        created = datetime.now(timezone.utc).isoformat().replace('+00:00', 'Z')
        record = {'id': backup_id, 'project': project, 'database': database, 'branch': os.environ['BACKUP_BRANCH'],
                  'version': os.environ['ODOO_VERSION'], 'revision': revision[0] if revision else os.environ.get('BACKUP_REVISION', ''),
                  'createdAt': created, 'type': os.environ.get('BACKUP_TYPE', 'automatic'),
                  'comment': os.environ.get('BACKUP_COMMENT', ''), 'attachmentCount': attachment_count,
                  'attachmentBytes': attachment_bytes, 'storage': 'postgresql', 'format': 'odoo-sql-zip'}
        if os.environ.get('BACKUP_CREATED_BY'):
            record['createdBy'] = os.environ['BACKUP_CREATED_BY']
        if os.environ.get('BACKUP_RECORD_UID'):
            record['recordUid'] = os.environ['BACKUP_RECORD_UID']
        if record['type'] == 'final':
            record['databaseUid'] = os.environ['BACKUP_DATABASE_UID']
        print('Exporting transaction-consistent database snapshot',flush=True)
        subprocess.run(['pg_dump', '--no-owner', '--no-acl', '--snapshot='+snapshot, '--file=/work/dump.sql'], check=True)
    connection.rollback(); connection.close()
    manifest = {'odoo_dump': '1', 'db_name': database, 'version': record['version'], 'major_version': record['version'],
                'pg_version': pg_version, 'modules': modules, 'hmlab': record}
    archive = root/'backup.zip'
    with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=6, allowZip64=True) as output:
        output.write(root/'dump.sql', 'dump.sql')
        output.writestr('manifest.json', json.dumps(manifest, indent=2))
    if record['type'] == 'final':
        with zipfile.ZipFile(archive) as saved:
            if set(saved.namelist()) != {'dump.sql', 'manifest.json'} or saved.testzip() is not None:
                raise ValueError('Final backup ZIP integrity check failed')
    digest = hashlib.sha256()
    with archive.open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024), b''): digest.update(block)
    record.update(size=archive.stat().st_size, sha256=digest.hexdigest(), key=prefix+backup_id+'.zip')
    # Publish metadata only after the archive upload succeeds. Incomplete backups are never downloadable.
    print('Uploading full backup ZIP to private storage',flush=True)
    s3.upload_file(str(archive), bucket, record['key'], ExtraArgs={'ContentType': 'application/zip'})
    s3.put_object(Bucket=bucket, Key=prefix+backup_id+'.json', Body=json.dumps(record).encode(), ContentType='application/json')
    print('BACKUP_COMPLETED:'+json.dumps(record), flush=True)
    if record['type'] == 'final':
        return
    # Retention is restricted to this application's per-project prefix, never the Barman archive.
    records = []
    for page in s3.get_paginator('list_objects_v2').paginate(Bucket=bucket, Prefix=prefix):
        for item in page.get('Contents', []):
            if item['Key'].endswith('.json'):
                try:
                    value = json.loads(s3.get_object(Bucket=bucket, Key=item['Key'])['Body'].read())
                    if (value.get('project') == project and
                            item['Key'] == prefix+value['id']+'.json' and value.get('key') == prefix+value['id']+'.zip'):
                        records.append(value)
                except (ValueError, KeyError): continue
    for old in expired_backups(records, datetime.now(timezone.utc)):
        if old['id'] != backup_id:
            s3.delete_objects(Bucket=bucket, Delete={'Objects':[{'Key':old['key']},{'Key':prefix+old['id']+'.json'}]})


if __name__ == '__main__':
    main()
