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
    def test_upgrade_result_member_is_extracted_alone(self):
        import io,tarfile
        def pack(root,items):
            path=root/'upgrade.tar.gz'
            with tarfile.open(path,'w:gz') as tar:
                for name,data,kind in items:
                    info=tarfile.TarInfo(name);info.type=kind;info.size=len(data) if kind==tarfile.REGTYPE else 0
                    if kind==tarfile.SYMTYPE:info.linkname='/etc/passwd'
                    tar.addfile(info,io.BytesIO(data) if kind==tarfile.REGTYPE else None)
            return path
        with tempfile.TemporaryDirectory() as d:
            root=Path(d)
            archive=pack(root,[('upgrade.log',b'log',tarfile.REGTYPE),('upgraded.zip',b'zipdata',tarfile.REGTYPE),('filestore/x',b'f',tarfile.REGTYPE)])
            worker.extract_member(archive,'upgraded.zip',root/'source.zip',1000)
            self.assertEqual((root/'source.zip').read_bytes(),b'zipdata')
            self.assertFalse((root/'upgrade.log').exists())
            for items,member,pattern in [([('upgraded.zip',b'',tarfile.SYMTYPE)],'upgraded.zip','no upgraded dump'),
                                         ([('other.zip',b'x',tarfile.REGTYPE)],'upgraded.zip','no upgraded dump'),
                                         ([('upgraded.zip',b'x'*20,tarfile.REGTYPE)],'upgraded.zip','size limit'),
                                         ([('upgraded.zip',b'x',tarfile.REGTYPE)],'../upgraded.zip','Invalid')]:
                with self.subTest(member=member,pattern=pattern):
                    with self.assertRaisesRegex(ValueError,pattern):worker.extract_member(pack(root,items),member,root/'out.zip',10)
    def test_zip_may_lack_manifest_but_not_the_dump(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);p=root/'source.zip'
            with zipfile.ZipFile(p,'w') as z:z.writestr('dump.sql','SELECT 1;')
            self.assertEqual(worker.extract_zip(p,root,'19.0',10000,upgraded=True),{})
            self.assertEqual((root/'dump.sql').read_text(),'SELECT 1;')
            # Odoo.sh downloads have no manifest.json either.
            self.assertEqual(worker.extract_zip(p,root,'19.0',10000),{})
            with zipfile.ZipFile(p,'w') as z:z.writestr('db.dump','x');z.writestr('filestore/ab/'+'a'*40,'f')
            with self.assertRaisesRegex(ValueError,'containing dump.sql; this ZIP holds: db.dump, filestore'):worker.extract_zip(p,root,'19.0',10000,upgraded=True)
            with zipfile.ZipFile(p,'w') as z:z.writestr('dump.sql','x');z.writestr('manifest.json',json.dumps({'version':'18.0'}))
            with self.assertRaisesRegex(ValueError,'does not match'):worker.extract_zip(p,root,'19.0',10000,upgraded=True)
    def test_extension_comments_are_skipped_only_outside_table_data(self):
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/'source.sql';target=Path(d)/'restricted.sql'
            comment="COMMENT ON EXTENSION vector IS 'x';\n"
            source.write_text(comment+'COPY public.t (n) FROM stdin;\n'+comment+'\\.\n'+comment+'SELECT 1;\n')
            worker.restricted_sql(source,target,skip_extension_comments=True)
            self.assertEqual(target.read_text().count(comment),1)
            worker.restricted_sql(source,target)
            self.assertEqual(target.read_text().count(comment),3)
    def test_client_shell_command_remains_restricted(self):
        with tempfile.TemporaryDirectory() as d:
            source=Path(d)/'source.sql';target=Path(d)/'restricted.sql'
            source.write_text('\\restrict predictable\n\\! touch /tmp/unsafe\n\\unrestrict predictable\nSELECT 1;')
            worker.restricted_sql(source,target);text=target.read_text();key=text.splitlines()[0].split()[1]
            self.assertNotEqual(key,'predictable');self.assertNotIn('predictable',text);self.assertIn('\\! touch',text);self.assertTrue(text.endswith('\\unrestrict '+key+'\n'))
    def test_only_modules_imported_into_the_database_may_lack_code(self):
        class Modules(list):
            _fields={'imported'}
            def filtered(self,name):return Modules(m for m in self if m[name])
            def browse(self):return Modules()
            def mapped(self,name):return [m[name] for m in self]
            def __sub__(self,other):return Modules(m for m in self if m not in other)
        class WithoutField(Modules):_fields=set()
        studio={'name':'studio_customization','imported':True};base={'name':'base','imported':False};lost={'name':'lost','imported':False}
        app=Path(__file__).parents[1]/'chart/app'
        for file in ['import-worker.py','import-worker-10.py']:
            source=(app/file).read_text();start=source.index('in_database')
            check=source[start:source.index('\nbase',start)]
            run=lambda modules:exec(check,{'installed':modules,'get_modules':lambda:['base']})
            with self.subTest(file=file):
                run(Modules([base,studio]))
                with self.assertRaisesRegex(ValueError,'missing: lost$'):run(Modules([base,studio,lost]))
                with self.assertRaisesRegex(ValueError,'missing: lost$'):run(WithoutField([base,lost]))
    def test_attachments_move_to_the_database_one_row_at_a_time(self):
        import hashlib,os,re
        source=worker.PREPARE;start=source.index("env.cr.execute('SELECT id,store_fname");loop=source[start:source.index('env.invalidate_all()',start)]
        def run(rows,files):
            with tempfile.TemporaryDirectory() as d:
                for name,content in files.items():
                    path=Path(d)/name;path.parent.mkdir(parents=True,exist_ok=True);path.write_bytes(content)
                class Cursor:
                    updates=[]
                    def execute(self,query,params=None):
                        if params:Cursor.updates.append(params)
                    def fetchall(self):return rows
                env=type('Env',(),{'cr':Cursor()})()
                exec(loop.replace("Path('/work/data/filestore/odoo')","Path(root)"),{'env':env,'re':re,'hashlib':hashlib,'Path':Path,'Binary':bytes,'root':d})
                return Cursor.updates
        digest=hashlib.sha1(b'pdf').hexdigest();name=digest[:2]+'/'+digest
        empty=hashlib.sha1(b'').hexdigest();blank=empty[:2]+'/'+empty
        self.assertEqual(run([(1,name,digest),(2,blank,None)],{name:b'pdf',blank:b''}),[(b'pdf',digest,3,1),(None,empty,0,2)])
        with self.assertRaisesRegex(ValueError,'checksum differs: 1'):run([(1,name,digest)],{name:b'other'})
        with self.assertRaisesRegex(ValueError,'missing filestore attachment 1'):run([(1,name,digest)],{})
    def test_odoo_shell_uses_target_not_validation_database(self):
        from unittest.mock import patch
        with patch.dict('os.environ',{'HOST':'target-db-rw','PASSWORD':'target-password','PGHOST':'127.0.0.1','PGPASSWORD':'unused-local-trust','IMPORT_ADDONS_PATH':'/addons'},clear=True),patch.object(worker.subprocess,'run') as run:
            worker.odoo_script('pass')
            self.assertEqual(worker.os.environ['PGHOST'],'target-db-rw')
            self.assertEqual(worker.os.environ['PGPASSWORD'],'target-password')
            self.assertIn('--no-http',run.call_args.args[0])
