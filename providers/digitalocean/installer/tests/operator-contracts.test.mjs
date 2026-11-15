import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {effectiveRequest} from '../runtime/cloud-capacity.mjs';
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
for (const [name,cpu,memory] of [['production',.6,1152*1024**2],['staging',.2,384*1024**2]]) {
 test('release-generated '+name+' contract includes bootstrap and restartable Barman',()=>{
  const c=JSON.parse(readFileSync(new URL('../dependencies/operator-contracts/'+name+'.json',import.meta.url)));
  const pg=c.podSpec.containers.find(x=>x.name==='postgres');
  const init=c.podSpec.initContainers.find(x=>x.name==='bootstrap-controller');
  const sidecar=c.podSpec.initContainers.find(x=>x.name==='plugin-barman-cloud');
  assert.deepEqual(init.resources,pg.resources);
  assert.equal(sidecar.restartPolicy,'Always');
  assert.equal(c.profileHash,hash(pg.resources));
  assert.equal(effectiveRequest(c.podSpec,'cpu'),cpu);
  assert.equal(effectiveRequest(c.podSpec,'memory'),memory);
  assert.equal(effectiveRequest(c.podSpec,'ephemeral-storage'),512*1024**2);
  assert.equal(c.generatedPod.spec.volumes.filter(v=>v.persistentVolumeClaim).length,1);
  assert.ok(c.operatorImage.includes('@sha256:'));assert.ok(c.pluginImage.includes('@sha256:'));
  assert.equal(c.podSpec.affinity,undefined); // distinct-worker placement handled independently
 });
}
