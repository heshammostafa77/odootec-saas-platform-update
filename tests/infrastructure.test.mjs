import test from 'node:test';
import assert from 'node:assert/strict';
import { projectResourceUsage } from '../chart/app/infrastructure.mjs';

test('environment totals exclude build compute and show missing measurements', () => {
  const pod = {namespace:'projects',environment:'kit',phase:'Running',node:'worker',cpuRequest:0.25,memoryRequest:512,createdAt:'2026-11-13T00:00:00Z'};
  const pods = [
    {...pod,name:'odoo'}, {...pod,name:'postgres'},
    {...pod,name:'check',buildJob:'build-check',scratchLimit:4096,phase:'Succeeded'},
    {...pod,name:'unrelated',namespace:'other'}
  ];
  const claim = {namespace:'projects',environment:'kit',requestBytes:1024};
  const series = (label, name, value) => ({labels:{[label]:name},value});
  const result = projectResourceUsage('projects', pods, [claim,{...claim,buildStorage:true}], {
    podCpu:[series('pod','odoo',0.1),series('pod','postgres',0.2),series('pod','check',1)],
    podMemory:[series('pod','odoo',300)],
    buildCpu:[series('pod','check',1.2)], buildMemory:[series('pod','check',750)],
    databaseSize:[series('cnpg_cluster','kit-db',640)]
  });
  const [environment] = result.environments;
  const [job] = result.jobs;
  assert.equal(environment.activePods, 2);
  assert.ok(Math.abs(environment.cpu - 0.3) < 1e-12);
  assert.equal(environment.memory, null);
  assert.equal(environment.cpuRequest, 0.5);
  assert.equal(environment.databaseBytes, 640);
  assert.equal(environment.storageRequest, 1024);
  assert.equal(environment.buildStorageRequest, 1024);
  assert.equal(job.cpu, 0);
  assert.equal(job.peakCpu, 1.2);
  assert.equal(job.peakMemory, 750);
  assert.equal(job.scratchLimit, 4096);
});
