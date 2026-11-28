import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {SESSION_MS,sessionRevocations,sessionRevocationStore,sessionSubject} from '../chart/app/session-revocations.mjs';

test('subjects use the immutable GitHub id, else the lower-case login',()=>{
 assert.equal(sessionSubject({id:7,login:'Someone'}),'id:7');
 assert.equal(sessionSubject({login:'Someone'}),'login:someone');
});
test('a revocation refuses older sessions only, and is forgotten after the session lifetime',async()=>{
 let now=1_000_000_000_000;const r=sessionRevocations({now:()=>now});
 assert.equal(r.valid({id:1,iat:now-1}),true);
 assert.equal(await r.revoke({id:1}),false,'nothing stored without a store');
 assert.equal(r.valid({id:1,iat:now-1}),false);assert.equal(r.valid({id:1,iat:now}),false);assert.equal(r.valid({id:1}),false);
 assert.equal(r.valid({id:1,iat:now+1}),true);assert.equal(r.valid({id:2,iat:now-1}),true);
});
test('revocations are loaded from the store, merged, and pruned; store errors keep the cache',async t=>{
 let now=2_000_000_000_000;const queries=[];let fail=false;
 const store=sessionRevocationStore(async(sql,values)=>{queries.push([sql,values]);if(fail)throw Error('down');return {rows:sql.startsWith('SELECT')?[{subject:'id:5',at:String(now-10)},{subject:'login:x',at:'junk'}]:[]};});
 const r=sessionRevocations({store,now:()=>now});await r.refresh();
 assert.equal(r.valid({id:5,iat:now-11}),false);assert.equal(r.valid({id:5,iat:now}),true);assert.equal(r.valid({login:'x',iat:0}),true,'junk rows are ignored');
 assert.deepEqual(queries[0][1],[now-SESSION_MS]);assert.match(queries[1][0],/^DELETE .* revoked_before_ms <= \$1$/);
 assert.equal(await r.revoke({id:6}),true);assert.match(queries.at(-1)[0],/ON CONFLICT \(subject\) DO UPDATE SET revoked_before_ms = GREATEST/);assert.deepEqual(queries.at(-1)[1],['id:6',now]);
 t.mock.method(console,'error',()=>{});fail=true;await r.refresh();assert.equal(r.valid({id:5,iat:now-11}),false,'kept while the store is down');
 assert.equal(await r.revoke({id:8}),false);assert.equal(r.valid({id:8,iat:now-1}),false,'still revoked in memory');
 now+=SESSION_MS+1;await r.refresh();assert.equal(r.valid({id:5,iat:0}),true,'expired entries are dropped');
});
test('the table script matches the store',()=>{
 const sql=readFileSync(new URL('../../../scripts/session-revocations.psql',import.meta.url),'utf8');
 assert.match(sql,/CREATE TABLE IF NOT EXISTS portal_catalog\.session_revocations/);
 assert.match(sql,/GRANT SELECT, INSERT, UPDATE, DELETE ON portal_catalog\.session_revocations TO portal_catalog_app/);
 assert.match(sql,/revoked_before_ms bigint NOT NULL/);
});
