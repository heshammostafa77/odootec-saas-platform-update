"""Local Linux dependency smoke: no cloud credentials or service calls."""
import importlib.util,ssl,subprocess
import boto3,psycopg2
from botocore.config import Config
from botocore.stub import Stubber
c=Config(request_checksum_calculation='when_required',response_checksum_validation='when_required',retries={'total_max_attempts':1})
s3=boto3.client('s3',endpoint_url='https://s3.invalid',region_name='test-1',aws_access_key_id='synthetic',aws_secret_access_key='synthetic',config=c)
with Stubber(s3) as stub:
 stub.add_response('head_object',{'VersionId':'immutable-test-version','ContentLength':7},{'Bucket':'synthetic-bucket','Key':'test','VersionId':'immutable-test-version'})
 assert s3.head_object(Bucket='synthetic-bucket',Key='test',VersionId='immutable-test-version')['VersionId']=='immutable-test-version'
for tool in ['pg_dump','pg_restore','createdb','psql']:
 value=subprocess.check_output([tool,'--version'],text=True);assert '18.6' in value,value
assert ssl.create_default_context().get_ca_certs()
spec=importlib.util.spec_from_file_location('snapshot','/opt/snapshot/build_snapshot.py');m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
print('Linux worker: PG18.6 clients, Python, psycopg2, boto3 checksum/version APIs, CA trust and snapshot imports passed; no network/service test.')
