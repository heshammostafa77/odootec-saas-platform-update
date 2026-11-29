#!/usr/bin/env python3
"""HMLAB-only, explicit one-environment Connect module rollout (no password reset)."""
import argparse
import json
import os
import pathlib
import shlex
import subprocess

NS='hmlab-projects'
MODULES={'project-shared-state':'project-shared-state-v2','project-shared-state-18':'project-shared-state-18-v2','project-shared-state-19':'project-shared-state-19-v2'}
TARGETS={'hmlab-ee18-verify','hmlab-ee18-verify-stg-2227b1951efc','hmlab-ee19-verify','hmlab-ee20-verify','hmlab-ee20-verify-stg-ae045e64479e','hmlab-project-test','hmlab-project-test-stg-62c6021d77cd','shada-custom-addons'}
ROOT=pathlib.Path(__file__).resolve().parents[1]


def k(*args,body=None):
    command=shlex.join(['sudo','-n','kubectl','--kubeconfig','/etc/kubernetes/admin.conf',*args])
    r=subprocess.run(['ssh','-o','ConnectTimeout=10','k8s-cp01',command],input=body,text=True,capture_output=True,check=True)
    return r.stdout


def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--environment',required=True,choices=sorted(TARGETS));p.add_argument('--apply',action='store_true');a=p.parse_args()
    if k('config','current-context').strip()!='kubernetes-admin@kubernetes':raise RuntimeError('Unexpected cluster')
    name=a.environment+'-odoo';d=json.loads(k('get','deployment',name,'-n',NS,'-o','json'))
    if d['metadata'].get('annotations',{}).get('hmlab.io/build-lock'):raise RuntimeError('Wait for the active build')
    for label,terminal in [('build-record',{'succeeded','failed','superseded','rolled_back','recovery_required'}),('import-record',{'completed','failed','rolled_back','recovery_required','ready'})]:
        rows=json.loads(k('get','configmaps','-n',NS,'-l','hmlab.io/'+label+'=true','-o','json'))['items']
        if any(json.loads(r['data']['state'])['phase'] not in terminal for r in rows):raise RuntimeError('Wait for active builds/imports')
    volumes=d['spec']['template']['spec']['volumes'];index=next(i for i,v in enumerate(volumes) if v['name']=='module');old=volumes[index]['configMap']['name']
    if old in MODULES.values():print(json.dumps({'environment':a.environment,'alreadyV2':True}));return
    if old not in MODULES:raise RuntimeError('Unknown module; do not overwrite custom deployments')
    target=MODULES[old];cm=json.loads(k('get','configmap',target,'-n',NS,'-o','json'))
    folder='hmlab_shared_state' if old=='project-shared-state' else 'hmlab_shared_state_legacy'
    expected={f.name:f.read_text() for f in (ROOT/'apps/portal/chart/modules'/folder).glob('*.py')}
    if not cm.get('immutable') or cm['data']!=expected:raise RuntimeError('Module content mismatch')
    plan={'environment':a.environment,'from':old,'to':target,'passwordChange':False}
    if not a.apply:print(json.dumps(plan));return
    # Local rollback evidence excludes Secrets and database contents.
    out=ROOT/'.local/connect-v2';out.mkdir(mode=0o700,parents=True,exist_ok=True)
    saved=out/(a.environment+'-deployment-before.json');saved.write_text(json.dumps(d));os.chmod(saved,0o600)
    patch=[{'op':'test','path':'/metadata/resourceVersion','value':d['metadata']['resourceVersion']},
        {'op':'test','path':f'/spec/template/spec/volumes/{index}/configMap/name','value':old},
        {'op':'replace','path':f'/spec/template/spec/volumes/{index}/configMap/name','value':target}]
    k('patch','deployment',name,'-n',NS,'--type=json','-p',json.dumps(patch))
    print(json.dumps(plan),flush=True)
    print(k('rollout','status','deployment/'+name,'-n',NS,'--timeout=180s').strip(),flush=True)


if __name__=='__main__':main()
