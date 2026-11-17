#!/usr/bin/env python3
"""Offline installer checks. The portal is the repository's own apps/portal chart, installed with Helm
(scripts/portal_release.py); its behaviour is tested by apps/portal/tests and scripts/check.sh."""
import importlib.util,json,os,shutil,subprocess,sys,tempfile
from pathlib import Path
root=Path(__file__).resolve().parents[1]
env=dict(os.environ)
env['PLATFORM_TEST_PYTHON']=sys.executable
def run(args,cwd=root):subprocess.run(args,cwd=cwd,check=True,env=env)
run([sys.executable,'scripts/guard.py'])
run([sys.executable,'-m','unittest','discover','-s','tests','-v'])
if not shutil.which('helm'):raise SystemExit('Helm missing: install it and repeat checks before publishing')
# Render the shared portal and Shell charts with the example installation, entirely client-side.
sys.path.insert(0,str(root/'scripts'))
import deployment_common as C
release=C.load('portal_release')
read=lambda name:json.loads((root/'examples'/name).read_text(encoding='utf-8-sig'))
c,installer,portal,policy=[read(n) for n in ['digitalocean.config.json','installer.policy.json','portal.policy.json','deployment.policy.json']]
operator={'kind':'Deployment','metadata':{'namespace':c['platformNamespace'],'name':c['installation']+'-cloudnative-pg'}}
bundle={'config':c,'installerPolicy':installer,'deploymentPolicy':policy,'descriptor':C.load('portal_config').compile_config(c,installer,portal),'bundleSHA256':'0'*64,
        'bootstrapPlan':{'steps':[{'id':'cloudnative-pg','objects':[operator]}]}}
values=release.overrides(bundle)
with tempfile.TemporaryDirectory() as t:
    for key in ['terminal','portal','store','sftp']:
        path=Path(t)/(key+'.json');path.write_text(json.dumps(values[key]))
        rendered=subprocess.run(['helm','template',release.names(c)[key],str(release.CHARTS[key]),'-n',release.namespaces(c)[key],*release.value_files(key,path)],
                                capture_output=True,text=True,encoding='utf-8',env=env,check=True).stdout
        if key=='portal':
            for expected in ['portal.'+c['baseDomain'],'"mode":"csi"','"target":"objectStore"',c['installation']+'-gateway']:
                if expected not in rendered:raise SystemExit('Rendered portal lacks '+expected)
        if key=='store' and 'store.'+c['baseDomain'] not in rendered:raise SystemExit('Rendered Store lacks its host')
        if key=='sftp' and 'type: LoadBalancer' not in rendered:raise SystemExit('Rendered SFTP gateway lacks its load balancer')
print('All installer checks passed. Provider apply and HA acceptance remain pending.')
