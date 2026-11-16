import test from 'node:test';
import assert from 'node:assert/strict';
import { deleteEnvironment } from '../chart/app/project-delete.mjs';

for(const orphan of [false,'owner-reference','labels']) test('resumed deletion removes build pods, including orphaned Job pods: '+orphan, async () => {
  const order=[];let policyGone=false,claimGone=false,volumeGone=false,buildGone=orphan,podGone=false,scrubGone=false;
  const labels={'hmlab.io/project':'sample'};
  const meta=(name,uid)=>({name,uid,labels});
  const claim={metadata:meta('sample-build-backups','claim-uid')};
  const volume={metadata:meta('backup-pv','volume-uid'),spec:{persistentVolumeReclaimPolicy:'Retain',storageClassName:'local',local:{path:'/test'},claimRef:{namespace:'test',name:claim.metadata.name,uid:'claim-uid'}}};
  const build={metadata:meta('build-check','job-uid')};
  const scrub={metadata:meta('scrub-claim-uid','scrub-uid'),status:{succeeded:1}};
  const pod={metadata:{...meta('build-check-pod','pod-uid'),labels:{...labels,...(orphan==='labels'&&{'batch.kubernetes.io/job-name':'build-check','batch.kubernetes.io/controller-uid':'job-uid'})},ownerReferences:orphan==='labels'?[]:[{uid:'job-uid',kind:'Job',name:'build-check'}]},status:{phase:'Succeeded'}};
  const k=async(path,body,method=body?'POST':'GET')=>{
    if(method==='DELETE'){
      order.push(path);
      if(path.endsWith('/networkpolicies/sample-db'))policyGone=true;
      if(path.endsWith('/sample-build-backups'))claimGone=true;
      if(path.endsWith('/backup-pv'))volumeGone=true;
      if(path.endsWith('/build-check'))buildGone=true;
      if(path.endsWith('/build-check-pod'))podGone=true;
      if(path.endsWith('/scrub-claim-uid'))scrubGone=true;
      return {status:200,data:{}};
    }
    if(path.endsWith('/networkpolicies/sample-db'))return {status:policyGone?404:200,data:policyGone?null:{metadata:meta('sample-db','policy-uid')}};
    if(path==='/api/v1/persistentvolumes')return {status:200,data:{items:volumeGone?[]:[volume]}};
    if(path.endsWith('/persistentvolumes/backup-pv'))return {status:volumeGone?404:200,data:volumeGone?null:volume};
    if(path.includes('/persistentvolumeclaims?'))return {status:200,data:{items:claimGone?[]:[claim]}};
    if(path.includes('/jobs?'))return {status:200,data:{items:[...(!buildGone?[build]:[]),...(!scrubGone?[scrub]:[])]}};
    if(path.endsWith('/jobs/scrub-claim-uid'))return {status:scrubGone?404:200,data:scrubGone?null:scrub};
    if(path.includes('/pods?'))return {status:200,data:{items:path.includes('hmlab.io')&&!podGone?[pod]:[]}};
    if(path.includes('/configmaps?'))return {status:200,data:{items:[]}};
    return {status:404,data:null};
  };
  await deleteEnvironment(k,{storageClass:'local',checkLocalCapacity:true},'',{project:'sample',workloadNamespace:'test',workloadDeployment:'sample-odoo',host:'sample.example.com'});
  const jobDeletion=order.findIndex(p=>p.endsWith('/jobs/build-check'));
  const podDeletion=order.findIndex(p=>p.endsWith('/pods/build-check-pod'));
  const pvcDeletion=order.findIndex(p=>p.endsWith('/persistentvolumeclaims/sample-build-backups'));
  assert.ok((orphan ? jobDeletion===-1 : jobDeletion>=0)&&podDeletion>jobDeletion&&pvcDeletion>podDeletion);
  const policyDeletion=order.findIndex(p=>p.endsWith('/networkpolicies/sample-db'));
  assert.ok(policyDeletion>podDeletion&&policyDeletion<pvcDeletion);
  assert.ok(volumeGone&&claimGone);
});
