#!/usr/bin/env python3
import glob
import importlib.util,json,tempfile
from pathlib import Path
import os,shutil,subprocess,sys
root=Path(__file__).resolve().parents[1];upstream=root/'vendor/hmlab'
env=dict(os.environ)
env['PLATFORM_TEST_PYTHON']=sys.executable
if os.name=='nt':
    bash_dir=Path(os.environ.get('ProgramFiles','C:/Program Files'))/'Git/bin'
    if not (bash_dir/'bash.exe').exists():raise SystemExit('Install Git for Windows (Git Bash) to run upstream shell tests; WSL is not required.')
    env['PATH']=str(bash_dir)+os.pathsep+env.get('PATH','')
def run(args,cwd=root):subprocess.run(args,cwd=cwd,check=True,env=env)
run([sys.executable,'scripts/guard.py'])
run([sys.executable,'scripts/react_ui.py','verify-source'])
run([sys.executable,'-m','unittest','discover','-s','tests','-v'])
run(['node','--check','scripts/cloud-policy.mjs'])
run(['node','--test',*sorted(str(p) for p in (root/'tests').glob('*.test.mjs'))])
run(['node','--test',*sorted(str(p) for p in (upstream/'tests').glob('*.test.mjs'))],upstream)
run([sys.executable,'-m','unittest','discover','-s','tests','-p','test_*.py'],upstream)
if shutil.which('helm'):run(['helm','lint','chart','--set','auth.existingSecret=validation-only'],upstream)
else:raise SystemExit('Helm missing: install it and repeat checks before publishing')
# Render/lint the actual independent bootstrap preview entirely client-side.
spec=importlib.util.spec_from_file_location('bootstrap_checks',root/'scripts/bootstrap.py')
bootstrap=importlib.util.module_from_spec(spec);spec.loader.exec_module(bootstrap)
with tempfile.TemporaryDirectory() as directory:
    output=Path(directory)/'preview'
    bootstrap.render(json.loads((root/'examples/digitalocean.config.json').read_text(encoding='utf-8-sig')),output)
    run(['helm','lint',str(output/'chart'),'-f',str(output/'portal.bootstrap.values.json')])
    rendered=subprocess.run(['helm','template','odoo-platform',str(output/'chart'),'-n','odoo-platform','-f',str(output/'portal.bootstrap.values.json')],capture_output=True,text=True,encoding='utf-8',env=env,check=True)
    audit_spec=importlib.util.spec_from_file_location('cloud_audit',root/'scripts/cloud_audit.py')
    audit=importlib.util.module_from_spec(audit_spec);audit_spec.loader.exec_module(audit)
    print('Rendered cloud audit:',audit.audit(rendered.stdout))
    if 'portal.apps.example.com' not in rendered.stdout:raise SystemExit('Configured portal hostname absent from rendered chart')
    worker=subprocess.run(['helm','template','odoo-platform',str(output/'chart'),'-n','odoo-platform','-f',str(output/'portal.bootstrap.values.json'),
        '--set','github.provisioning.namespace=odoo-projects','--set','github.provisioning.existingSecret=validation-only','--show-only','templates/build-snapshot-worker.yaml'],capture_output=True,text=True,encoding='utf-8',env=env,check=True)
    if 'SNAPSHOT_VERIFIED' not in worker.stdout or 'build_snapshot.py' not in worker.stdout:
        raise SystemExit('Snapshot worker is absent from its rendered ConfigMap')
    # Run the upstream build state-machine suite against the actual patched build
    # factory, not only against the frozen source. No network/cluster is used.
    shutil.copytree(upstream/'tests',output/'tests')
    run(['node','--test',str(output/'tests/builds.test.mjs')],output)

# Test the exact maintained package, not just its frozen source or one factory.
package_spec=importlib.util.spec_from_file_location('portal_package_checks',root/'scripts/portal_package.py')
package=importlib.util.module_from_spec(package_spec);package_spec.loader.exec_module(package)
with tempfile.TemporaryDirectory() as directory:
    path=Path(directory)/'portal';manifest=package.package(path)
    run(['node','--test',*[str(path/'tests'/name) for name in manifest['packagedNodeTests']]],path)
    package.verify(path)

print('All foundation/upstream checks passed. Provider apply and HA acceptance remain pending.')
