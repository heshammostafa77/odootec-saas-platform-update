import importlib.util,json,stat,tempfile,unittest,zipfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('import_worker',Path(__file__).parents[1]/'chart/app/import-worker.py');worker=importlib.util.module_from_spec(spec);spec.loader.exec_module(worker)
class ImportZipTests(unittest.TestCase):
    def archive(self,root,extra=None,version='20.0'):
        p=root/'source.zip'
        with zipfile.ZipFile(p,'w') as z:
            z.writestr('manifest.json',json.dumps({'major_version':version}));z.writestr('dump.sql','SELECT 1;')
            for name,value in (extra or {}).items():z.writestr(name,value)
        return p
    def test_valid_backup_and_filestore(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);name='ab/'+'a'*40
            archive=self.archive(root,{'filestore/'+name:b'bytes','filestore/checklist/'+name:b''})
            worker.extract_zip(archive,root,'20.0',10000)
            filestore=root/'data/filestore/odoo'
            self.assertEqual((filestore/name).read_bytes(),b'bytes')
            self.assertFalse((filestore/'checklist').exists())

    def test_reject_nonempty_or_nonstandard_checklist_entries(self):
        for name,contents in [('ab/'+'a'*40,b'not empty'),('arbitrary',b'')]:
            with self.subTest(name=name),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                with self.assertRaisesRegex(ValueError,'Unsupported filestore path'):
                    worker.extract_zip(self.archive(root,{'filestore/checklist/'+name:contents}),root,'20.0',10000)
    def test_reject_traversal_wrong_version_and_expansion(self):
        for extra,version,limit in [({'../outside':b'x'},'20.0',10000),({},'19.0',10000),({},'20.0',1),({'filestore/arbitrary':b'x'},'20.0',10000)]:
            with self.subTest(extra=extra,version=version,limit=limit),tempfile.TemporaryDirectory() as d:
                root=Path(d)
                with self.assertRaises(ValueError):worker.extract_zip(self.archive(root,extra,version),root,'20.0',limit)
    def test_client_shell_command_remains_restricted(self):
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/'source.sql';target=Path(d)/'restricted.sql'
            source.write_text('\\restrict predictable\n\\! touch /tmp/unsafe\n\\unrestrict predictable\nSELECT 1;')
            worker.restricted_sql(source,target);text=target.read_text();key=text.splitlines()[0].split()[1]
            self.assertNotEqual(key,'predictable');self.assertNotIn('predictable',text);self.assertIn('\\! touch',text);self.assertTrue(text.endswith('\\unrestrict '+key+'\n'))
    def test_odoo_shell_uses_target_not_validation_database(self):
        from unittest.mock import patch
        with patch.dict('os.environ',{'HOST':'target-db-rw','PASSWORD':'target-password','PGHOST':'127.0.0.1','PGPASSWORD':'unused-local-trust','IMPORT_ADDONS_PATH':'/addons'},clear=True),patch.object(worker.subprocess,'run') as run:
            worker.odoo_script('pass')
            self.assertEqual(worker.os.environ['PGHOST'],'target-db-rw')
            self.assertEqual(worker.os.environ['PGPASSWORD'],'target-password')
            self.assertIn('--no-http',run.call_args.args[0])
