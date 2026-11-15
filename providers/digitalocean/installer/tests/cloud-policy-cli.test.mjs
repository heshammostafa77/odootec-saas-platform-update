import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {spawnSync} from 'node:child_process';
const cli=fileURLToPath(new URL('../scripts/cloud-policy.mjs',import.meta.url));

test('CLI has no mutating command and rejects unknown/repeated inputs',()=>{
  for(const args of [['apply'],['cleanup-storage','--context','live'],['admit']]) {
    const result=spawnSync(process.execPath,[cli,...args],{encoding:'utf8'});
    assert.equal(result.status,2);assert.equal(JSON.parse(result.stderr).executed,false);
  }
});
test('CLI computes an offline cleanup result from local JSON without a cluster client',()=>{
  const dir=mkdtempSync(join(tmpdir(),'cloud-policy-'));
  try {
    const identity={clusterUID:'cluster',installation:'platform',namespace:'projects',environment:'example',stateUID:'state',databaseUID:'db',storageClass:'platform-csi',driver:'dobs.csi.digitalocean.com'};
    const receipt={schemaVersion:1,scope:'csi-environment-storage',identity,claims:[{name:'example-db-1',uid:'claim',ownerKind:'Cluster',ownerUID:'db',volume:{name:'disk',uid:'pv',handle:'provider'}}]};
    const snapshot={clusterUID:'cluster',namespace:'projects',complete:true,claims:[],volumes:[],pods:[],attachments:[],databasePresent:false,workloadsStopped:true};
    writeFileSync(join(dir,'snapshot.json'),JSON.stringify(snapshot));writeFileSync(join(dir,'receipt.json'),JSON.stringify(receipt));
    const result=spawnSync(process.execPath,[cli,'cleanup-storage','--snapshot',join(dir,'snapshot.json'),'--receipt',join(dir,'receipt.json')],{encoding:'utf8'});
    assert.equal(result.status,0,result.stderr);const report=JSON.parse(result.stdout);
    assert.equal(report.executed,false);assert.equal(report.complete,true);assert.deepEqual(report.actions,[]);
  } finally {rmSync(dir,{recursive:true,force:true});}
});
