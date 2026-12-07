import { publicMessage, publicText } from './public-text.mjs';
import { odooRuntime } from './odoo-runtime.mjs';
import { setEnvironmentBackend, directHealthPath } from './project-envoy.mjs';
import {randomBytes} from 'node:crypto';
import {backupStore} from './backup-s3.mjs';
import {buildLock} from './builds.mjs';
import {projectSftpImports} from './project-sftp-imports.mjs';
import {subscriptionPaused,pausedAnnotation} from './subscriptions.mjs';
import {ensureJobDatabasePolicy,jobDatabaseLabel} from './job-database-policy.mjs';
import {UPGRADE_BACKUP_TYPE} from './production-upgrade.mjs';
import {importDisks} from './production-size.mjs';
import {quantity} from './staging-capacity.mjs';
import {importMemory} from './import-memory.mjs';
import {deploymentDatabase} from './shared-database.mjs';
const terminal=new Set(['completed','failed','rolled_back','recovery_required']);
const importPhases = {
  uploading: ['INFO', 'Uploading the backup ZIP to private storage.'],
  ssh_uploading: ['INFO', 'Waiting for the SFTP upload.'],
  ssh_transfer: ['INFO', 'Upload sealed. Copying to private storage and verifying the checksum.'],
  queued: ['INFO', 'Upload complete. Isolated validation is queued.'],
  validating: ['INFO', 'Restoring the ZIP into an isolated database for validation.'],
  ready: ['INFO', 'Validation passed. Waiting for confirmation to replace the database.'],
  quiescing: ['INFO', 'Replacement confirmed. Stopping application writes.'],
  backing_up: ['INFO', 'Application stopped. Creating the safety backup.'],
  applying: ['INFO', 'Safety backup complete. Restoring the validated database.'],
  starting: ['INFO', 'Database restored. Checking Odoo readiness.'],
  committing: ['INFO', 'Production is Ready on the restored data. Recording the change on GitHub.'],
  upgrade_quiescing: ['INFO', 'Production upgrade confirmed. Stopping Production for the final backup.'],
  upgrade_backup: ['INFO', 'Production stopped. Creating the final backup before the upgrade.'],
  upgrade_sending: ['INFO', 'Final backup stored. Sending it to Odoo\'s upgrade service.'],
  upgrade_waiting: ['INFO', 'Waiting for Odoo to return the upgraded database.'],
  completed: ['INFO', 'Database import completed and Odoo is ready.'],
  rolling_back: ['WARNING', 'Import or readiness failed. Restoring the safety backup.'],
  recovering: ['WARNING', 'Checking readiness of the original database.'],
  rolled_back: ['WARNING', 'Import rolled back and the original database is ready.'],
  failed: ['ERROR', 'Database import failed. See Backups for the operation status.'],
  recovery_required: ['ERROR', 'Recovery requires an administrator. Maintenance remains enabled.']
};

function importEvents(state) {
  const history = Array.isArray(state.logEvents) ? state.logEvents : [];
  return history.length ? history : [{ phase: state.phase, at: state.updatedAt || state.createdAt }];
}
const clone=x=>JSON.parse(JSON.stringify(x));
const fail=(message,status=409)=>{const e=Error(message);e.status=status;throw e;};
export function projectImports({kubernetes:k,catalogRequest=k,config,resolve,hasBuild,backups,store:providedStore,sftpClient,rollbackCommit,transfers,finishUpgrade}) {
  const settings=config.provisioning,storage=settings?.backups;
  if(!storage?.enabled)return null;
  const store=providedStore||backupStore(storage),ns=settings.namespace,core='/api/v1/namespaces/'+ns,maps=core+'/configmaps',batch='/apis/batch/v1/namespaces/'+ns;
  const checked=async(path,body,method,allowed=[200,201])=>{const r=await k(path,body,method);if(!allowed.includes(r.status))throw Error('Import Kubernetes operation failed ('+r.status+')');return r.data;};
  const path=s=>'/apis/apps/v1/namespaces/'+ns+'/deployments/'+s.environment+'-odoo';
  const memory=importMemory({kubernetes:k,namespace:ns,settings});
  const all=async()=> (await checked(maps+'?labelSelector=hmlab.io/import-record=true')).items;
  const save=async(record,s,phase,message)=>{
    const updatedAt = new Date().toISOString();
    const logEvents = importEvents(s);
    s = { ...s, phase, message, updatedAt,
      logEvents: [...logEvents, ...(phase === s.phase ? [] : [{phase, at:updatedAt}])].slice(-24) };
    await checked(maps+'/'+s.id,{metadata:{resourceVersion:record.metadata.resourceVersion},data:{state:JSON.stringify(s)}},'PATCH');
  };
  async function environment(project,branch){const p=await resolve(project,branch);if(!p||p.record.data.deleting||!p.record.data.provisioned||subscriptionPaused(p.record.data))fail('Choose an active Production or Staging environment.');return p;}
  async function hasActive(project){return(await all()).some(r=>{const s=JSON.parse(r.data.state);return s.project===project&&!terminal.has(s.phase)&&s.phase!=='ready';});}
  const reserving=new Set();
  async function reserve(project,branch,fields){
    if(reserving.has(project))fail('Another import is being prepared.');
    reserving.add(project);
    try {
      const pilot=await environment(project,branch);
      if(pilot.record.data.saasRestore && pilot.record.data.saasPhase!=='ready' && !fields.managedRestore)
        fail('This environment is reserved for its managed restore.');
      if(await hasBuild(project)||await hasActive(project))fail('Wait for the current build or import to finish.');
      const deployment=await checked('/apis/apps/v1/namespaces/'+ns+'/deployments/'+pilot.workloadDeployment);
      if(deployment.metadata.annotations?.[buildLock]||!deployment.status?.availableReplicas)fail(
        deployment.spec.template.metadata?.annotations?.['hmlab.io/git-revision']||deployment.metadata.annotations?.[buildLock]?'Wait until this environment is Ready.':
        'This environment has no successful build yet. Open its latest build, fix the error and rebuild, then upload the database.');
      const id=fields.managedRestore ? 'import-restore-'+project.slice(5) :
        'import-'+project.slice(0,20)+'-'+Date.now().toString(36)+'-'+randomBytes(3).toString('hex');
      const prefix=storage.prefix+'-imports/'+pilot.project+'/'+id;
      let s={id,project,branch,environment:pilot.project,host:pilot.host,staging:Boolean(pilot.parentStateName),version:pilot.record.data.odooVersion||'20.0',
        revision:deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'',previous:clone(deployment.spec),createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),
        prefix,sourceKey:prefix+'/source.zip',deploymentUID:deployment.metadata.uid,...fields};
      if(fields.sftp&&!s.deploymentUID)fail('Deployment identity could not be verified.');
      const record={apiVersion:'v1',kind:'ConfigMap',metadata:{name:id,labels:{'hmlab.io/import-record':'true','hmlab.io/project':pilot.project}},data:{state:JSON.stringify(s)}};
      const created=await checked(maps,record,'POST',fields.managedRestore?[201,409]:[201]);
      return {s,created};
    } finally {reserving.delete(project);}
  }
  async function assertTarget(s,pilot){
    if(pilot.project!==s.environment)fail('The import environment changed. Start a new import.');
    const deployment=await checked(path(s));
    if((s.deploymentUID&&deployment.metadata.uid!==s.deploymentUID)||deployment.metadata.annotations?.[buildLock]||
        (deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'')!==s.revision)
      fail('Code or deployment changed. Validate a new import against the current revision.');
    return deployment;
  }
  const sftpWorkspace={...storage};
  for(const field of ['importScratchSize','importMaxExpandedBytes','importDatabaseSize']){
    if(storage.sftp?.[field]!==undefined)sftpWorkspace[field]=storage.sftp[field];
  }
  const workspace=s=>s.sftp?sftpWorkspace:storage;
  const sftp=projectSftpImports({settings:storage.sftp,storage:sftpWorkspace,client:sftpClient,k,catalogRequest,maps,environment,reserve,state,save,all,store,assertTarget});
  async function start(project,branch,req){
    const length=Number(req.headers['content-length']);
    if(req.headers['content-type']?.split(';')[0]!=='application/zip'||!Number.isSafeInteger(length)||length<=0||length>(storage.importMaxUploadBytes||2147483648))fail('Upload an Odoo ZIP within the configured size limit.',422);
    const {s,created}=await reserve(project,branch,{phase:'uploading',message:'Uploading private import ZIP'});
    try{
      const uploaded=await store.upload(s.sourceKey,req,length,storage.importMaxUploadBytes||2147483648);
      s.sourceSha256=uploaded.sha256;s.size=uploaded.size;
      await save(created,s,'queued','Upload complete; isolated validation queued');
      return {id:s.id,phase:'queued'};
    }catch(error){await save(created,s,'failed',error.message);throw error;}
  }
  async function state(id){if(!/^import-[a-z0-9-]{1,55}$/.test(id||''))fail('Invalid import identifier.',400);return checked(maps+'/'+id);}
  // Restore a listed Production backup into Production or one of its Staging environments. The stored archive becomes
  // the import source (no upload); then the same isolated validation against the target's current code, confirmation,
  // fresh safety backup, apply, readiness and rollback on failure. The backup itself is never modified or deleted.
  // Into Staging, the Staging import path neutralizes it (crons, mail, payment providers off) like a fresh copy.
  async function restoreBackup(project,branch,backupId){
    const pilot=await environment(project,branch),staging=Boolean(pilot.parentStateName);
    const production=staging?await resolve(project,null,'production'):pilot;
    if(!production||production.parentStateName||(!staging&&branch!==production.record.data.branch))fail('Choose a Production backup of this project.',422);
    const source=await backups.restoreSource(production,null,backupId);
    const {s}=await reserve(project,branch,{phase:'queued',message:'Production backup '+backupId+' queued for isolated validation',
      restoreBackup:{id:backupId,revision:source.revision,...(staging&&{intoStaging:true})},sourceKey:source.key,sourceSha256:source.sha256,size:source.size});
    return {id:s.id,phase:'queued'};
  }
  // Upgrade rehearsal (docs/BRANCH-ODOO-VERSIONS.md): load the database Odoo upgraded in a test request
  // (upgrade-transfer.mjs `result`) into this project's rehearsal Staging, which runs that newer version. The same
  // isolated validation against the Staging's code, confirmation, safety backup, apply and rollback as any import; the
  // worker takes the dump out of the stored upgraded.tar.gz (checked by its sha256). Never into Production.
  async function restoreUpgrade(project,branch,source){
    const pilot=await environment(project,branch);
    if(!pilot.parentStateName||!pilot.stagingRehearsal)fail('Choose this project\'s upgrade rehearsal Staging.',422);
    if(String(pilot.record.data.odooVersion||'')!==source.target)fail('The rehearsal Staging runs Odoo '+(pilot.record.data.odooVersion||'?')+', not '+source.target+'.',422);
    const {s}=await reserve(project,branch,{phase:'queued',message:'Upgraded database '+source.id+' queued for isolated validation',
      upgradeResult:{id:source.id,member:source.member,target:source.target},sourceKey:source.key,sourceSha256:source.sha256,size:source.size});
    return {id:s.id,phase:'queued'};
  }
  // Production rollback "Code and data" (project-rollback.mjs): restore the update's Before update backup and deploy
  // the pod template that served before the update. The backup is validated against that previous code (not the
  // running code), then applied without a second confirmation (the user confirmed the rollback). On success the
  // rollback commit is added on GitHub (phase committing); on failure the safety backup and current code return.
  async function rollbackRestore(project,branch,{backupId,buildId,from,to,template,fullName,fromMessage,by}){
    const pilot=await environment(project,branch);
    if(pilot.parentStateName||branch!==pilot.record.data.branch||pilot.record.data.saasOrderId)fail('Code and data rollback is for this project’s Production only.',422);
    if(!template?.spec?.containers?.some(c=>c.name==='odoo')||template.metadata?.annotations?.['hmlab.io/git-revision']!==to)fail('The previous revision’s deployment is not recorded for this update.',422);
    const source=await backups.restoreSource(pilot,null,backupId);
    if(source.revision!==to)fail('The Before update backup was not taken on '+to.slice(0,7)+'.',422);
    const {s}=await reserve(project,branch,{phase:'queued',message:'Rollback to '+to.slice(0,7)+' queued: checking its Before update backup against that code',
      restoreBackup:{id:backupId,revision:source.revision},rollback:{buildId,from,to,template:clone(template),fullName,fromMessage:String(fromMessage||'').slice(0,200),by:by||''},
      sourceKey:source.key,sourceSha256:source.sha256,size:source.size});
    if(s.revision!==from){await save((await state(s.id)),s,'failed','Production is not running '+from.slice(0,7)+' any more. Nothing was changed.');fail('Production changed since the preview. Nothing was changed.');}
    return {id:s.id,phase:'queued'};
  }
  // Production upgrade (production-upgrade.mjs): the route checked the gate and built `template` (Production's pod
  // template with the rehearsal's image and code, builds.mjs upgradeTemplate). Phases upgrade_quiescing → upgrade_backup
  // (the final backup, also the safety backup) → upgrade_sending → upgrade_waiting → validating (on the new version and
  // code) → applying → starting → committing (record and GitHub). Until applying, a failure restarts Production unchanged.
  async function upgradeProduction(project,branch,{target,release,sha,stage,template,mode,by,fullName}){
    const pilot=await environment(project,branch);
    if(pilot.parentStateName||branch!==pilot.record.data.branch)fail('The upgrade is for this project\u2019s Production only.',422);
    if(!transfers)fail('Upgrades through Odoo are not enabled on this platform.',404);
    if(!template?.spec?.containers?.some(c=>c.name==='odoo')||template.metadata?.annotations?.['hmlab.io/git-revision']!==sha)fail('The rehearsal code could not be prepared for Production.',422);
    const {s}=await reserve(project,branch,{phase:'upgrade_quiescing',message:'Production upgrade to Odoo '+target+' confirmed: stopping Production for the final backup',
      productionUpgrade:{target,release,sha,stage,template:clone(template),mode:mode==='production'?'production':'test',by:String(by||'').slice(0,100),fullName,fromVersion:pilot.record.data.odooVersion||'20.0'}});
    return {id:s.id,phase:s.phase};
  }
  // The newest completed load of an upgraded database into `environment` (the rehearsal Staging), or null.
  async function upgradedLoad(environment){
    const loads=(await all()).map(r=>JSON.parse(r.data.state)).filter(s=>s.environment===environment&&s.phase==='completed'&&s.upgradeResult?.id)
      .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt));
    return loads[0]?{id:loads[0].id,transfer:loads[0].upgradeResult.id,target:loads[0].upgradeResult.target,at:loads[0].updatedAt}:null;
  }
  async function restoreManaged(project,branch,source) {
    const id='import-restore-'+project.slice(5);
    const result=await k(maps+'/'+id);
    if(result.status===404){
      const pilot=await environment(project,branch);
      if(!pilot.record.data.saasRestore || pilot.project!==project) fail('Choose a new managed restore instance.');
      await reserve(project,branch,{
        managedRestore:true,phase:'queued',message:'Backup verification queued',
        sourceKey:source.key,sourceSha256:source.sha256,size:source.size
      });
      return {phase:'queued'};
    }
    if(result.status!==200) throw Error('Could not check the managed restore import.');
    const data=JSON.parse(result.data.data.state);
    if(!data.managedRestore || data.project!==project || data.branch!==branch ||
        data.sourceKey!==source.key || data.sourceSha256!==source.sha256) fail('The restore import identity changed.');
    return {phase:data.phase,report:data.report};
  }
  async function list(project,branch){const pilot=await environment(project,branch);return {maxUploadBytes:storage.importMaxUploadBytes||2147483648,
    sftpEnabled:sftp?.allows(pilot)===true,
    imports:(await all()).map(r=>JSON.parse(r.data.state)).filter(s=>s.project===project&&s.branch===branch).sort((a,b)=>b.createdAt.localeCompare(a.createdAt)).slice(0,20)
      .map(({id,phase,message,createdAt,updatedAt,report,safetyBackupId,rollbackKey,environment,version,revision,size,restoreBackup,rollback,upgradeResult,productionUpgrade:u})=>({id,phase,message:publicMessage(message),createdAt,updatedAt,report,safetyBackupId:rollbackKey?safetyBackupId:undefined,environment,version,revision,size,restoredFrom:restoreBackup?.id,upgradedFrom:upgradeResult?.id,
        ...(u&&{productionUpgrade:{from:u.fromVersion,to:u.target,stage:u.stage,revision:u.sha,transfer:u.transfer,mode:u.mode,by:u.by,commit:u.commit,gitWarning:u.gitWarning&&publicText(u.gitWarning)}}),
        ...(rollback&&{rollback:{from:rollback.from,to:rollback.to,by:rollback.by,commit:rollback.commit,gitWarning:rollback.gitWarning&&publicText(rollback.gitWarning)}})}))};}
  async function log(project, branch, environment) {
    const states = (await all()).filter(record => record.metadata.labels?.['hmlab.io/import-record'] === 'true' &&
      record.metadata.labels?.['hmlab.io/project'] === environment).map(record => JSON.parse(record.data.state))
      .filter(state => state.project === project && state.branch === branch && state.environment === environment &&
        /^import-[a-z0-9-]{1,55}$/.test(state.id));
    const lines = states.sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 10)
      .flatMap(state => importEvents(state).slice(-24).flatMap(event => {
        if (!Object.hasOwn(importPhases, event.phase) || !Number.isFinite(Date.parse(event.at))) return [];
        const [level, message] = importPhases[event.phase];
        return [{ at: new Date(event.at).toISOString(), level, message, id: state.id }];
      })).sort((a,b)=>a.at.localeCompare(b.at))
      .map(event => event.at + ' ' + event.level + ' [' + event.id + '] ' + event.message);
    return { pod: null, logs: lines.join('\n'), context: 'Recent database imports',
      ...(!lines.length && {message:'No database import activity is available for this branch.'}) };
  }
  async function confirm(project,branch,id,confirmation){
    const record=await state(id),s=JSON.parse(record.data.state);
    if(s.project!==project||s.branch!==branch||s.phase!=='ready')fail('Choose a validated import for this environment.');
    if(confirmation!==s.environment)fail('Type the exact environment name to confirm database replacement.',422);
    const pilot=await environment(project,branch);
    await assertTarget(s,pilot);
    if(await hasActive(project)||await hasBuild(project))fail('Wait for the current build or import to finish.');
    if((await backups.list(project,pilot.parentStateName?undefined:branch)).running)fail('Wait until the current backup finishes.');
    const disks=await importDisks({k,ns,environment:s.environment,data:pilot.record.data,bytes:s.report?.databaseBytes,grow:false});
    if(disks.problem)fail(disks.problem);
    await save(record,s,'quiescing','Import confirmed; stopping application writes before the safety backup');
    return {id,phase:'quiescing'};
  }
  // The checked database decides the disks (importDisks in production-size.mjs). They grow while the application still
  // runs. Returns true when ready; otherwise stop() received the reason, or the next pass looks again.
  async function disksReady(record,s,stop){
    if(s.disksReady||!s.report?.databaseBytes)return true;
    const pilot=await environment(s.project,s.branch);
    const disks=await importDisks({k,ns,environment:s.environment,data:pilot.record.data,bytes:s.report.databaseBytes,grow:true});
    if(disks.problem){await stop(disks.problem);return false;}
    if(disks.waiting){
      if(!s.growingSince){s.growingSince=new Date().toISOString();await save(record,s,s.phase,disks.waiting);return false;}
      if(Date.now()-Date.parse(s.growingSince)<600000)return false;
      if(!disks.fits){await stop('The database disk did not finish growing in 10 minutes. Try again later or contact support.');return false;}
    }
    s.disksReady=true;return true;
  }
  // Scratch space of an import pod: the configured size, or more when the upload (check) or the checked database needs it.
  // Its dump holds attachments as text, about twice their size, and the restore keeps two copies.
  const scratch=(s,mode)=>{const base=workspace(s).importScratchSize||'10Gi',need=['apply','rollback','connect'].includes(mode)?4.5*(s.report?.databaseBytes||0):8*(s.size||0);
    return need>quantity(base)?Math.ceil(need/2**30)+'Gi':base;};
  const secrets=(s)=>[
    {name:'ACCESS_KEY_ID',valueFrom:{secretKeyRef:{name:storage.existingSecret,key:storage.accessKeyIdKey||'ACCESS_KEY_ID'}}},
    {name:'ACCESS_SECRET_KEY',valueFrom:{secretKeyRef:{name:storage.existingSecret,key:storage.secretAccessKeyKey||'ACCESS_SECRET_KEY'}}}
  ];
  function podBase(s,apply=false){const size=scratch(s,apply?'apply':'validate');return {restartPolicy:'Never',automountServiceAccountToken:false,
    securityContext:{runAsUser:26,runAsGroup:26,fsGroup:26,runAsNonRoot:true,seccompProfile:{type:'RuntimeDefault'}},
    imagePullSecrets:s.previous.template.spec.imagePullSecrets||[],
    volumes:[{name:'import-runner',configMap:{name:'project-import-worker'}},{name:'import-work',emptyDir:{sizeLimit:size}},
      ...(storage.caSecret?[{name:'import-ca',secret:{secretName:storage.caSecret,items:[{key:storage.caKey||'ca.crt',path:'ca.crt'}]}}]:[])]};}
  function common(s){return Object.entries({BACKUP_ENDPOINT:storage.endpoint,BACKUP_BUCKET:storage.bucket,BACKUP_REGION:storage.region||'us-east-1',IMPORT_ID:s.id,
    IMPORT_SOURCE_KEY:s.sourceKey,...((s.managedRestore||s.restoreBackup) && {IMPORT_SOURCE_SIZE:String(s.size)}),
    ...(s.upgradeResult && {IMPORT_SOURCE_SIZE:String(s.size),IMPORT_SOURCE_MEMBER:s.upgradeResult.member}),IMPORT_SOURCE_SHA256:s.sourceSha256,IMPORT_KEY_PREFIX:s.prefix,ODOO_VERSION:s.version,IMPORT_REVISION:s.revision,IMPORT_HOST:s.host,
    IMPORT_STAGING:s.staging?'true':'false',IMPORT_MANAGED_RESTORE:s.managedRestore?'true':'false',IMPORT_RESTORE_BACKUP:s.restoreBackup&&!s.staging?'true':'false',IMPORT_MAX_EXPANDED:String(Math.max(workspace(s).importMaxExpandedBytes||10737418240,Math.ceil(3*(s.report?.databaseBytes||0)))),TMPDIR:'/work',AWS_EC2_METADATA_DISABLED:'true',
    PGHOST:'127.0.0.1',PGUSER:'odoo',PGDATABASE:'odoo',PGPASSWORD:'unused-local-trust'}).map(([name,value])=>({name,value}));}
  const mounts=[{name:'import-runner',mountPath:'/import-runner',readOnly:true},{name:'import-work',mountPath:'/work'}];
  // Odoo 10 (odoo-runtime.mjs): the steps that run in the Odoo image use the Python 2.7 runner.
  const workerCommand=(s,mode)=>['validate','connect'].includes(mode)&&odooRuntime(s.version).legacy
    ?['python','/import-runner/import10.py',mode]:['python3','/import-runner/import.py',mode];
  function worker(s,name,image,mode,env=[],volumeMounts=mounts){return {name,image,command:workerCommand(s,mode),env:[...new Map([...common(s),...env].map(e=>[e.name,e])).values()],volumeMounts,
    resources:{requests:{cpu:'100m',memory:'256Mi','ephemeral-storage':s.sftp&&['download','validate','apply','rollback'].includes(mode)?workspace(s).importScratchSize:'256Mi'},limits:{cpu:'2',memory:'1Gi','ephemeral-storage':scratch(s,mode)}},
    securityContext:{readOnlyRootFilesystem:true,allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}}};}
  async function job(record,type){
    // Code and data rollback: validate and apply with the previous revision's code; return to the safety backup with the current code.
    // Production upgrade: validate and apply on the new version with the rehearsal's code; return with the previous code.
    const u=record.productionUpgrade;
    const s=record.rollback&&type!=='rollback'?{...record,revision:record.rollback.to,previous:{...record.previous,template:record.rollback.template}}:
      u&&type!=='rollback'?{...record,version:u.target,revision:u.sha,previous:{...record.previous,template:u.template}}:record;
    const app=s.previous.template.spec.containers.find(c=>c.name==='odoo');
    // The environment's database as Odoo connects to it: its own cluster (odoo), or its login and database on a
    // shared SaaS server (docs/SAAS-SHARED-DATABASE.md).
    const live=deploymentDatabase(app.env);
    if(live.shared&&(!live.host?.endsWith('-rw')||!live.secret))fail('The environment database could not be determined.',409);
    const target=live.shared?{...live,cluster:live.host.slice(0,-3)}:{host:s.environment+'-db-rw',user:'odoo',name:'odoo',secret:s.environment+'-db-app',cluster:s.environment+'-db'};
    const pilot=await environment(s.project,s.branch),cluster=await checked('/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+target.cluster);
    const pgImage=storage.image||cluster.status?.image||settings.postgresImage;
    const codeVolumes=s.previous.template.spec.volumes.filter(v=>['module','custom-addon','runner','bundle','source'].includes(v.name));
    const codeMounts=app.volumeMounts.filter(v=>['module','custom-addon','source'].includes(v.name));
    const odooEnv=[{name:'HOST',value:'127.0.0.1'},{name:'USER',value:'odoo'},{name:'PASSWORD',value:'unused-local-trust'},
      {name:'HMLAB_SESSION_DSN',value:'postgresql://odoo@127.0.0.1:5432/odoo'},
      {name:'IMPORT_ADDONS_PATH',value:app.args.find(x=>x.startsWith('--addons-path='))?.slice(14)||'/mnt/extra-addons'},
      {name:'BUILD_WEB_MODULE',value:pilot.record.data.odooEdition==='Enterprise'?'web_enterprise':'web'}];
    const pod=podBase(s,type!=='validate');pod.volumes.push(...codeVolumes);
    const ca=storage.caSecret?[{name:'import-ca',mountPath:'/cert',readOnly:true}]:[];
    if(type==='validate'){
      pod.volumes.push({name:'checkdb',emptyDir:{sizeLimit:workspace(s).importDatabaseSize||'10Gi'}});
      const source=s.previous.template.spec.initContainers?.find(c=>c.name==='source');
      pod.initContainers=[...(source?[clone(source)]:[]),worker(s,'download',pgImage,'download',secrets(s),[...mounts,...ca]),
        {name:'postgres',image:pgImage,restartPolicy:'Always',command:['sh','-ec','initdb -D /checkdb/data -U odoo -A trust --encoding=UTF8 --locale=C.UTF-8; exec postgres -D /checkdb/data -h 127.0.0.1 -k /checkdb -c shared_buffers=64MB'],
          volumeMounts:[{name:'checkdb',mountPath:'/checkdb'}],resources:{requests:{cpu:'50m',memory:'128Mi',...(s.sftp&&{'ephemeral-storage':workspace(s).importDatabaseSize||'10Gi'})},limits:{cpu:'1',memory:'512Mi',...(s.sftp&&{'ephemeral-storage':workspace(s).importDatabaseSize||'10Gi'})}},
          startupProbe:{exec:{command:['pg_isready','-h','127.0.0.1','-U','odoo','-d','postgres']},periodSeconds:2,failureThreshold:60},
          // Pod Security restricted (hmlab-projects) refuses the whole pod without this.
          securityContext:{readOnlyRootFilesystem:true,allowPrivilegeEscalation:false,capabilities:{drop:['ALL']}}},
        worker(s,'restore-test',pgImage,'restore-test'),worker(s,'validate',app.image,'validate',odooEnv,[...mounts,...codeMounts])];
      pod.containers=[worker(s,'publish',pgImage,'publish',secrets(s),[...mounts,...ca])];
    }else{
      const archiveKey=type==='apply'?s.prefix+'/validated.zip':s.rollbackKey;
      const archiveSha=type==='apply'?s.report.sha256:s.rollbackSha;
      const database=[{name:'PGHOST',value:target.host},{name:'PGUSER',value:target.user},{name:'PGDATABASE',value:target.name},
        {name:'PGPASSWORD',valueFrom:{secretKeyRef:{name:target.secret,key:'password'}}},
        {name:'IMPORT_APPLY_KEY',value:archiveKey},{name:'IMPORT_APPLY_SHA256',value:archiveSha}];
      const source=s.previous.template.spec.initContainers?.find(c=>c.name==='source');
      pod.initContainers=[...(source?[clone(source)]:[]),worker(s,'restore',pgImage,type,[...database,...secrets(s)],[...mounts,...ca])];
      pod.containers=[worker(s,'connect',app.image,'connect',[
        ...database,...app.env.filter(e=>['HOST','USER','PASSWORD','HMLAB_DATABASE','HMLAB_SESSION_DSN','HMLAB_CONNECT_PASSWORD'].includes(e.name)),
        ...(s.managedRestore&&type==='apply'?['LOGIN','PASSWORD'].map(key=>({
          name:'SAAS_'+key,valueFrom:{secretKeyRef:{name:s.environment+'-connect',key:'saas-'+key.toLowerCase()}}
        })):[]),odooEnv.find(e=>e.name==='IMPORT_ADDONS_PATH')],[...mounts,...codeMounts])];
    }
    const labels={'hmlab.io/import-job':'true'};
    if(type!=='validate'){
      await ensureJobDatabasePolicy(k,ns,s.environment,target.cluster);
      labels['hmlab.io/import-apply']='true';
      labels[jobDatabaseLabel]=s.environment;
    }
    await checked(batch+'/jobs',{apiVersion:'batch/v1',kind:'Job',metadata:{name:s.id+'-'+type,labels:{'hmlab.io/project':s.environment}},spec:{backoffLimit:0,activeDeadlineSeconds:storage.importTimeoutSeconds||1800,ttlSecondsAfterFinished:3600,
      template:{metadata:{labels},spec:pod}}},'POST',[201,409]);
  }
  async function jobState(id){const r=await checked(batch+'/jobs/'+id);return r.status?.succeeded?'passed':r.status?.conditions?.some(c=>c.type==='Failed'&&c.status==='True')?'failed':'running';}
  async function jobError(id){const pods=await checked(core+'/pods?labelSelector='+encodeURIComponent('job-name='+id));const pod=pods.items[0];if(!pod)return 'The import stopped before reporting a result (it may have timed out). Try again; if it keeps happening, contact support.';
    const c=[...(pod.status.initContainerStatuses||[]),...(pod.status.containerStatuses||[])].find(c=>c.state?.terminated?.exitCode&&c.name!=='postgres');
    if(!c)return 'Import job failed or timed out.';
    const log=await k(core+'/pods/'+pod.metadata.name+'/log?container='+c.name+'&tailLines=10',undefined,'GET',{plainText:true});return String(log.data).slice(-2500);}
  async function deployment(s,replicas,unlock=false,template){const d=await checked(path(s));if(d.metadata.annotations?.[buildLock]&&d.metadata.annotations[buildLock]!==s.id)fail('Another operation owns this environment');
    await checked(path(s),{metadata:{resourceVersion:d.metadata.resourceVersion,annotations:{[buildLock]:unlock?null:s.id,...(unlock?{[pausedAnnotation]:'false'}:{})}},spec:{replicas,...(template&&{template})}},'PATCH');}
  async function route(s,maintenance){await setEnvironmentBackend(k,ns,s.environment,(maintenance || s.managedRestore)?'build-maintenance':s.environment+'-odoo');}

  // Production upgrade stopped before its database changed: Production restarts unchanged on its old code (recovering).
  const upgradeSafePhases=new Set(['upgrade_quiescing','upgrade_backup','upgrade_sending','upgrade_waiting','validating']);
  async function stopUpgrade(record,s,message){s.failure=message;s.noDatabaseChange=true;await deployment(s,s.previous.replicas);
    return save(record,s,'recovering','Production upgrade stopped before the database changed; restarting Production unchanged');}
  async function healthy(s){const d=await checked(path(s));if(d.status?.observedGeneration!==d.metadata.generation||d.status?.availableReplicas!==s.previous.replicas||d.status?.updatedReplicas!==s.previous.replicas)return false;
    try{const r=await fetch('http://'+s.environment+'-odoo.'+ns+'.svc'+directHealthPath(d),{signal:AbortSignal.timeout(5000),redirect:'manual'});await r.body?.cancel();return r.status===200;}catch{return false;}}
  async function step(record){const s=JSON.parse(record.data.state);if(terminal.has(s.phase)||s.phase==='ready')return;
    if(s.phase==='uploading'){if(Date.now()-Date.parse(s.createdAt)>1800000)await save(record,s,'failed','Upload did not complete. Retry with a new ZIP.');return;}
    if(s.phase==='ssh_transfer'){
      if(!sftp||s.sftp.resumeUntil<=Date.now())return save(record,s,'failed','SSH upload expired before storage transfer completed.');
      return sftp.transfer(record,s);
    }
    if(s.phase==='upgrade_quiescing'){
      const d=await checked(path(s));if((d.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'')!==s.revision||await hasBuild(s.project))return save(record,s,'failed','Production changed before the upgrade started. Nothing was changed.');
      await deployment(s,0);await route(s,true);
      const pods=await checked(core+'/pods?labelSelector='+encodeURIComponent('hmlab.io/project='+s.environment));
      if(pods.items.some(p=>!p.metadata.labels['hmlab.io/build']&&p.spec.containers.some(c=>c.name==='odoo')&&!['Succeeded','Failed'].includes(p.status.phase)))return;
      s.safetyBackupId=s.id+'-final';return save(record,s,'upgrade_backup','Production stopped. Creating the final backup before the upgrade');
    }
    if(s.phase==='upgrade_backup'){
      const pilot=await environment(s.project,s.branch),spec=await backups.template(pilot,UPGRADE_BACKUP_TYPE,'Before upgrade to Odoo '+s.productionUpgrade.target,s.productionUpgrade.by);
      await checked(batch+'/jobs',{apiVersion:'batch/v1',kind:'Job',metadata:{...spec.metadata,name:s.safetyBackupId},spec:spec.spec},'POST',[201,409]);
      const result=await jobState(s.safetyBackupId);if(result==='running')return;
      if(result==='failed'){console.error('Upgrade final backup failed:',s.id,(await jobError(s.safetyBackupId)).slice(-500));
        return stopUpgrade(record,s,'The final backup could not be stored, so nothing was sent to Odoo and Production was not changed.');}
      const metadata=await store.json(storage.prefix+'/'+s.environment+'/'+s.safetyBackupId+'.json');s.rollbackKey=metadata.key;s.rollbackSha=metadata.sha256;
      return save(record,s,'upgrade_sending','Final backup stored. Sending it to Odoo\'s upgrade service');
    }
    if(s.phase==='upgrade_sending'){
      const pilot=await environment(s.project,s.branch),u=s.productionUpgrade;
      // Idempotent: a request already made from this backup (a save that failed after the Job was created) is reused.
      const sent=(await transfers.list(pilot)).transfers.find(t=>t.backup===s.safetyBackupId)||
        await transfers.start(pilot,{version:u.target,backupId:s.safetyBackupId,by:u.by,mode:u.mode});
      u.transfer=sent.id;u.sentAt=new Date().toISOString();
      return save(record,s,'upgrade_waiting','Final backup sent to Odoo as a '+u.mode+' request ('+sent.id+'). Waiting for the upgraded database; Production stays in maintenance');
    }
    if(s.phase==='upgrade_waiting'){
      const pilot=await environment(s.project,s.branch),u=s.productionUpgrade;
      const t=(await transfers.list(pilot)).transfers.find(item=>item.id===u.transfer);
      if(!t)return stopUpgrade(record,s,'The upgrade request '+u.transfer+' is no longer listed. Production was not changed.');
      if(t.status==='running')return;
      if(t.status==='failed')return stopUpgrade(record,s,'Odoo did not return an upgraded database'+(t.error?': '+t.error:'.')+' Production was not changed.');
      const result=await transfers.result(pilot,u.transfer);
      if(result.target!==u.target)return stopUpgrade(record,s,'Odoo returned a database for '+result.target+', not '+u.target+'. Production was not changed.');
      s.sourceKey=result.key;s.sourceSha256=result.sha256;s.size=result.size;s.upgradeResult={id:result.id,member:result.member,target:result.target};
      await job(s,'validate');
      return save(record,s,'validating','Odoo returned the upgraded database. Checking it on Odoo '+u.target+' with the code of '+u.stage+' in an isolated database');
    }
    if(s.phase==='queued'){await job(s,'validate');return save(record,s,'validating','Restoring and validating the ZIP in an isolated database');}
    if(s.phase==='validating'){
      const result=await jobState(s.id+'-validate');if(result==='failed')return s.productionUpgrade?stopUpgrade(record,s,'The upgraded database did not pass the check on Odoo '+s.productionUpgrade.target+': '+await jobError(s.id+'-validate')):save(record,s,'failed',await jobError(s.id+'-validate'));if(result!=='passed')return;
      s.report=await store.json(s.prefix+'/report.json');
      // Production is still in maintenance and the final backup is the safety backup: replace now.
      if(s.productionUpgrade&&!await disksReady(record,s,message=>stopUpgrade(record,s,message+' Production was not changed.')))return;
      if(s.productionUpgrade)return save(record,s,'applying','The upgraded database passed the check. Replacing Production\'s database');
      if(s.managedRestore||s.rollback){
        await assertTarget(s,await environment(s.project,s.branch));
        if(await hasBuild(s.project)||(await backups.list(s.project,s.branch)).running)return;
        return save(record,s,'quiescing',s.rollback?'Backup check passed on '+s.rollback.to.slice(0,7)+'. Production enters maintenance for the rollback.':'Validation passed. Restoring into the new managed instance.');
      }
      return save(record,s,'ready','Validation passed. Review the report and confirm the environment name before replacement.');
    }
    if(s.phase==='quiescing'){
      const d=await checked(path(s));if((d.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'')!==s.revision||await hasBuild(s.project))return save(record,s,'failed','Deployment changed before import. Upload and validate again.');
      if(!s.disksReady&&s.report?.databaseBytes){
        if(await disksReady(record,s,message=>save(record,s,'failed',message+' The database was not changed.')))await save(record,s,'quiescing','Disks are ready. Stopping application writes before the safety backup');
        return;
      }
      await deployment(s,0);await route(s,true);
      const pods=await checked(core+'/pods?labelSelector='+encodeURIComponent('hmlab.io/project='+s.environment));
      if(pods.items.some(p=>!p.metadata.labels['hmlab.io/build']&&p.spec.containers.some(c=>c.name==='odoo')&&!['Succeeded','Failed'].includes(p.status.phase)))return;
      // More memory for the import (import-memory.mjs): planned and saved first, so a retry never raises twice.
      if(memory.enabled&&!s.memoryPlanned){s.memoryPlanned=true;s.memoryRaise=await memory.plan(s.environment);
        return save(record,s,'quiescing',s.memoryRaise?'Application stopped. Raising memory limits for the import':'Application stopped');}
      if(s.memoryRaise){await memory.apply(s.environment,s.memoryRaise);if(!await memory.databaseReady(s.environment,s.memoryRaise))return;}
      s.safetyBackupId=s.id+'-safety';await save(record,s,'backing_up','Application stopped. Creating a fresh full safety backup before replacement');return;
    }
    if(s.phase==='backing_up'){
      const pilot=await environment(s.project,s.branch),spec=await backups.template(pilot,s.staging?'rollback':'import',s.rollback?'Before rollback to '+s.rollback.to.slice(0,8):'Before import '+s.id);
      await checked(batch+'/jobs',{apiVersion:'batch/v1',kind:'Job',metadata:{...spec.metadata,name:s.safetyBackupId},spec:spec.spec},'POST',[201,409]);
      const result=await jobState(s.safetyBackupId);if(result==='running')return;
      // Staging and Production safety backups use the normal backup prefix (the storage key is scoped to it).
      if(result==='failed'){console.error('Import safety backup failed:',s.id,(await jobError(s.safetyBackupId)).slice(-500));
        s.failure='The safety backup could not be stored, so the database was not replaced; the environment kept running unchanged. Try again later or contact support.';s.noDatabaseChange=true;await deployment(s,s.previous.replicas);return save(record,s,'recovering','Safety backup failed; restarting the unchanged database');}
      const prefix=storage.prefix+'/'+s.environment+'/'+s.safetyBackupId;
      const metadata=await store.json(prefix+'.json');s.rollbackKey=metadata.key;s.rollbackSha=metadata.sha256;
      await save(record,s,'applying','Safety backup complete. Restoring the validated database');return;
    }
    if(s.phase==='applying'){
      await job(s,'apply');const result=await jobState(s.id+'-apply');if(result==='running')return;
      if(result==='failed'){s.failure=await jobError(s.id+'-apply');await save(record,s,'rolling_back','Import failed. Restoring the full safety backup');return;}
      // The restore is done: the database goes back to its own limit before Odoo starts, so it restarts while stopped.
      if(s.memoryRaise?.database)await memory.restore(s.environment,{database:s.memoryRaise.database});
      await deployment(s,s.previous.replicas,false,s.rollback?.template||s.productionUpgrade?.template);return save(record,s,'starting',s.rollback?'Before update backup restored and '+s.rollback.to.slice(0,7)+' deployed. Checking Odoo readiness':
        s.productionUpgrade?'Upgraded database restored and Odoo '+s.productionUpgrade.target+' deployed. Checking Odoo readiness':'Database restored. Checking Odoo readiness');
    }
    if(s.phase==='starting'){
      if(await healthy(s)){await route(s,false);await deployment(s,s.previous.replicas,true);
        if(s.rollback)return save(record,s,'committing','Production is Ready on '+s.rollback.to.slice(0,7)+' with the restored data. Adding the rollback commit on GitHub');
        if(s.productionUpgrade)return save(record,s,'committing','Production is Ready on Odoo '+s.productionUpgrade.target+'. Recording the new version and adding the upgrade commit on GitHub');
        return save(record,s,'completed','Database imported successfully. Odoo is Ready.');}
      if(Date.now()-Date.parse(s.updatedAt)>180000){s.failure='Imported database did not pass Odoo readiness';await deployment(s,0);return save(record,s,'rolling_back','Readiness failed. Restoring the safety backup');}return;
    }
    if(s.phase==='committing'&&s.productionUpgrade){
      // The project record must say what runs (a failure is retried); a GitHub refusal is reported, not rolled back.
      const u=s.productionUpgrade;
      try{u.commit=await finishUpgrade(s);}
      catch(error){if(!error.status)throw error;u.gitWarning='Production runs Odoo '+u.target+' with the code of '+u.stage+' ('+u.sha.slice(0,7)+'), but '+s.branch+' on GitHub does not have it yet: '+error.message+
        ' Merge '+u.stage+' into '+s.branch+' so the next build keeps the upgraded code.';}
      return save(record,s,'completed',u.commit?'Production upgraded to Odoo '+u.target+'. Upgrade commit '+u.commit.slice(0,7)+' added to '+s.branch+' on GitHub.':u.gitWarning);
    }
    if(s.phase==='committing'){
      // Git must match what runs, or the next push would build on the update's code. Production already runs the
      // previous revision on the restored data, so a GitHub refusal is reported, not rolled back.
      try{s.rollback.commit=await rollbackCommit(s);}
      catch(error){if(!error.status)throw error;s.rollback.gitWarning='Production runs '+s.rollback.to.slice(0,7)+' on the restored data, but GitHub still has '+s.rollback.from.slice(0,7)+': '+error.message+
        ' Push a revert of '+s.rollback.from.slice(0,7)+' so the next build does not bring it back.';}
      return save(record,s,'completed',s.rollback.commit?'Rolled back code and data to '+s.rollback.to.slice(0,7)+'. Rollback commit '+s.rollback.commit.slice(0,7)+' added on GitHub.':s.rollback.gitWarning);
    }
    if(s.phase==='rolling_back'){
      await deployment(s,0);const pods=await checked(core+'/pods?labelSelector='+encodeURIComponent('hmlab.io/project='+s.environment));if(pods.items.some(p=>p.spec.containers.some(c=>c.name==='odoo')&&!['Succeeded','Failed'].includes(p.status.phase)))return;
      await job(s,'rollback');const result=await jobState(s.id+'-rollback');if(result==='running')return;
      if(result==='failed')return save(record,s,'recovery_required','Rollback failed. Maintenance remains enabled; administrator recovery required.');
      await deployment(s,s.previous.replicas,false,s.rollback||s.productionUpgrade?s.previous.template:undefined);return save(record,s,'recovering','Safety backup restored; checking the original Odoo database');
    }
    if(s.phase==='recovering'){
      if(await healthy(s)){await route(s,false);await deployment(s,s.previous.replicas,true);return save(record,s,s.noDatabaseChange?'failed':'rolled_back',s.failure||'Original database restored');}
      if(Date.now()-Date.parse(s.updatedAt)>180000)return save(record,s,'recovery_required','Original database failed readiness; maintenance remains enabled.');
    }
  }
  let running=false;
  async function reconcile(){if(running)return;running=true;try{
    const records=await all();const record=records.find(r=>{const s=JSON.parse(r.data.state);return !terminal.has(s.phase)&&!['ready','uploading','ssh_uploading','upgrade_waiting'].includes(s.phase);})||records.find(r=>JSON.parse(r.data.state).phase==='uploading');
    // A Production upgrade waits hours for Odoo: polled on every pass, without holding the one-at-a-time slot.
    for(const item of [record,...records.filter(r=>JSON.parse(r.data.state).phase==='upgrade_waiting')].filter(Boolean))try{await step(item);}catch(error){const s=JSON.parse(item.data.state);console.error('Import reconciliation:',s.id,error.message);
      if(s.productionUpgrade&&upgradeSafePhases.has(s.phase))await stopUpgrade(item,s,error.status?error.message:'The upgrade stopped on an internal error ('+String(error.message).slice(0,200)+'). Production was not changed.').catch(e=>console.error('Upgrade stop:',s.id,e.message));
      else if(['queued','validating'].includes(s.phase))await save(item,s,'failed',error.message);}
    for(const record of records){const s=JSON.parse(record.data.state);
      // Finished imports put back the memory limits they raised; repeated each pass until it succeeds (also after a
      // portal restart). Recovery required keeps them for the administrator.
      if(s.memoryRaise&&!s.memoryRestored&&['completed','failed','rolled_back'].includes(s.phase)){
        try{await memory.restore(s.environment,s.memoryRaise);s.memoryRestored=true;await save(record,s,s.phase,s.message);}
        catch(error){console.error('Import memory restore:',s.id,error.message);}
        continue;
      }
      if(s.phase==='ssh_uploading'&&s.sftp.resumeUntil<=Date.now()){
        await save(record,s,'failed','SSH upload expired.');
        continue;
      }
      if(s.phase!=='recovery_required'&&(terminal.has(s.phase)||s.phase==='ready')&&Date.now()-Date.parse(s.createdAt)>7*86400000){for(const file of ['source.zip','validated.zip','report.json'])await store.remove(s.prefix+'/'+file);await checked(maps+'/'+s.id,{preconditions:{uid:record.metadata.uid}},'DELETE',[200,202,404]);}}
  }finally{running=false;}}
  return {start,list,log,confirm,reconcile,hasActive,sftp,restoreManaged,restoreBackup,restoreUpgrade,rollbackRestore,upgradeProduction,upgradedLoad};
}
