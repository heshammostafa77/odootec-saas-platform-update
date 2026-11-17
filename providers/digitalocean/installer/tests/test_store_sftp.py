import base64,copy,json,sys,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import deployment_common as C
credentials=C.load('credentials');bootstrap=C.load('bootstrap');bundle=C.load('deployment_bundle');plan=C.load('install_plan')
read=lambda name:json.loads((ROOT/'examples'/name).read_text(encoding='utf-8-sig'))


class StoreAndSftpTests(unittest.TestCase):
    def setUp(self):self.c=read('digitalocean.config.json')

    def test_generated_store_and_gateway_credentials_are_valid_and_scoped(self):
        for kind in ['store-tenant','saas-report','managed-saas','sftp-token','store-mfa']:
            values=credentials.collect(kind,prompt=lambda *_:self.fail('generated, never prompted'),tty=True)
            credentials.validate_values(kind,values)
            plan_=credentials.prepare(self.c,kind,values=values)
            namespaces={p['metadata']['namespace'] for p in plan_.payloads_for_secure_transport()}
            self.assertEqual(namespaces,{self.c[k] for k in credentials.REPLICAS[kind]})
        self.assertEqual(len(base64.b64decode(credentials.collect('store-mfa',tty=True)['key'])),32)
        token=credentials.collect('managed-saas',tty=True);self.assertEqual(token['token'],token['HMLAB_MANAGED_API_TOKEN'])
        self.assertEqual(credentials.REPLICAS['sftp-token'],['platformNamespace','transferNamespace'])

    def test_bad_store_and_gateway_values_are_refused(self):
        for kind,values in [('managed-saas',{'token':'a'*40,'HMLAB_MANAGED_API_TOKEN':'b'*40}),('sftp-token',{'token':'short'}),
                            ('store-mfa',{'key':base64.b64encode(b'x'*16).decode()}),('store-tenant',{'STORE_TENANT_ACCESS_KEY':'short'}),
                            ('store-smtp',{'SMTP_URL':'ftp://relay.example.com','STORE_MAIL_FROM':'store@example.com'})]:
            with self.subTest(kind=kind),self.assertRaises(ValueError):credentials.validate_values(kind,values)
        credentials.validate_values('store-smtp',{'SMTP_URL':'smtps://relay.example.com:465','STORE_MAIL_FROM':'OdooTec <store@example.com>'})

    def test_bootstrap_creates_the_store_database_with_backups_and_its_namespaces(self):
        items=bootstrap.objects(self.c)
        names={(o['kind'],o['metadata']['name']) for o in items if o['kind']=='Namespace'}
        self.assertTrue({('Namespace',self.c['storeNamespace']),('Namespace',self.c['transferNamespace'])}<=names)
        store=next(o for o in items if o['kind']=='Cluster' and o['metadata']['name']==bootstrap.STORE_DATABASE)
        self.assertEqual(store['metadata']['namespace'],self.c['storeNamespace']);self.assertEqual(store['spec']['instances'],2)
        self.assertEqual(store['spec']['affinity']['podAntiAffinityType'],'required')
        objectstore=next(o for o in items if o['kind']=='ObjectStore' and o['metadata']['namespace']==self.c['storeNamespace'])
        self.assertTrue(objectstore['spec']['configuration']['destinationPath'].endswith('/store-postgres'))
        self.assertTrue(any(o['kind']=='ScheduledBackup' and o['spec']['cluster']['name']==bootstrap.STORE_DATABASE for o in items))
        gateway=next(o for o in items if o['kind']=='Gateway')
        self.assertIn(self.c['storeNamespace'],gateway['spec']['listeners'][1]['allowedRoutes']['namespaces']['selector']['matchExpressions'][0]['values'])

    def test_install_plan_references_every_store_and_gateway_secret(self):
        refs=next(s for s in plan.plan(self.c,read('installer.policy.json'))['steps'] if s['id']=='secrets')['secretReferences']
        kinds={r['kind'] for r in refs}
        self.assertTrue({'store-smtp','store-mfa','store-tenant','saas-report','managed-saas','sftp-token','sftp-host-key','sftp-tls','sftp-ca'}<=kinds)
        self.assertEqual({r['namespace'] for r in refs if r['kind']=='sftp-tls'},{self.c['transferNamespace']})

    def test_sftp_source_networks_must_be_listed_and_narrow(self):
        policy=read('deployment.policy.json')
        for cidrs in [[],['0.0.0.0/0'],['10.0.0.0/8']]:
            with self.subTest(cidrs=cidrs),self.assertRaises(ValueError):bundle.validate_policy({**copy.deepcopy(policy),'sftpSourceCIDRs':cidrs},self.c)


if __name__=='__main__':unittest.main()
