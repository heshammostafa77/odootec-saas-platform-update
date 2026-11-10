import hashlib,importlib.util,json,os,sys,tempfile,types,unittest
from pathlib import Path
from unittest.mock import patch
from test_build_snapshot import S3
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'workers'))
try:
 s=importlib.util.spec_from_file_location('manual_archive_checks',ROOT/'workers/manual_archive.py');M=importlib.util.module_from_spec(s);s.loader.exec_module(M)
finally:sys.path.pop(0)
class ManualArchiveTests(unittest.TestCase):
 def setUp(self):
  self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup);self.root=Path(self.temp.name);self.path=self.root/'backup.zip';self.path.write_bytes(b'ZIP synthetic attachments and sessions')
  self.client=S3();self.hooks=[];self.client.meta=types.SimpleNamespace(endpoint_url='https://new-storage.example',events=types.SimpleNamespace(register=lambda name,fn:self.hooks.append(fn)))
  context={'clusterUID':'cloud-cluster','stateUID':'state','databaseUID':'database','buildRecordUID':'record','buildId':'build-'+'a'*32,'revision':'b'*40,'environment':'new-project','kind':'rollback'}
  self.env={'BACKUP_ENDPOINT':'https://new-storage.example','BACKUP_BUCKET':'private-backups','BACKUP_REGION':'region-one','CLOUD_BACKUP_PREFIX':'platform/projects','CLOUD_MANUAL_CONTEXT':json.dumps(context)}
  self.patch=patch.dict(os.environ,self.env);self.patch.start();self.addCleanup(self.patch.stop)
 def test_exact_version_readback_and_download_ignore_changed_latest(self):
  ref=M.upload_verified(self.client,'unique/backup.zip',self.path,4096)
  self.client.put_object(Key=ref['key'],Body=b'changed latest')
  out=self.root/'restored.zip';M.download_verified(self.client,ref['key'],ref['version'],ref['size'],ref['sha256'],out,4096)
  self.assertEqual(out.read_bytes(),self.path.read_bytes());self.assertEqual(self.client.calls[-1][1]['VersionId'],ref['version'])
 def test_corrupt_upload_disabled_versioning_and_missing_version_stop(self):
  for mode in ['corrupt','suspended','missing']:
   with self.subTest(mode=mode):
    self.client=S3();self.client.meta=types.SimpleNamespace(endpoint_url='https://new-storage.example',events=types.SimpleNamespace(register=lambda *a:None))
    if mode=='corrupt':self.client.corrupt='backup.zip'
    if mode=='suspended':self.client.enabled=False
    if mode=='missing':self.client.version_missing=True
    with self.assertRaises(ValueError):M.upload_verified(self.client,'unique/backup.zip',self.path,4096)
 def test_origin_redirect_size_and_unpinned_download_are_refused(self):
  with self.assertRaises(ValueError):M.upload_verified(self.client,'unique/backup.zip',self.path,2)
  M.upload_verified(self.client,'unique/backup.zip',self.path,4096)
  with self.assertRaises(ValueError):self.hooks[0](types.SimpleNamespace(url='https://foreign.example/private'))
  with self.assertRaises(ValueError):M.download_verified(self.client,'unique/backup.zip','null',1,'a'*64,self.root/'out',4096)
  self.client.meta.endpoint_url='https://foreign.example'
  with self.assertRaises(ValueError):M.upload_verified(self.client,'other/backup.zip',self.path,4096)
