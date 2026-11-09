import test from 'node:test';
import assert from 'node:assert/strict';
import {projectImports} from '../chart/app/project-imports.mjs';
function fixture(phase='ready'){
 const s={id:'import-test-123',project:'test',branch:'PRD',environment:'test',phase,revision:'abc',prefix:'imports/test/123',previous:{replicas:1},createdAt:new Date().toISOString()};
 const writes=[];const record=()=>({metadata:{resourceVersion:'1'},data:{state:JSON.stringify(s)}});
 const k=async(path,body,method)=>{if(method){writes.push({path,body,method});if(path.includes('/configmaps/'))Object.assign(s,JSON.parse(body.data.state));return {status:200,data:{}};}
  if(path.includes('/configmaps?'))return {status:200,data:{items:[record()]}};
  if(path.includes('/configmaps/'))return {status:200,data:record()};
  if(path.includes('/deployments/'))return {status:200,data:{metadata:{},spec:{template:{metadata:{annotations:{'hmlab.io/git-revision':'abc'}}}}}};
  if(path.includes('/jobs/'))return {status:200,data:{status:{conditions:[{type:'Failed',status:'True'}]}}};
  if(path.includes('/pods?'))return {status:200,data:{items:[]}};
  throw Error('Unexpected request '+path);};
 const api=projectImports({kubernetes:k,config:{provisioning:{namespace:'projects',backups:{enabled:true,prefix:'backups'}}},store:{},resolve:async()=>({record:{data:{provisioned:'true'}}}),hasBuild:async()=>false,backups:{list:async()=>({running:false})}});
 return {api,s,writes};
}
test('replacement requires exact environment confirmation',async()=>{const{api,writes}=fixture();await assert.rejects(api.confirm('test','PRD','import-test-123','wrong'),/exact environment/);assert.equal(writes.length,0);});
test('validated imports only enter stopping phase after confirmation',async()=>{const{api,s,writes}=fixture();await api.confirm('test','PRD','import-test-123','test');assert.equal(s.phase,'quiescing');assert.equal(writes.length,1);assert.ok(writes[0].path.includes('/configmaps/'));});
test('failed isolated validation never changes live deployment',async()=>{const{api,s,writes}=fixture('validating');await api.reconcile();assert.equal(s.phase,'failed');assert.ok(writes.every(w=>w.path.includes('/configmaps/')));});
test('ready import cannot be confirmed for another branch',async()=>{const{api,writes}=fixture();await assert.rejects(api.confirm('test','STG','import-test-123','test'),/validated import/);assert.equal(writes.length,0);});
