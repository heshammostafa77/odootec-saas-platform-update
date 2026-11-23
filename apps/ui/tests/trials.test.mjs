import test from 'node:test';import assert from 'node:assert/strict';
import {parseTrials,matchTrial,stateLabel} from '../src/trials.ts';

test('trial accounts parse safely and search by login, id and project',()=>{
 const accounts=parseTrials({accounts:[
  {id:'359612434',login:'heshamoscp',canReset:true,projects:[{name:'gh-heshamoscp-project2',state:'deleted',expiresAt:null,removesAt:null}]},
  {id:'42',login:'<bad>',canReset:'yes',projects:[{name:'demo',state:'weird',expiresAt:'not a date',removesAt:'2026-12-01T00:00:00Z'}]}]});
 assert.equal(accounts[0].canReset,true);
 assert.equal(accounts[1].login,null,'an invalid login is dropped');
 assert.equal(accounts[1].canReset,false,'only true allows a reset');
 assert.deepEqual(accounts[1].projects[0],{name:'demo',state:'deleted',expiresAt:null,removesAt:'2026-12-01T00:00:00Z'});
 assert.ok(matchTrial(accounts[0],'HESHAMOSCP')&&matchTrial(accounts[0],'3596')&&matchTrial(accounts[0],'project2')&&matchTrial(accounts[0],' '));
 assert.ok(!matchTrial(accounts[0],'someone-else'));
 assert.equal(stateLabel.running,'Trial running');
 assert.throws(()=>parseTrials({accounts:[{id:'0',projects:[]}]}));
 assert.throws(()=>parseTrials({}));
});
