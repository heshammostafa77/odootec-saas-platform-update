import test from 'node:test';import assert from 'node:assert/strict';
import {parseOdooLogs,filterLogs,logEntries} from '../src/odoo-logs.ts';
import {selection,previewHref} from '../src/branch-history.ts';
import {demoWorkspace} from '../src/demo-workspace.ts';
test('Odoo Logs routing retains the exact project and branch across reload',()=>{assert.deepEqual(selection(new URL(previewHref('example','STG/review',1,false,'logs'),'https://local.invalid').search),{project:'example',branch:'STG/review',page:1,tab:'logs'});});
test('warnings and errors include their full multiline diagnostic context',()=>{const data=parseOdooLogs(demoWorkspace('/api/project-logs'));const errors=filterLogs(data.entries,'error','');assert.equal(errors.length,2);assert.ok(errors[0].lines.join('\n').includes('ValueError: Example report problem'));assert.equal(filterLogs(data.entries,'warning','')[0].lines.length,2);assert.equal(filterLogs(data.entries,'problems','').length,3);assert.equal(filterLogs(data.entries,'error','report problem').length,1);assert.equal(filterLogs(data.entries,'warning','REPORT').length,0);assert.equal(filterLogs(data.entries,'all','   no-match  ').length,0);});
test('malformed data fails visibly; empty/pod-waiting responses and plain text remain safe',()=>{assert.throws(()=>parseOdooLogs({pod:'pod',logs:null}),/unexpected/);assert.throws(()=>parseOdooLogs({logs:''}),/unexpected/);assert.deepEqual(parseOdooLogs({pod:null,logs:''}).entries,[]);const entries=logEntries('2026-11-10 16:00:00,001 2 WARN db warning\nline two\n2026-11-10 16:00:01,000 2 INFO db <script>text</script>');assert.equal(entries[0].severity,'warning');assert.equal(entries[0].lines.length,2);assert.equal(entries[1].lines[0].includes('<script>text</script>'),true);});

test('dependency and import sources retain their context and severity filters',()=>{
 const pip=parseOdooLogs(demoWorkspace('/api/project-logs?source=pip'));
 assert.match(pip.context,/dependency check/);
 assert.equal(filterLogs(pip.entries,'error','requirements.txt').length,1);
 const imports=parseOdooLogs(demoWorkspace('/api/project-logs?source=import'));
 assert.equal(imports.context,'Recent database imports');
 assert.equal(filterLogs(imports.entries,'all','database import completed').length,1);
 assert.equal(parseOdooLogs({pod:null,logs:'',message:'No import activity'}).message,'No import activity');
});
