#!/usr/bin/env python3
"""Show, then (with --delete) remove the leftover RustFS test bucket hmlab-objectlock-test-compliance.

Reads the admin key from RUSTFS_ADMIN_ACCESS_KEY_ID / RUSTFS_ADMIN_SECRET_ACCESS_KEY (set with read -rs)
and the public CA from kube-system/hmlab-rustfs. Never prints keys. Touches only this one bucket and
refuses while any version is still under retention.
"""
import base64, datetime, os, subprocess, sys, tempfile
import boto3
from botocore.config import Config

BUCKET = 'hmlab-objectlock-test-compliance'
delete = sys.argv[1:] == ['--delete']
if sys.argv[1:] not in ([], ['--delete']):
    sys.exit('usage: delete_objectlock_test_bucket.py [--delete]')

ca = subprocess.check_output(
    ['kubectl', '-n', 'kube-system', 'get', 'secret', 'hmlab-rustfs', '-o', 'jsonpath={.data.ca\\.crt}'], text=True)
with tempfile.NamedTemporaryFile('wb', suffix='.crt', delete=False) as f:
    f.write(base64.b64decode(ca))
s3 = boto3.client('s3', endpoint_url='https://10.0.0.54:9000', region_name='us-east-1', verify=f.name,
                  aws_access_key_id=os.environ['RUSTFS_ADMIN_ACCESS_KEY_ID'],
                  aws_secret_access_key=os.environ['RUSTFS_ADMIN_SECRET_ACCESS_KEY'],
                  config=Config(s3={'addressing_style': 'path'}))
try:
    names = [b['Name'] for b in s3.list_buckets()['Buckets']]
    print('buckets:', ', '.join(names))
    if BUCKET not in names:
        sys.exit(f'{BUCKET} does not exist; nothing to do.')
    listing = s3.list_object_versions(Bucket=BUCKET)
    entries = [(v['Key'], v['VersionId'], v.get('Size', 0), 'version') for v in listing.get('Versions', [])]
    entries += [(m['Key'], m['VersionId'], 0, 'delete marker') for m in listing.get('DeleteMarkers', [])]
    now = datetime.datetime.now(datetime.timezone.utc)
    locked = []
    for key, vid, size, kind in entries:
        until = None
        if kind == 'version':
            try:
                until = s3.get_object_retention(Bucket=BUCKET, Key=key, VersionId=vid)['Retention']['RetainUntilDate']
            except s3.exceptions.ClientError:
                pass
        print(f'  {kind}: {key} ({size} bytes) version {vid} retain-until {until}')
        if until and until > now:
            locked.append(key)
    if len(entries) > 5 or any(size > 1024 for _, _, size, _ in entries):
        sys.exit('Unexpected contents (more than a tiny probe); stopping without deleting.')
    if locked:
        sys.exit(f'Still under retention: {locked}; stopping without deleting.')
    if not delete:
        print('Dry run. Re-run with --delete to remove these versions and the bucket.')
        sys.exit(0)
    for key, vid, _, kind in entries:
        s3.delete_object(Bucket=BUCKET, Key=key, VersionId=vid)
        print(f'deleted {kind} {key} {vid}')
    s3.delete_bucket(Bucket=BUCKET)
    print('deleted bucket', BUCKET)
    print('buckets now:', ', '.join(b['Name'] for b in s3.list_buckets()['Buckets']))
finally:
    os.unlink(f.name)
