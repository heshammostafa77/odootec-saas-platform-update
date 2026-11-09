#!/usr/bin/env python3
"""Validate generated Terraform locally, with a credential-free environment.
Only version/fmt/init(-backend=false)/validate/providers schema commands exist.
No plan/apply/provider configure/account API requests are executed.
"""
import argparse,importlib.util,json,os,shutil,subprocess,sys,tempfile
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
def clean_env(home):
 return {'PATH':os.environ.get('PATH',''),'HOME':str(home),'USERPROFILE':str(home),'TF_IN_AUTOMATION':'1','CHECKPOINT_DISABLE':'1',
         **{k:os.environ[k] for k in ['SYSTEMROOT','WINDIR','TEMP','TMP','SSL_CERT_FILE'] if k in os.environ}}

def validate(config,output):
 if Path(output).exists():raise ValueError('Use a new validation output; never overwrite Terraform state')
 spec=importlib.util.spec_from_file_location('infra_validation',ROOT/'scripts/infrastructure.py');infra=importlib.util.module_from_spec(spec);spec.loader.exec_module(infra)
 infra.render(config,output);out=Path(output).resolve();shutil.copy(ROOT/'dependencies/terraform.lock.hcl',out/'.terraform.lock.hcl')
 home=out/'isolated-home';home.mkdir();env=clean_env(home)
 def run(args):return subprocess.run(['terraform',*args],cwd=out,env=env,check=True,capture_output=True,text=True).stdout
 version=json.loads(run(['version','-json']))['terraform_version']
 if version!='1.13.5':raise ValueError('Use reviewed Terraform CLI 1.13.5 for this checkpoint')
 run(['fmt','-check','-diff','-no-color'])
 run(['init','-backend=false','-input=false','-lockfile=readonly','-no-color'])
 run(['validate','-no-color'])
 schema=json.loads(run(['providers','schema','-json']))
 types=schema['provider_schemas']['registry.terraform.io/digitalocean/digitalocean']['resource_schemas']
 for resource in ['digitalocean_vpc','digitalocean_kubernetes_cluster','digitalocean_container_registry','digitalocean_spaces_bucket']:
  if resource not in types:raise ValueError('Pinned provider schema missing '+resource)
 return {'terraform':version,'provider':infra.PROVIDER_VERSION,'validated':True,'backendEnabled':False,'accountAPICalled':False,'resourcesCreated':False,'providerSchemaSHA256':__import__('hashlib').sha256(json.dumps(schema,sort_keys=True).encode()).hexdigest()}

def main():
 p=argparse.ArgumentParser(description=__doc__);p.add_argument('--config',required=True);p.add_argument('--output',required=True);a=p.parse_args()
 try:print(json.dumps(validate(json.loads(Path(a.config).read_text()),a.output),indent=2));return 0
 except (ValueError,OSError,subprocess.CalledProcessError):print('Terraform local validation failed; inspect tool/config/lock compatibility. No account operation attempted.',file=sys.stderr);return 2
if __name__=='__main__':raise SystemExit(main())
