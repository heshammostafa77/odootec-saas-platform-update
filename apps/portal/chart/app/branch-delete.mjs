import {createHash} from 'node:crypto';
import {stagingEnvironments} from './subscriptions.mjs';
import {metadataList,removeMetadata} from './kube-list.mjs';
const done=new Set(['completed','cancelled']);
export const branchDeletions=data=>JSON.parse(data.branchDeletions||'[]');
export const branchDeleted=(data,branch)=>branchDeletions(data).some(r=>r.branch===branch&&['awaiting_cleanup','cleaning'].includes(r.phase));
const fingerprint=s=>s&&JSON.stringify([s.name,s.revision||'',s.createdAt||'']);
export function branchDeletion({kubernetes:k,catalogRequest=k,config,projects,installationToken,apiRequest,builds,imports,stagingPilot,cleanup,cleanupDevelopment=async()=>false,provisionOne}) {
 const settings=config.provisioning,maps='/api/v1/namespaces/'+settings.namespace+'/configmaps';let running=false,lastAudit=0;
 const fail=(message,status=409)=>{const e=Error(message);e.status=status;throw e;};
 async function update(pilot,change,attempts=1){
  for(let attempt=0;attempt<attempts;attempt++){
  const path=maps+'/'+pilot.stateName,r=await catalogRequest(path);
  if(r.status!==200||r.data.metadata.uid!==pilot.record.metadata.uid||r.data.data.deleting)fail('Project changed or is being deleted.');
  const data=change(r.data.data);
  const saved=await catalogRequest(path,{metadata:{resourceVersion:r.data.metadata.resourceVersion},data},'PATCH');
  if(saved.status===409&&attempt+1<attempts)continue;
  if(saved.status!==200)fail('Project changed; retry branch cleanup.');
  return {...pilot,record:saved.data};
  }
 }
 async function save(pilot,id,patch,extra={}){
  return update(pilot,data=>{
   const current=branchDeletions(data).find(r=>r.id===id);
   if(!current||done.has(current.phase))return {}; // stale retries cannot reopen completed cleanup
   return {...extra,branchDeletions:JSON.stringify(branchDeletions(data).map(r=>r.id===id?{...r,...patch,updatedAt:new Date().toISOString()}:r))};
  });
 }
 async function ref(pilot,access){return '/repos/'+pilot.record.data.fullName;}
 async function currentRef(repo,branch,access){
  try{return await apiRequest(repo+'/git/ref/heads/'+encodeURIComponent(branch),access);}
  catch(e){if(e.status===404)return null;throw e;}
 }
 async function request(pilot,branch,{source='portal',delivery=''}={}){
  if(!pilot?.dynamic||!pilot.record.data.provisioned||pilot.record.data.deleting)fail('Project is unavailable.',404);
  if(typeof branch!=='string'||!branch.length||branch.length>150||branch===pilot.record.data.branch)fail('Production branches must be removed through Delete Project.');
  const existing=branchDeletions(pilot.record.data).find(r=>r.branch===branch&&!done.has(r.phase));
  if(existing)return {deletion:existing.id,phase:existing.phase};
  const access=await installationToken(pilot.record.data.fullName),repo=await ref(pilot,access),info=await apiRequest(repo,access);
  if(String(info.id)!==pilot.record.data.repositoryId)fail('Repository identity changed.');
  if(branch===info.default_branch)fail('The GitHub default branch cannot be deleted. Choose another default on GitHub first.');
  const head=await currentRef(repo,branch,access);
  if(source==='github'&&head)return {ignored:true,message:'Branch exists again; stale deletion ignored.'};
  if(source==='portal'&&!head)source='github'; // finish cleanup after an interrupted ref deletion
  const stage=stagingEnvironments(pilot.record.data).find(s=>s.branch===branch);
  const now=new Date().toISOString(),id='branch-delete-'+createHash('sha256').update(pilot.record.metadata.uid+':'+branch+':'+(delivery||now)).digest('hex').slice(0,24);
  const duplicate=branchDeletions(pilot.record.data).find(r=>r.id===id);
  if(duplicate)return {deletion:duplicate.id,phase:duplicate.phase};
  const record={id,branch,source,delivery,phase:head?'deleting_ref':'awaiting_cleanup',sha:head?.object.sha,
   environment:stage?.name||pilot.project,staging:!!stage,stageFingerprint:fingerprint(stage),createdAt:now,updatedAt:now,message:'Branch deletion queued'};
  let queued=record;
  await update(pilot,data=>{
   const list=branchDeletions(data),duplicate=list.find(r=>r.id===id||(r.branch===branch&&!done.has(r.phase)));
   if(duplicate){queued=duplicate;return {branchDeletions:JSON.stringify(list)};}
   const active=list.filter(r=>!done.has(r.phase));if(active.length>=20)fail('Too many pending branch deletions. Finish cleanup before queuing another.');
   return {branchDeletions:JSON.stringify([...active,...list.filter(r=>done.has(r.phase)).slice(-30),record])};
  },5);
  return {deletion:queued.id,phase:queued.phase};
 }
 async function cleanDevelopment(pilot,record){
  // A live Development instance (development-instances.mjs) goes first; never delete the parent environment.
  await cleanupDevelopment(pilot,record.branch);
  const selector='hmlab.io/project='+pilot.project+',hmlab.io/build-record=true',ids=new Set();
  for(const meta of await metadataList(k,maps+'?labelSelector='+encodeURIComponent(selector))){
   const result=await k(maps+'/'+meta.metadata.name);
   if(result.status!==200)continue;
   const state=JSON.parse(result.data.data.state);
   if(state.project===pilot.project&&state.branch===record.branch&&state.development)ids.add(state.id);
  }
  const accepts=o=>o.metadata.labels?.['hmlab.io/project']===pilot.project&&o.metadata.labels?.['hmlab.io/build']==='true'&&
   [...ids].some(id=>o.metadata.name===id||o.metadata.name.startsWith(id+'-'));
  const selectorAll='hmlab.io/project='+pilot.project+',hmlab.io/build=true';
  for(const path of ['/apis/batch/v1/namespaces/'+settings.namespace+'/jobs','/api/v1/namespaces/'+settings.namespace+'/pods']){
   await removeMetadata(k,path,selectorAll,accepts);
   if((await metadataList(k,path+'?labelSelector='+encodeURIComponent(selectorAll))).some(accepts))fail('Waiting for Development check workloads to terminate.');
  }
  await removeMetadata(k,maps,selectorAll,accepts);
 }
 const disconnected=new Set();
 async function auditMissing(){
  if(!settings.branchDeletion?.reconcileMissing||Date.now()-lastAudit<60000)return;
  lastAudit=Date.now();
  for(const pilot of await projects()){
   if(!pilot.record.data.provisioned||pilot.record.data.deleting)continue;
   try{
    const access=await installationToken(pilot.record.data.fullName),repo=await ref(pilot,access),info=await apiRequest(repo,access);
    if(String(info.id)!==pilot.record.data.repositoryId)continue;
    const names=new Set();let complete=false;
    for(let page=1;page<=20;page++){
     const batch=await apiRequest(repo+'/branches?per_page=100&page='+page,access);
     if(!Array.isArray(batch))throw Error('Could not verify current GitHub branches.');
     for(const b of batch)names.add(b.name);
     if(batch.length<100){complete=true;break;}
    }
    if(!complete)continue; // incomplete inventory can never authorize deletion
    const candidates=new Set([...stagingEnvironments(pilot.record.data).filter(s=>s.configured&&!s.deleting).map(s=>s.branch),...await builds.developmentBranches(pilot.project)]);
    for(const branch of candidates){
     if(branch===pilot.record.data.branch||branch===info.default_branch||names.has(branch))continue;
     await request(pilot,branch,{source:'github',delivery:'audit:'+Date.now()});
    }
    disconnected.delete(pilot.project);
   }catch(error){
    // A creator whose GitHub must be reconnected: say so once, then skip quietly until they reconnect.
    if(error.reconnect){if(!disconnected.has(pilot.project)){disconnected.add(pilot.project);console.error('Missing-branch audit:',pilot.project,error.message);}}
    else console.error('Missing-branch audit:',pilot.project,error.message);
   }
  }
 }
 async function reconcile(){
  if(running)return;running=true;
  try{
   await auditMissing();
   for(const pilot of await projects()){
    if(pilot.record.data.deleting)continue;
    for(const record of branchDeletions(pilot.record.data).filter(r=>!done.has(r.phase))){
     await provisionOne(async()=>{
      try{
       const access=await installationToken(pilot.record.data.fullName),repo=await ref(pilot,access),info=await apiRequest(repo,access);
       if(record.branch===pilot.record.data.branch||record.branch===info.default_branch||String(info.id)!==pilot.record.data.repositoryId)fail('Protected branch or changed repository; cleanup paused.');
       const head=await currentRef(repo,record.branch,access);
       if(record.phase!=='cleaning'&&head&&record.phase!=='deleting_ref'){
        await save(pilot,record.id,{phase:'cancelled',message:'Branch was recreated before cleanup; environment kept.'});return [200,{}];
       }
       if(await builds.hasActive(pilot.project)||imports&&await imports.hasActive(pilot.project))return [202,{message:'Waiting for active build/import to finish safely.'}];
       if(record.phase==='deleting_ref'){
        if(head&&head.object.sha!==record.sha){await save(pilot,record.id,{phase:'cancelled',message:'Branch changed after confirmation; confirm deletion again.'});return [200,{}];}
        if(head)await apiRequest(repo+'/git/refs/heads/'+encodeURIComponent(record.branch),access,'DELETE');
        await save(pilot,record.id,{phase:'awaiting_cleanup',message:'GitHub branch removed; environment cleanup queued.'});return [202,{}];
       }
       const current=(await projects()).find(p=>p.stateName===pilot.stateName);
       if(!current||current.record.data.deleting)fail('Project changed; cleanup paused.');
       const stage=stagingEnvironments(current.record.data).find(s=>s.branch===record.branch);
       if(record.staging&&fingerprint(stage)!==record.stageFingerprint)fail('Staging reservation changed; cleanup paused.');
       if(record.staging){
        const marked=await save(current,record.id,{phase:'cleaning',message:'Removing Odoo, database, volumes and route.'},{stagingEnvironments:JSON.stringify(stagingEnvironments(current.record.data).filter(s=>!s.legacy).map(s=>s.branch===record.branch?{...s,deleting:'true'}:s))});
        if(branchDeletions(marked.record.data).find(r=>r.id===record.id)?.phase!=='cleaning')return [200,{}];
        await cleanup(stagingPilot(marked,{...stage,deleting:'true'}));
        await update(marked,data=>{
         if(done.has(branchDeletions(data).find(r=>r.id===record.id)?.phase))return {};
         if(fingerprint(stagingEnvironments(data).find(s=>s.branch===record.branch))!==record.stageFingerprint)fail('Staging reservation changed; cleanup paused.');
         return {stagingEnvironments:JSON.stringify(stagingEnvironments(data).filter(s=>!s.legacy&&s.branch!==record.branch)),
          ...(stage.legacy&&{stagingName:null,stagingBranch:null,stagingHost:null}),
          branchDeletions:JSON.stringify(branchDeletions(data).map(r=>r.id===record.id?{...r,phase:'completed',message:'Branch and its Odoo database, volumes and services removed.',updatedAt:new Date().toISOString()}:r))};
        });
       }else{
        await save(current,record.id,{phase:'cleaning',message:'Removing Development check artifacts.'});
        await cleanDevelopment(current,record);
        await save(current,record.id,{phase:'completed',message:'Development branch and its check artifacts removed. Production kept.'});
       }
       return [200,{}];
      }catch(error){
       try{await save(pilot,record.id,{message:'Cleanup paused: '+error.message});}catch{}
       return [202,{}]; // durable phase retries; never claim successful cleanup on failure
      }
     },pilot.project);
     return; // one cleanup at a time, bounded resource use
    }
   }
  }finally{running=false;}
 }
 return {request,reconcile};
}
