import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';
import {parseMonitor,chartDomain,chartPath,isolatedPoints,metricValue,parseStorage,donutArcs,stackSeries} from '../src/monitor-data.ts';
import {demoMonitor} from '../src/demo-monitor.ts';import {previewHref,selection} from '../src/branch-history.ts';
test('Monitor routing and time ranges keep the selected branch',()=>{assert.deepEqual(selection(new URL(previewHref('example','STG/test',1,false,'monitor'),'https://local.invalid').search),{project:'example',branch:'STG/test',page:1,tab:'monitor'});const d=parseMonitor(demoMonitor('/api/project-monitor?hours=24'));assert.equal(d.end-d.start,86400);});
test('all existing monitor panels including Filestore, Mail and log history are retained',()=>{const d=parseMonitor(demoMonitor('/api/project-monitor'));const definitions=JSON.parse(readFileSync(new URL('../../portal/chart/app/project-monitor.json',import.meta.url)));assert.deepEqual(d.sections.flatMap(s=>[s.title,...s.metrics.map(m=>m.title)]),definitions.map(p=>p.title));const filestore=d.sections.find(s=>s.title==='Storage').metrics.find(m=>m.title==='Filestore');assert.equal(metricValue(filestore.series[0].points.at(-1)[1],filestore.unit),'6.8 MiB');assert.ok(d.sections.some(s=>s.metrics.some(m=>m.error)));});
test('missing and nonfinite metrics stay unknown while real zero remains measurable',()=>{const d=demoMonitor('/api/project-monitor');d.panels[1].series=[{name:'sample',points:[[d.start,0],[d.start+30,Infinity],[d.start-1,10],[NaN,5],[d.end,null]]}];const parsed=parseMonitor(d);assert.deepEqual(parsed.sections[0].metrics[0].series[0].points,[[d.start,0],[d.start+30,null],[d.end,null]]);assert.equal(metricValue(null,'bytes'),'—');assert.equal(metricValue(0,'cores'),'0 cores');assert.equal(metricValue(2048,'Bps'),'2 KiB/s');assert.throws(()=>parseMonitor({...d,end:d.start}),/unexpected/);});
test('chart paths break at nulls and collection gaps; negative and all-zero domains stay finite',()=>{const points=[[0,1],[30,2],[60,null],[90,2],[600,1]];const path=chartPath(points,0,600,(time,value)=>[94+time,214-101*value]);assert.match(path,/^M94\.0,113\.0L124\.0,12\.0/);assert.equal((path.match(/M/g)||[]).length,3);assert.equal((path.match(/L/g)||[]).length,1);assert.deepEqual(chartDomain([{name:'zero',points:[[0,0]]}]),{minimum:0,maximum:1});assert.deepEqual(chartDomain([{name:'negative',points:[[0,-2],[30,3]]}]),{minimum:-2,maximum:3});assert.doesNotMatch(path,/NaN|Infinity/);});

test('sparse isolated samples remain visible as markers without connecting monitoring gaps',()=>{assert.deepEqual(isolatedPoints([[0,1],[30,2],[60,null],[90,3],[600,1]],0,600),[[90,3],[600,1]]);});
test('HTTP monitoring: deploy markers are parsed and checked, request counts read like Odoo.sh',()=>{
 const d=demoMonitor('/api/project-monitor');
 d.markers=[...d.markers,{time:d.start-1,kind:'deploy',label:'before range'},{time:d.end-1,kind:'unknown',label:'x'}];
 const parsed=parseMonitor(d);
 assert.deepEqual(parsed.markers.map(m=>m.kind),['deploy','restore']);
 assert.equal(parseMonitor({...d,markers:undefined}).markers.length,0);
 assert.equal(metricValue(38140,'reqs'),'38.14k reqs');assert.equal(metricValue(7,'reqs'),'7 reqs');
 const http=parsed.sections.find(s=>s.title==='HTTP');
 assert.deepEqual(http.metrics.filter(m=>m.type==='stat').map(m=>m.title),['Average Response Time','Average Request Rate','Total Successful Requests']);
 const source=readFileSync(new URL('../src/Monitor.tsx',import.meta.url),'utf8');
 assert.match(source,/new Set\(\['System','Storage','HTTP'\]\)/);
 assert.match(source,/markers=\{section\.title==='HTTP'\|\|section\.title==='System'\|\|metric\.stack\?data\.markers:\[\]\}/);
});
test('Storage monitoring: breakdown is parsed strictly, donuts close and stacks add up',()=>{
 const d=parseMonitor(demoMonitor('/api/project-monitor'));
 assert.equal(d.storage.breakdown.reduce((s,x)=>s+x.bytes,0),d.storage.database);
 assert.equal(parseStorage(null),null);assert.equal(parseStorage({database:'x'}),null);
 assert.deepEqual(parseStorage({database:10,breakdown:[{name:'A',bytes:4},{name:'bad',bytes:-1},{bytes:2}],files:[{name:'PDF',bytes:3,count:2}]}),{database:10,breakdown:[{name:'A',bytes:4}],files:[{name:'PDF',bytes:3,count:2}],tables:[],measuredAt:''});
 const arcs=donutArcs([{name:'a',bytes:3},{name:'b',bytes:1},{name:'z',bytes:0}],80,80,76,46);
 assert.deepEqual(arcs.map(a=>[a.item.name,a.share]),[['a',0.75],['b',0.25]]);assert.ok(arcs.every(a=>/^M[\d.,]+ A/.test(a.path)&&a.path.endsWith('Z')));
 assert.equal(donutArcs([{name:'only',bytes:5}],80,80,76,46).length,1);assert.deepEqual(donutArcs([],80,80,76,46),[]);
 const stacked=stackSeries([{name:'A',points:[[0,1],[30,2],[60,null]]},{name:'B',points:[[0,10],[30,null],[60,5]]}]);
 assert.deepEqual(stacked[1].series.points,[[0,11],[30,null],[60,5]]);assert.deepEqual(stacked[1].base,[[0,1],[30,2],[60,0]]);
 const storage=d.sections.find(s=>s.title==='Storage').metrics.find(m=>m.title==='Storage over time');
 assert.equal(storage.stack,true);
});
test('System monitoring follows Odoo.sh: stacked Memory, CPU and IOPS, then Read/Write tiles grouped together',()=>{
 const d=parseMonitor(demoMonitor('/api/project-monitor'));const system=d.sections.find(s=>s.title==='System');
 assert.deepEqual(system.metrics.filter(m=>!m.tile).map(m=>[m.title,m.stack===true,m.unit]),[['Memory',true,'bytes'],['CPU',true,'percent'],['IOPS',true,'iops']]);
 assert.deepEqual(system.metrics.filter(m=>m.tile).map(m=>[m.title,m.series.map(s=>s.name).join('/')]),[['Average IO Throughput','Read/Write'],['Average IO Operation Rate','Read/Write'],['Average IO Operation Size','Read/Write'],['Total IO Throughput','Read/Write']]);
 assert.equal(metricValue(12.5,'percent'),'12.5%');
 const source=readFileSync(new URL('../src/Monitor.tsx',import.meta.url),'utf8');
 assert.match(source,/className="monitor-tiles"/);
});
