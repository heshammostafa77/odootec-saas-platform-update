import test from 'node:test';import assert from 'node:assert/strict';
import {parseInfrastructure,filterRows,metric,concerns,infrastructureSelection,infrastructureHref} from '../src/infrastructure-data.ts';import {demoInfrastructure} from '../src/demo-infrastructure.ts';
test('inventory keeps collection warnings and rejects malformed/incomplete snapshots',()=>{const raw=demoInfrastructure(),s=parseInfrastructure(raw);assert.equal(s.errors.length,1);assert.equal(s.databases[0].ha,'Ready across nodes');for(const patch of [{metrics:{}},{nodes:undefined},{checkedAt:'yesterday'},{apiReady:'true'}])assert.throws(()=>parseInfrastructure({...raw,...patch}));assert.equal(parseInfrastructure({...raw,apiReady:null}).apiReady,null);});
test('namespace filtering scopes namespaced inventory but retains explicitly cluster-scoped resources',()=>{const s=parseInfrastructure(demoInfrastructure());assert.equal(filterRows(s.pods,'example-platform','').length,1);assert.equal(filterRows(s.pods,'example-platform','odoo').length,0);assert.equal(filterRows(s.pvs,'other','',true).length,1);assert.equal(filterRows(s.nodes,'',' WORKER-2 ',true).length,1);assert.equal(filterRows(s.pods,'missing','').length,0);});
test('metrics distinguish absent series, invalid values and real zero',()=>{assert.equal(metric([],{node:'one'}),null);assert.equal(metric([{labels:{node:'one'},value:0}],{node:'one'}),0);assert.equal(metric([{labels:{node:'one'},value:NaN}],{node:'one'}),null);assert.equal(metric([{labels:{node:'other'},value:20}],{node:'one'}),null);});
test('attention includes pressure and unhealthy resources without completed or terminating pod noise',()=>{const s=parseInfrastructure(demoInfrastructure());s.pods.push({name:'completed',phase:'Succeeded',ready:false},{name:'terminating',phase:'Running',ready:false,deleting:true});const names=concerns(s).map(r=>r.name);assert.ok(names.includes('example-worker-2'));assert.ok(names.includes('example-odoo'));assert.ok(!names.includes('completed'));assert.ok(!names.includes('terminating'));s.backups.push({name:'failed-backup',phase:'failed'});assert.ok(concerns(s).some(r=>r.name==='failed-backup'));});
test('infrastructure deep links preserve namespace, view and search while unknown views use Overview',()=>{const href=infrastructureHref(true);assert.equal(new URL(href,'https://local.invalid').searchParams.get('screen'),'infrastructure');assert.deepEqual(infrastructureSelection('?screen=infrastructure&view=storage&namespace=example&search=volume'),{view:'Storage',namespace:'example',query:'volume'});assert.equal(infrastructureSelection('?view=unknown').view,'Overview');});

test('resource scopes match the historical selector and totals retain missing-data coverage', async()=>{
 const {resourceMatches,resourceTotal}=await import('../src/infrastructure-data.ts');
 const build='build-'+'a'.repeat(32);
 const rows=[{name:'kit',project:'kit',cpu:0.2},{name:'kit-stage',project:'kit',cpu:null},{name:'tenant',subscription:'tenant-1',cpu:0.8},{name:build+'-check',project:'kit',cpu:0}];
 assert.deepEqual(rows.filter(row=>resourceMatches(row,'project:kit')).map(row=>row.name),['kit','kit-stage',build+'-check']);
 assert.deepEqual(rows.filter(row=>resourceMatches(row,'subscription:tenant-1')).map(row=>row.name),['tenant']);
 assert.deepEqual(rows.filter(row=>resourceMatches(row,'build:'+build)).map(row=>row.name),[build+'-check']);
 assert.deepEqual(resourceTotal(rows,'cpu','sum'),{value:1,missing:1});
 assert.deepEqual(resourceTotal(rows,'cpu','max'),{value:0.8,missing:1});
 assert.deepEqual(resourceTotal([{cpu:null}],'cpu','sum'),{value:null,missing:1});
});
