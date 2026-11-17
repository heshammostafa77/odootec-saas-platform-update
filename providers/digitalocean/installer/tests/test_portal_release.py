import json,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'scripts'))
import deployment_common as C
R=C.load('portal_release')


def bundle():
    read=lambda p:json.loads((ROOT/p).read_text(encoding='utf-8-sig'))
    c,i,p,d=[read('examples/'+n) for n in ['digitalocean.config.json','installer.policy.json','portal.policy.json','deployment.policy.json']]
    operator={'kind':'Deployment','metadata':{'namespace':c['platformNamespace'],'name':'cnpg-operator'}}
    return {'config':c,'installerPolicy':i,'deploymentPolicy':d,'descriptor':C.load('portal_config').compile_config(c,i,p),'bundleSHA256':'a'*64,
            'bootstrapPlan':{'steps':[{'id':'cloudnative-pg','objects':[operator]}]}}


class FakeHelm:
    def __init__(self):self.calls=[];self.manifest=b'kind: ConfigMap\n'
    def __call__(self,args,**kw):
        self.calls.append(args)
        return self.manifest if args[1]=='template' else b''


class PortalReleaseTests(unittest.TestCase):
    def setUp(self):
        self.ui=tempfile.TemporaryDirectory();runtime=Path(self.ui.name)/'runtime';runtime.mkdir();(runtime/'server.mjs').write_text('ok')
        self.charts=dict(R.CHARTS);R.CHARTS['ui']=Path(self.ui.name)
    def tearDown(self):R.CHARTS.update(self.charts);self.ui.cleanup()

    def test_values_point_the_shared_charts_at_the_installation(self):
        b=bundle();c=b['config'];v=R.overrides(b)
        portal=v['portal'];provisioning=portal['github']['provisioning']
        self.assertEqual(portal['gateway']['name'],c['installation']+'-gateway');self.assertEqual(portal['gateway']['namespace'],c['platformNamespace'])
        self.assertEqual(portal['terminal']['configMap'],v['terminal']['name']);self.assertEqual(portal['image'],b['deploymentPolicy']['portalImage'])
        self.assertEqual(provisioning['storage'],{'mode':'csi'});self.assertEqual(provisioning['buildBackups'],{'target':'objectStore'})
        self.assertEqual(provisioning['existingSecret'],c['secretRefs']['connect']);self.assertEqual(provisioning['namespace'],c['projectsNamespace'])
        self.assertEqual(portal['github']['installationId'],b['descriptor']['config']['installationId'])
        self.assertNotIn('password',json.dumps(v).lower())
        # Store and SFTP gateway: wired to the portal, the bootstrap's operator and their Secrets.
        store,sftp=v['store'],v['sftp']
        self.assertEqual(store['hmlabApi']['managedUrl'],'http://'+c['installation']+'-internal.'+c['platformNamespace']+'.svc:8081')
        self.assertEqual(portal['saasStoreReportUrl'],'http://odootec-store-internal.'+c['storeNamespace']+'.svc:4174')
        self.assertEqual(store['networkPolicy']['database']['operatorNamespace'],c['platformNamespace'])
        self.assertEqual(provisioning['stagingCapacity']['operatorDeployment'],'cnpg-operator')
        self.assertEqual(provisioning['backups']['sftp']['apiUrl'],'https://'+c['installation']+'-sftp.'+c['transferNamespace']+'.svc:9443')
        self.assertEqual(sftp['sourceCIDRs'],b['deploymentPolicy']['sftpSourceCIDRs']);self.assertTrue(sftp['requireClientIPs'])
        self.assertEqual(sftp['tokenSecret'],provisioning['backups']['sftp']['tokenSecret'])
        self.assertEqual(store['image'],b['deploymentPolicy']['storeImage'])

    def test_plan_and_install_bind_the_reviewed_render(self):
        b=bundle();helm=FakeHelm()
        with tempfile.TemporaryDirectory() as t:
            plan=R.plan(b,Path(t)/'plan',runner=helm,revision='r'*40)
            self.assertEqual([x['id'] for x in plan['releases']],['terminal','portal','store','sftp','ui']);self.assertFalse(plan['installed'])
            self.assertEqual({x['id']:x['namespace'] for x in plan['releases']}['store'],b['config']['storeNamespace'])
            self.assertTrue(all(call[1]=='template' for call in helm.calls))
            with self.assertRaises(C.Refused):R.plan(b,Path(t)/'plan',runner=helm,revision='r'*40)
            helm.calls.clear();result=R.install(b,Path(t)/'plan',runner=helm,revision='r'*40)
            upgrades=[call for call in helm.calls if 'upgrade' in call]
            self.assertEqual([call[call.index('--install')+1] for call in upgrades],[r['release'] for r in plan['releases']])
            self.assertTrue(all(call[1:3]==['--kube-context',b['config']['context']] and '--atomic' in call for call in upgrades))
            self.assertEqual(len(result['releases']),5)
            # A changed render, revision or bundle never installs.
            helm.calls.clear();helm.manifest=b'kind: Secret\n'
            with self.assertRaises(C.Refused):R.install(b,Path(t)/'plan',runner=helm,revision='r'*40)
            helm.manifest=b'kind: ConfigMap\n'
            with self.assertRaises(C.Refused):R.install(b,Path(t)/'plan',runner=helm,revision='s'*40)
            with self.assertRaises(C.Refused):R.install({**b,'bundleSHA256':'b'*64},Path(t)/'plan',runner=helm,revision='r'*40)
            self.assertFalse(any('upgrade' in call for call in helm.calls))

    def test_plan_needs_the_packaged_react_ui(self):
        (R.CHARTS['ui']/'runtime/server.mjs').unlink()
        with tempfile.TemporaryDirectory() as t,self.assertRaises(C.Refused):R.plan(bundle(),Path(t)/'plan',runner=FakeHelm(),revision='r'*40)


if __name__=='__main__':unittest.main()
