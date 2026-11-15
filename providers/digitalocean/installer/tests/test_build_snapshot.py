import copy
import hashlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import types
import unittest
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[1]
spec=importlib.util.spec_from_file_location('build_snapshot_worker',ROOT/'workers/build_snapshot.py')
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)


class S3:
    def __init__(self):
        self.objects={};self.calls=[];self.serial=0;self.enabled=True;self.corrupt=None;self.version_missing=False;self.multipart={};self.fail_part=False;self.lose_complete=False
    def get_bucket_versioning(self,**kw):
        self.calls.append(('versioning',kw));return {'Status':'Enabled' if self.enabled else 'Suspended'}
    def put_object(self,**kw):
        key=kw['Key'];body=kw['Body'];data=body.read() if hasattr(body,'read') else body;self.serial+=1
        version='version-'+str(self.serial);self.objects[(key,version)]=data;self.calls.append(('put',key))
        return {'VersionId':None if self.version_missing else version}
    def get_object(self,**kw):
        self.calls.append(('get',kw));data=self.objects[(kw['Key'],kw['VersionId'])]
        if self.corrupt and self.corrupt in kw['Key']:
            data=data[:-1]+bytes([data[-1]^1])
        return {'VersionId':kw['VersionId'],'ContentLength':len(data),'Body':io.BytesIO(data)}
    def create_multipart_upload(self,**kw):
        self.calls.append(('multipart',kw['Key']));self.multipart['upload']={};return {'UploadId':'upload'}
    def upload_part(self,**kw):
        if self.fail_part and kw['PartNumber']==2:raise RuntimeError('upload interrupted')
        self.multipart[kw['UploadId']][kw['PartNumber']]=kw['Body'];return {'ETag':'opaque-'+str(kw['PartNumber'])}
    def complete_multipart_upload(self,**kw):
        body=b''.join(self.multipart.pop(kw['UploadId']).values());result=self.put_object(Key=kw['Key'],Body=body)
        if self.lose_complete:raise RuntimeError('completion response lost')
        return result
    def abort_multipart_upload(self,**kw):
        self.calls.append(('abort',kw['Key']));self.multipart.pop(kw['UploadId'],None)


class PG:
    def __init__(self):self.calls=[]
    def dump(self,path,budget):
        self.calls.append(('dump',budget));path.write_bytes(b'PGDMP'+b'attachment-and-session-canary\x00'*32);return 18
    def restore(self,path,major,check=False):self.calls.append(('restore',path.read_bytes(),major,check))


class SnapshotTests(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.root=Path(self.temp.name);self.addCleanup(self.temp.cleanup)
        self.store={'endpoint':'https://s3.example.com','bucket':'snapshot-tests','region':'region-one','prefix':'platform/builds','trustRef':'system'}
        self.context={'clusterUID':'cluster-one','stateUID':'state-one','databaseUID':'database-one','buildRecordUID':'record-one',
                      'buildId':'build-'+'a'*32,'revision':'b'*40,'environment':'example','kind':'rollback'}
        self.s3=S3();self.pg=PG();self.budget=128*m.CHUNK;self.maximum=64*m.CHUNK
    def capture(self,ca='system'):
        return m.run('capture-rollback',self.store,self.context,self.s3,self.pg,self.root,self.budget,self.maximum,ca)
    def restore(self,receipt,ca='system'):
        return m.run('restore-rollback',self.store,self.context,self.s3,self.pg,self.root,self.budget,self.maximum,ca,receipt)
    def test_capture_publishes_only_after_versioned_archive_and_manifest_readback(self):
        receipt=self.capture();self.assertTrue(receipt['verified']);self.assertLessEqual(len(m.canonical(receipt)),3800)
        puts=[x for x in self.s3.calls if x[0]=='put'];self.assertEqual(len(puts),2)
        self.assertTrue(puts[0][1].endswith('database.dump'));self.assertTrue(puts[1][1].endswith('complete.json'))
        self.assertEqual(len([x for x in self.s3.calls if x[0]=='get']),2)
        self.restore(receipt);self.assertIn(b'attachment-and-session-canary',self.pg.calls[-1][1]);self.assertEqual(self.pg.calls[-1][2],18)
    def test_versioning_required_before_dump_and_missing_version_never_publishes_completion(self):
        self.s3.enabled=False
        with self.assertRaises(ValueError):self.capture()
        self.assertEqual(self.pg.calls,[])
        self.s3.enabled=True;self.s3.version_missing=True
        with self.assertRaises((ValueError,KeyError)):self.capture()
        self.assertFalse(any(key.endswith('complete.json') for key,_ in self.s3.objects))
    def test_corrupt_archive_or_completion_prevents_success(self):
        for suffix in ['database.dump','complete.json']:
            with self.subTest(suffix=suffix):
                self.s3=S3();self.s3.corrupt=suffix
                with self.assertRaises(ValueError):self.capture()
    def test_restore_reads_pinned_version_even_when_latest_is_replaced(self):
        receipt=self.capture();manifest=json.loads(self.s3.objects[(receipt['completion']['key'],receipt['completion']['version'])])
        self.s3.put_object(Key=manifest['archive']['key'],Body=b'malicious-latest')
        self.restore(receipt);self.assertTrue(self.pg.calls[-1][1].startswith(b'PGDMP'))
        self.assertEqual([x for x in self.s3.calls if x[0]=='get'][-1][1]['VersionId'],manifest['archive']['version'])
    def test_context_endpoint_or_trust_change_stops_before_restore(self):
        receipt=self.capture(ca='c'*64)
        for edit in [lambda r:r['context'].update(databaseUID='other'),lambda r:r['store'].update(endpoint='https://other.example.com'),lambda r:r.update(verified=False)]:
            changed=copy.deepcopy(receipt);edit(changed)
            with self.assertRaises(ValueError):self.restore(changed,ca='c'*64)
        with self.assertRaises(ValueError):self.restore(receipt,ca='d'*64)
        self.assertFalse(any(c[0]=='restore' for c in self.pg.calls))
    def test_corrupt_or_oversize_download_never_calls_database_restore(self):
        receipt=self.capture();self.s3.corrupt='database.dump'
        with self.assertRaises(ValueError):self.restore(receipt)
        self.assertFalse(any(c[0]=='restore' for c in self.pg.calls))
        self.s3.corrupt=None
        with self.assertRaises(ValueError):m.run('restore-rollback',self.store,self.context,self.s3,self.pg,self.root,self.budget,1,receipt=receipt)
    def test_endpoint_and_prefix_cannot_escape_configured_origin(self):
        for endpoint in ['http://store.example.com','https://store.example.com/path','https://store.example.com?token=x','https://store.example.com/']:
            changed={**self.store,'endpoint':endpoint}
            with self.assertRaises(ValueError):m.validate_store(changed)
        m.enforce_origin(types.SimpleNamespace(url='https://s3.example.com/snapshot-tests/key?versionId=pinned'),self.store)
        with self.assertRaises(ValueError):m.enforce_origin(types.SimpleNamespace(url='https://redirect.example.com/key'),self.store)
        with self.assertRaises(ValueError):m.validate_store({**self.store,'prefix':'platform/../other'})
    def test_completion_prefix_is_bound_to_build_record_uid(self):
        receipt=self.capture();receipt['completion']['key']=receipt['completion']['key'].replace('/record-one/','/record-other/')
        with self.assertRaises(ValueError):self.restore(receipt)
        self.assertFalse(any(c[0]=='restore' for c in self.pg.calls))
    def test_multipart_success_abort_and_ambiguous_completion_never_delete_versions(self):
        for scenario in ['success','part-failure','lost-completion']:
            with self.subTest(scenario=scenario),patch.object(m,'PART',128):
                self.s3=S3();self.s3.fail_part=scenario=='part-failure';self.s3.lose_complete=scenario=='lost-completion'
                if scenario=='success':
                    self.capture();self.assertTrue(any(c[0]=='multipart' for c in self.s3.calls))
                else:
                    with self.assertRaises(RuntimeError):self.capture()
                    self.assertTrue(any(c[0]=='abort' for c in self.s3.calls))
                    self.assertFalse(any(key.endswith('complete.json') for key,_ in self.s3.objects))
    def test_retry_uses_new_keys_and_preserves_earlier_verified_versions(self):
        first=self.capture();old=dict(self.s3.objects);second=self.capture()
        self.assertNotEqual(first['completion']['key'],second['completion']['key'])
        self.assertTrue(all(self.s3.objects[key]==data for key,data in old.items()))
    def test_existing_scratch_files_are_never_removed_to_make_capture_fit(self):
        p=self.root/'existing-recovery.dump';p.write_bytes(b'keep')
        with self.assertRaises(ValueError):m.run('capture-rollback',self.store,self.context,self.s3,self.pg,self.root,64*m.CHUNK,64*m.CHUNK)
        self.assertEqual(p.read_bytes(),b'keep')


class PostgresGuardTests(unittest.TestCase):
    def test_database_adapter_always_acquires_the_existing_shared_operation_lock_id(self):
        calls=[]
        class Connection:
            def cursor(self):return types.SimpleNamespace(execute=lambda *args:calls.append(args))
            def close(self):calls.append(('close',))
        conn=Connection()
        with patch.dict('sys.modules',{'psycopg2':types.SimpleNamespace(connect=lambda **kw:conn)}):
            pg=m.Postgres();self.assertIn(('SELECT pg_advisory_lock(%s)',(704821914241,)),calls);pg.close()
            self.assertEqual(calls[-1],('close',))
    def test_file_backed_attachment_stops_dump_with_lock_and_storage_guard_intact(self):
        class Cursor:
            def execute(self,q,*args):self.q=q
            def fetchone(self):
                if 'pg_export_snapshot' in self.q:return ('snapshot',1024)
                if 'to_regclass' in self.q:return ('ir_attachment','ir_config_parameter','hmlab_http_session')
                if 'count(*)' in self.q:return (1,)
                raise AssertionError(self.q)
        class Connection:
            def cursor(self):return Cursor()
            def set_session(self,**kw):pass
        pg=m.Postgres.__new__(m.Postgres);pg.c=Connection();pg.fresh=False;pg.major=lambda:18;pg.client_major=lambda tool:18
        with tempfile.TemporaryDirectory() as d,patch.object(m.subprocess,'run') as run:
            with self.assertRaisesRegex(ValueError,'File-backed'):pg.dump(Path(d)/'dump',128*m.CHUNK)
            run.assert_not_called()
    def test_restore_validates_archive_toc_and_version_before_schema_drop(self):
        class Cursor:
            def execute(self,q):raise AssertionError('Database changed before archive validation: '+q)
        class Connection:
            def cursor(self):return Cursor()
        pg=m.Postgres.__new__(m.Postgres);pg.c=Connection();pg.major=lambda:18;pg.client_major=lambda tool:18
        with tempfile.TemporaryDirectory() as d,patch.object(m.subprocess,'run',side_effect=RuntimeError('invalid TOC')):
            archive=Path(d)/'dump';archive.write_bytes(b'bad')
            with self.assertRaisesRegex(RuntimeError,'invalid TOC'):pg.restore(archive,18)
        pg.client_major=lambda tool:17
        with self.assertRaisesRegex(ValueError,'major'):pg.restore(Path('unused'),18)
