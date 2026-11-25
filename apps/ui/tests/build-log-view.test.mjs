import test from 'node:test';import assert from 'node:assert/strict';
import {filterLines,firstError,lineKind,logCounts,logFileName,logLines} from '../src/build-log-view.ts';
import {parseBuildLog} from '../src/branch-history.ts';
const log=['[check / odoo]','2026-11-25 15:47:30,123 7 INFO odoo odoo.modules.loading: loading 1 modules...',
 '2026-11-25 15:47:31,001 7 WARNING odoo odoo.models: Field x is deprecated','2026-11-25 15:47:32,500 7 ERROR odoo odoo.sql_db: bad query',
 'Traceback (most recent call last):','  File "/usr/lib/python3/dist-packages/odoo/models.py", line 1, in f','ValueError: invalid field',
 '2026-11-25 15:47:33,000 7 INFO odoo odoo.service: done','plain output',''].join('\n');
test('every log line gets its number and kind; a traceback stays an error until the next log line',()=>{
 const lines=logLines(log);
 assert.equal(lines.length,9,'a trailing newline adds no empty line');
 assert.deepEqual(lines.map(l=>l.kind),['section','info','warning','error','error','error','error','info','plain']);
 assert.deepEqual(lines.slice(0,2).map(l=>l.n),[1,2]);
 assert.equal(lineKind('[earlier lines of this step omitted]'),'section');
 assert.equal(lineKind('BUILD_WARNING:"x"'),'warning');
 assert.equal(firstError(lines),4);
 assert.deepEqual(logCounts(lines),{errors:4,warnings:1});
});
test('the full log filters by level and search, keeping step headers for context',()=>{
 const lines=logLines(log);
 assert.deepEqual(filterLines(lines,{level:'errors'}).map(l=>l.n),[1,4,5,6,7]);
 assert.deepEqual(filterLines(lines,{level:'problems'}).map(l=>l.n),[1,3,4,5,6,7]);
 assert.deepEqual(filterLines(lines,{query:'SQL_DB'}).map(l=>l.n),[1,4]);
 assert.equal(filterLines(lines,{}).length,9);
 assert.equal(firstError(logLines('all good')),null);
});
test('downloads get a safe file name and the API may say the log was cut',()=>{
 assert.equal(logFileName('feature/new ui','a'.repeat(40)),'build-feature-new-ui-'+'a'.repeat(12)+'.log');
 assert.equal(parseBuildLog({logs:'x',truncated:true,diagnostics:[]}).truncated,true);
 assert.equal(parseBuildLog({logs:'x',diagnostics:[]}).truncated,false);
});
