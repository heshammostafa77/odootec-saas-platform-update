import {createHash,randomBytes} from 'node:crypto';
import {backupStore} from './backup-s3.mjs';
import {ensureJobDatabasePolicy,jobDatabaseLabel} from './job-database-policy.mjs';
import {productionBranches} from './production-branch.mjs';
import {databaseTarget} from './shared-database.mjs';
const fail=(message,status=409)=>{const e=Error(message);e.status=status;throw e;};
export function projectBackups({kubernetes:k,config,projects,hasBuild,store,stages=async()=>[],now=()=>Date.now()}) {
  const settings=config.provisioning?.backups;
  if(!settings?.enabled)return null;
  if(!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(settings.bucket)||!/^[a-zA-Z0-9/_-]+$/.test(settings.prefix))throw Error('Invalid backup bucket or prefix');
  const s3=store||backupStore(settings), ns=config.provisioning.namespace;
  const core='/api/v1/namespaces/'+ns, batch='/apis/batch/v1/namespaces/'+ns;
  const checked=async(path,body,method,allowed=[200,201])=>{const r=await k(path,body,method);if(!allowed.includes(r.status))throw Error('Backup Kubernetes operation failed ('+r.status+')');return r.data;};
  const labels=project=>({'hmlab.io/project':project,'hmlab.io/backup-job':'true'});
  // Production, or one of its configured Staging environments (manual backups only; `stages` lists their pilots).
  // recordUid: the project record that took the backup (none before 2026-11-28); another uid is a deleted namesake's.
  const mine=(entry,pilot)=>!entry?.recordUid||entry.recordUid===pilot.record.metadata?.uid;
  // Production backups stay valid after a Production branch change: the branches that fed this Production before count.
  // Where the environment's database lives: its own CNPG cluster, or (SaaS Production) a shared server.
  const targetOf=pilot=>databaseTarget(pilot.project,pilot.parentStateName?null:pilot.record.data);
  // Backups name the database they came from: 'odoo' in an own cluster, the client's login on a shared server.
  // Both restore into the current database, so a client moved between the two keeps its backups.
  const databaseOf=(entry,pilot)=>entry.database==='odoo'||entry.database===targetOf(pilot).name;
  const branchOf=(entry,pilot)=>pilot.parentStateName?entry.branch===pilot.record.data.branch:productionBranches(pilot.record.data).includes(entry.branch);
  async function pilotFor(project,branch) {
    const pilot=(await projects()).find(p=>p.project===project);
    if(!pilot||pilot.parentStateName||pilot.record.data.deleting||!pilot.record.data.provisioned)fail('Production project is unavailable.',404);
    if(!branch||branch===pilot.record.data.branch)return pilot;
    const stage=(await stages(pilot)).find(s=>s.record.data.branch===branch);
    if(!stage||stage.record.data.deleting||!stage.record.data.provisioned)fail('Backups are available for Production and configured Staging environments.',400);
    return stage;
  }
  async function template(pilot,type,comment='',createdBy='') {
    const project=pilot.project;
    const data=pilot.record.data;
    const deployment=await checked('/apis/apps/v1/namespaces/'+ns+'/deployments/'+pilot.workloadDeployment);
    const target=targetOf(pilot);
    const cluster=await checked('/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+target.cluster);
    await ensureJobDatabasePolicy(k,ns,project,target.cluster);
    const secret=(name,key)=>({name,valueFrom:{secretKeyRef:{name:settings.existingSecret,key}}});
    return {metadata:{labels:labels(project)},spec:{backoffLimit:1,activeDeadlineSeconds:settings.timeoutSeconds||1800,ttlSecondsAfterFinished:604800,
      template:{metadata:{labels:{'hmlab.io/backup-job':'true','hmlab.io/backup-project':project,[jobDatabaseLabel]:project}},spec:{restartPolicy:'Never',automountServiceAccountToken:false,
        securityContext:{runAsUser:26,runAsGroup:26,fsGroup:26,runAsNonRoot:true,seccompProfile:{type:'RuntimeDefault'}},
        containers:[{name:'backup',image:settings.image||cluster.status?.image||cluster.spec.imageName||config.provisioning.postgresImage,
          command:['python3','/runner/backup.py'],securityContext:{readOnlyRootFilesystem:true,allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}},
          env:[...Object.entries({PGHOST:target.host,PGUSER:target.user,PGDATABASE:target.name,BACKUP_PROJECT:project,
            BACKUP_BRANCH:pilot.record.data.branch,ODOO_VERSION:pilot.record.data.odooVersion||'20.0',
            BACKUP_REVISION:deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'',BACKUP_TYPE:type,BACKUP_COMMENT:comment,...(createdBy&&{BACKUP_CREATED_BY:createdBy}),...(pilot.record.metadata?.uid&&{BACKUP_RECORD_UID:pilot.record.metadata.uid}),
            BACKUP_ENDPOINT:settings.endpoint,BACKUP_BUCKET:settings.bucket,BACKUP_REGION:settings.region||'us-east-1',BACKUP_PREFIX:settings.prefix,
            AWS_EC2_METADATA_DISABLED:'true',TMPDIR:'/work'}).map(([name,value])=>({name,value})),
            {name:'BACKUP_JOB_NAME',valueFrom:{fieldRef:{fieldPath:"metadata.labels['batch.kubernetes.io/job-name']"}}},
            {name:'PGPASSWORD',valueFrom:{secretKeyRef:{name:target.secret,key:'password'}}},
            secret('ACCESS_KEY_ID',settings.accessKeyIdKey||'ACCESS_KEY_ID'),secret('ACCESS_SECRET_KEY',settings.secretAccessKeyKey||'ACCESS_SECRET_KEY')],
          resources:{requests:{cpu:'50m',memory:'128Mi','ephemeral-storage':'256Mi'},limits:{cpu:'1',memory:'512Mi','ephemeral-storage':settings.scratchSize||'4Gi'}},
          volumeMounts:[{name:'worker',mountPath:'/runner',readOnly:true},{name:'work',mountPath:'/work'},...(settings.caSecret?[{name:'ca',mountPath:'/cert',readOnly:true}]:[])]}],
        volumes:[{name:'worker',configMap:{name:'project-backup-worker'}},{name:'work',emptyDir:{sizeLimit:settings.scratchSize||'4Gi'}},
          ...(settings.caSecret?[{name:'ca',secret:{secretName:settings.caSecret,items:[{key:settings.caKey||'ca.crt',path:'ca.crt'}]}}]:[])]}}}};
  }
  async function jobRows(project) {
    const jobs=await checked(batch+'/jobs?labelSelector='+encodeURIComponent('hmlab.io/backup-job=true,hmlab.io/project='+project));
    return jobs.items.map(j=>({id:j.metadata.name,createdAt:j.metadata.creationTimestamp,
      status:j.status?.succeeded?'completed':j.status?.failed&&!j.status?.active?'failed':'running',
      comment:j.spec.template.spec.containers[0].env.find(e=>e.name==='BACKUP_COMMENT')?.value||'',
      type:j.spec.template.spec.containers[0].env.find(e=>e.name==='BACKUP_TYPE')?.value||'automatic',
      createdBy:j.spec.template.spec.containers[0].env.find(e=>e.name==='BACKUP_CREATED_BY')?.value||''}));
  }
  async function list(project,branch) {
    const p=await pilotFor(project,branch),env=p.project,[entries,jobs,building]=await Promise.all([s3.list(env).then(all=>all.filter(e=>mine(e,p))),jobRows(env),
      // A running build or rollout also blocks Create Backup (create() refuses); the page says so up front.
      Promise.resolve(hasBuild(project)).then(Boolean,()=>false)]);
    const ids=new Set(entries.map(e=>e.id));
    if(p.parentStateName)return {schedule:'',timeZone:'UTC',retention:'Staging: no daily backups; manual and pre-import backups 7 days',staging:true,
      branch:p.record.data.branch,backups:[...entries.map(e=>({...e,status:'completed'})),...jobs.filter(j=>!ids.has(j.id)&&j.status!=='completed')].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
      includes:'Database, PostgreSQL-backed attachments and sessions',running:jobs.some(j=>j.status==='running'),building};
    return {schedule:settings.schedule||'0 1 * * *',timeZone:'UTC',retention:'7 daily, 4 weekly, 3 monthly; manual, pre-update and pre-import backups 7 days; Before Production branch change and Before upgrade backups 90 days',
      branch:p.record.data.branch,backups:[...entries.map(e=>({...e,status:'completed'})),...jobs.filter(j=>!ids.has(j.id)&&j.status!=='completed')].sort((a,b)=>b.createdAt.localeCompare(a.createdAt)),
      includes:'Database, PostgreSQL-backed attachments and sessions',running:jobs.some(j=>j.status==='running'),building};
  }
  function restorable(entry, pilot, retirement) {
    if (!entry || !mine(entry,pilot) || !/^[a-z0-9-]{1,63}$/.test(entry.id) || entry.project!==pilot.project ||
        !branchOf(entry,pilot) || !databaseOf(entry,pilot) ||
        entry.format!=='odoo-sql-zip' || entry.version!==pilot.record.data.odooVersion ||
        !/^[a-f0-9]{40}$/.test(entry.revision) || !/^[a-f0-9]{64}$/.test(entry.sha256) ||
        !Number.isSafeInteger(entry.size) || entry.size<=0 ||
        entry.size>(settings.importMaxUploadBytes || 2147483648) ||
        entry.key!==settings.prefix.replace(/\/$/,'')+'/'+pilot.project+'/'+entry.id+'.zip') return false;
    if (entry.type!=='final') return !retirement && ['automatic','manual','rollback','update','import','branch-change','upgrade'].includes(entry.type);
    const receipt=retirement?.backup;
    return retirement?.phase==='retired' && Boolean(retirement.verifiedAt) && Boolean(retirement.databaseUid) &&
      entry.databaseUid===retirement.databaseUid && receipt?.id===entry.id &&
      receipt.sha256===entry.sha256 && receipt.size===entry.size;
  }
  async function restoreSource(pilot, retirement, id) {
    if (!/^[a-z0-9-]{1,63}$/.test(id)) fail('Choose a valid backup.',422);
    const prefix=settings.prefix.replace(/\/$/,'')+'/'+pilot.project+'/'+id;
    const entry=await s3.json(prefix+'.json').catch(error=>{
      if (error.status===404) return null;
      throw error;
    });
    if (entry?.id!==id || !restorable(entry,pilot,retirement)) fail('This backup is unavailable for restore.',422);
    return {id, key:entry.key, sha256:entry.sha256, size:entry.size, revision:entry.revision};
  }
  async function subscriptionList(pilot,retirement) {
    const {project,record}=pilot;
    const retired=retirement?.phase==='retired';
    const receipt=retirement?.backup;
    const [entries,jobs]=await Promise.all([s3.list(project),retired ? [] : jobRows(project)]);
    const matching=entries.filter(entry=>entry.project===project && entry.branch===record.data.branch && mine(entry,pilot));
    if (receipt && !matching.some(entry=>entry.id===receipt.id)) {
      const prefix=settings.prefix.replace(/\/$/,'')+'/'+project+'/'+receipt.id;
      const entry=await s3.json(prefix+'.json').catch(()=>null);
      if (entry?.id===receipt.id && entry.project===project && entry.branch===record.data.branch &&
          entry.type==='final' && entry.key===prefix+'.zip') matching.push(entry);
    }
    const ids=new Set(matching.map(entry=>entry.id));
    const rows=[
      ...matching.map(entry=>({...entry,status:'completed'})),
      ...jobs.filter(job=>!ids.has(job.id) && job.status!=='completed')
    ];
    if(receipt && !ids.has(receipt.id)) rows.push({...receipt,type:'final',status:'unavailable'});
    return {backups:rows.sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt)).map(entry=>{
      const verified=receipt?.id===entry.id && entry.type==='final' && receipt.sha256===entry.sha256 && receipt.size===entry.size;
      return {
        id:entry.id,createdAt:entry.createdAt,type:entry.type,
        status:receipt?.id===entry.id && !verified ? 'unavailable' : entry.status,
        size:Number.isSafeInteger(entry.size) ? entry.size : null,
        ...(restorable(entry,pilot,retirement) && {restorable:true}),
        ...(verified && {sha256:receipt.sha256,verifiedAt:retirement.verifiedAt})
      };
    })};
  }
  // createdBy: the GitHub login of the person who asked for the backup (system backups have none).
  async function create(project,branch,comment='',createdBy='') {
    const p=await pilotFor(project,branch);
    if(p.record.data.saasRetirement)fail('Subscription retirement is in progress.');
    if(comment.length>200)fail('Use a backup comment of at most 200 characters.',422);
    if(createdBy&&!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(createdBy))fail('Invalid backup creator.',422);
    if(await hasBuild(project)||(await jobRows(p.project)).some(j=>j.status==='running'))fail('Wait for the current build or backup to finish.');
    const name='backup-'+p.project.slice(0,24)+'-'+Date.now().toString(36)+'-'+randomBytes(3).toString('hex');
    const object=await template(p,'manual',comment,createdBy);
    await checked(batch+'/jobs',{apiVersion:'batch/v1',kind:'Job',metadata:{...object.metadata,name},spec:object.spec},'POST');
    return {id:name,status:'running'};
  }
  async function finalJob(pilot,id,databaseUid) {
    const path=batch+'/jobs/'+id;
    let result=await k(path);
    if(result.status===404){
      const object=await template(pilot,'final','Final backup before subscription retirement');
      object.spec.template.spec.containers[0].env.push({name:'BACKUP_DATABASE_UID',value:databaseUid});
      await checked(batch+'/jobs',{apiVersion:'batch/v1',kind:'Job',metadata:{...object.metadata,name:id},spec:object.spec},'POST',[201,409]);
      return 'running';
    }
    if(result.status!==200 || result.data.metadata.labels?.['hmlab.io/project']!==pilot.project ||
       !result.data.spec.template.spec.containers[0].env.some(e=>e.name==='BACKUP_DATABASE_UID' && e.value===databaseUid))
      throw Error('Final backup job ownership could not be confirmed.');
    if(result.data.status?.succeeded) return 'completed';
    return result.data.status?.conditions?.some(c=>c.type==='Failed' && c.status==='True') ? 'failed' : 'running';
  }
  async function verifyFinal(pilot,id,databaseUid) {
    if(!/^final-[a-z0-9-]+-[a-f0-9]{12}$/.test(id)) throw Error('Invalid final backup ID.');
    const prefix=settings.prefix.replace(/\/$/,'')+'/'+pilot.project+'/'+id;
    const entry=await s3.json(prefix+'.json');
    if(entry.id!==id || entry.project!==pilot.project || entry.branch!==pilot.record.data.branch ||
       !databaseOf(entry,pilot) || entry.databaseUid!==databaseUid || entry.type!=='final' ||
       entry.format!=='odoo-sql-zip' || entry.key!==prefix+'.zip' ||
       !Number.isSafeInteger(entry.size) || entry.size<=0 || !/^[a-f0-9]{64}$/.test(entry.sha256))
      throw Error('Final backup metadata did not match the subscription database.');
    const remote=await s3.get(entry.key);
    if(remote.statusCode!==200){remote.destroy();throw Error('Final backup archive is unavailable.');}
    const digest=createHash('sha256');
    let size=0;
    for await(const block of remote){
      size+=block.length;
      if(size>entry.size) throw Error('Final backup archive size changed.');
      digest.update(block);
    }
    if(size!==entry.size || digest.digest('hex')!==entry.sha256) throw Error('Final backup checksum did not match.');
    return {id,createdAt:entry.createdAt,size,sha256:entry.sha256};
  }
  // Retired-subscription deletion (saas-retirement.mjs): read, verify and prune a project's stored backups.
  const entries=project=>s3.list(project);
  async function verifyEntry(project,entry) {
    const prefix=settings.prefix.replace(/\/$/,'')+'/'+project+'/';
    if(!entry || entry.project!==project || !/^[a-z0-9-]{1,63}$/.test(entry.id) || entry.key!==prefix+entry.id+'.zip' ||
       !Number.isSafeInteger(entry.size) || entry.size<=0 || !/^[a-f0-9]{64}$/.test(entry.sha256))
      throw Error('Backup metadata is incomplete.');
    const remote=await s3.get(entry.key);
    if(remote.statusCode!==200){remote.destroy();throw Error('Backup archive '+entry.id+' is unavailable.');}
    const digest=createHash('sha256');
    let size=0;
    for await(const block of remote){
      size+=block.length;
      if(size>entry.size) throw Error('Backup archive '+entry.id+' size changed.');
      digest.update(block);
    }
    if(size!==entry.size || digest.digest('hex')!==entry.sha256) throw Error('Backup archive '+entry.id+' checksum did not match.');
    return {id:entry.id,type:entry.type,createdAt:entry.createdAt,size,sha256:entry.sha256};
  }
  // Removes every stored object of the project except the listed backup IDs (archives, metadata and orphans).
  async function removeExcept(project,keepIds) {
    const prefix=settings.prefix.replace(/\/$/,'')+'/'+project+'/';
    const removed=new Set();
    for(const key of await s3.keys(prefix)){
      const id=key.slice(prefix.length).replace(/\.(zip|json)$/,'');
      if(keepIds.includes(id)) continue;
      await s3.remove(key);
      removed.add(id);
    }
    return removed.size;
  }
  async function download(project,branch,id,res) {
    const p=await pilotFor(project,branch),env=p.project;
    if(!/^[a-z0-9-]{1,63}$/.test(id||''))fail('Invalid backup identifier.',400);
    const entry=(await s3.list(env)).find(e=>e.id===id&&mine(e,p));
    if(!entry)fail('Completed backup not found.',404);
    const remote=await s3.get(entry.key);
    if(remote.statusCode!==200){remote.resume();fail('Backup archive is unavailable.',503);}
    res.writeHead(200,{'Content-Type':'application/zip','Content-Disposition':'attachment; filename="'+env+'-'+id+'.zip"',
      'Content-Length':String(entry.size),'X-Backup-SHA256':entry.sha256,'Cache-Control':'no-store'});
    remote.on('error',()=>res.destroy());res.on('close',()=>remote.destroy());remote.pipe(res);
  }
  let running=false;
  async function reconcile() {
    if(running)return;running=true;
    try {
      const catalog=(await projects()).filter(p=>!p.parentStateName&&p.record.data.provisioned&&!p.record.data.deleting && (!p.record.data.saasRestore || p.record.data.saasPhase==='ready'));
      const current=await checked(batch+'/cronjobs?labelSelector=hmlab.io/backup-schedule=true');
      for(const pilot of catalog){
        const jobTemplate=await template(pilot,'automatic','Automatic daily backup');
        const spec={schedule:settings.schedule||'0 1 * * *',timeZone:'Etc/UTC',concurrencyPolicy:'Forbid',startingDeadlineSeconds:3600,
          successfulJobsHistoryLimit:1,failedJobsHistoryLimit:3,jobTemplate};
        const hash=createHash('sha256').update(JSON.stringify(spec)).digest('hex');
        const name=pilot.project+'-daily',old=current.items.find(j=>j.metadata.name===name);
        const metadata={name,labels:{'hmlab.io/project':pilot.project,'hmlab.io/backup-schedule':'true'},annotations:{'hmlab.io/backup-spec':hash}};
        if(!old)await checked(batch+'/cronjobs',{apiVersion:'batch/v1',kind:'CronJob',metadata,spec},'POST',[201,409]);
        else if(old.metadata.annotations?.['hmlab.io/backup-spec']!==hash)await checked(batch+'/cronjobs/'+name,{metadata:{...metadata,resourceVersion:old.metadata.resourceVersion},spec},'PATCH');
      }
      for(const old of current.items)if(!catalog.some(p=>p.project===old.metadata.labels['hmlab.io/project'])){
        await checked(batch+'/cronjobs/'+old.metadata.name,{preconditions:{uid:old.metadata.uid}},'DELETE',[200,202,404]);
      }
      // Staging has no daily job to run the worker's pruning, so its backups (manual, pre-import) expire here after 7 days.
      const cutoff=now()-7*86400000;
      for(const pilot of catalog)for(const stage of await stages(pilot)){
        const prefix=settings.prefix.replace(/\/$/,'')+'/'+stage.project+'/';
        for(const entry of await s3.list(stage.project)){
          if(entry.type==='final'||!/^[a-z0-9-]{1,63}$/.test(entry.id||'')||!(Date.parse(entry.createdAt)<cutoff))continue;
          await s3.remove(prefix+entry.id+'.zip');await s3.remove(prefix+entry.id+'.json');
        }
      }
    } finally {running=false;}
  }
  // Backups stored under this name or its Staging names (a deleted project's name; audit run 3).
  async function nameHasBackups(name) {
    const base=settings.prefix.replace(/\/$/,'')+'/';
    if((await s3.keys(base+name+'/')).length)return true;
    // Only real Staging folders (<name>-stg-<12 hex>/), not another project whose name merely contains "-stg-".
    const staging=new RegExp('^'+base.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')+name+'-stg-[0-9a-f]{12}/');
    return (await s3.keys(base+name+'-stg-')).some(key=>staging.test(key));
  }
  return {list,subscriptionList,restoreSource,create,download,reconcile,template,finalJob,verifyFinal,entries,verifyEntry,removeExcept,nameHasBackups,running:async project=>(await jobRows(project)).some(job=>job.status==='running')};
}
