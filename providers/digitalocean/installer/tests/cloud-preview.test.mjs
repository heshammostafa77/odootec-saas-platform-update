import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {spawnSync} from 'node:child_process';
const dir=mkdtempSync(join(tmpdir(),'cloud-1f-'));
const pack=spawnSync(process.env.PLATFORM_TEST_PYTHON||'python',[fileURLToPath(new URL('../scripts/cloud_overlay.py',import.meta.url)),'--output',join(dir,'chart')],{encoding:'utf8'});
if(pack.status!==0)throw Error(pack.stderr);
const load=name=>import(pathToFileURL(join(dir,'chart/app',name)));
test.after(()=>rmSync(dir,{recursive:true,force:true}));
test('packaged local placement and legacy deletion reject before API I/O',async()=>{
  let calls=0;const k=()=>{calls++;throw Error('Unexpected API');};
  const capacity=await load('staging-capacity.mjs'),deletion=await load('project-delete.mjs');
  assert.throws(()=>capacity.choosePlacement({}),/disabled/);
  assert.throws(()=>capacity.stagingAdmission(k,{provisioning:{}}),/simulation/);
  await assert.rejects(deletion.deleteEnvironment(k,{},'',{}),/disabled/);
  assert.equal(calls,0);
});
test('packaged GitHub startup rejects enabled or legacy provisioning before worker setup',async()=>{
  const {githubRoutes}=await load('github.mjs');let calls=0;
  const k=()=>{calls++;throw Error('Unexpected API');};
  for(const config of [{enabled:true},{enabled:false,provisioning:{namespace:'projects'}}])
    assert.throws(()=>githubRoutes({config,kubernetes:k}),/remains disabled/);
  assert.equal(calls,0);
});
test('packaged public provisioning stays disabled independently of Helm values',async()=>{
  const {provisionProject,cloudLifecycleEnabled,simulationCoordinator}=await load('project-workload.mjs');
  assert.equal(cloudLifecycleEnabled,false);
  await assert.rejects(provisionProject(),/disabled/);
  assert.throws(()=>simulationCoordinator({transport:{kind:'live'}}),/in-memory|disabled|production/i);
});
