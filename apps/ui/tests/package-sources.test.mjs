import test from 'node:test';import assert from 'node:assert/strict';
import {accountChoices,accountOf,parseRepositoryCatalog,repositoriesOf} from '../src/package-sources.ts';
const catalog={accounts:['heshammostafa07','odootec'],repositories:[
 {account:'OdooTec',repository:'OdooTec/property-kit',defaultBranch:'main'},
 {account:'heshammostafa07',repository:'heshammostafa07/construction-saas-kit',defaultBranch:'PRD'}]};
test('the repository list is parsed strictly',()=>{
 assert.deepEqual(parseRepositoryCatalog(catalog),catalog);
 for(const bad of [null,{},{accounts:[],repositories:{}},{accounts:[1],repositories:[]},{accounts:[],repositories:[{account:'a'}]}])
  assert.throws(()=>parseRepositoryCatalog(bad),/unavailable/);
});
test('accounts keep the configured order, GitHub spelling and repository counts',()=>{
 assert.deepEqual(accountChoices(catalog),[{id:'heshammostafa07',label:'heshammostafa07',count:1},{id:'odootec',label:'OdooTec',count:1}]);
 assert.deepEqual(accountChoices({accounts:['odootec'],repositories:[]}),[{id:'odootec',label:'odootec',count:0}],'an account without the App shows no repositories');
});
test('repositories are filtered by account without regard to case',()=>{
 assert.deepEqual(repositoriesOf(catalog,'odootec').map(r=>r.repository),['OdooTec/property-kit']);
 assert.equal(accountOf('OdooTec/property-kit'),'odootec');assert.equal(accountOf(''),'');
});
