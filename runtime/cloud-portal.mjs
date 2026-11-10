import {routePaths} from './cloud-envoy.mjs';
// Actual packaged portal integration. Defaults accept only in-memory services.
// The separate pilot entry point supplies branded native adapters after activation.
import {isLiveServices} from './cloud-live-io.mjs';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createHash} from 'node:crypto';
import {githubRoutes} from './github.mjs';
import {subscriptions,expired} from './subscriptions.mjs';
import {buildPipeline as buildFactory,buildLock} from './builds.mjs';
import {projectBackups as backupFactory} from './project-backups.mjs';
import {projectImports as importFactory} from './project-imports.mjs';
import {projectShell as shellFactory} from './project-shell.mjs';
import {provisionProject as baseProvision} from './project-workload.lab.mjs';
import {createCloudCoordinator} from './cloud-provisioner.mjs';
import {createBuildCoordinator,environmentResources,primaryEpoch,maintenance,conditionalPatch} from './cloud-lifecycle.mjs';
import {createDeletionCoordinator} from './cloud-deletion.mjs';
import {admitCloud,revalidateReservations} from './cloud-capacity.mjs';
import {renderEnvironment,schedulingSpec,boundBuildSpec,hash} from './cloud-workloads.mjs';
import {blocked,getObject,listAll} from './cloud-snapshot.mjs';
const issued=new WeakSet();
export const isPortalAdapter=x=>issued.has(x);
export const isPortalSimulation=x=>issued.has(x)&&x.mode==='in-memory-test';
export const cloudPortalLive=()=>blocked('CLOUD_DISABLED','Live cloud portal transport remains disabled');
const label='odoo-platform.io/installation',reservation='odoo-platform.io/reservation';
const terminal=new Set(['succeeded','failed','superseded','rolled_back']);
const fail=(message,status=409)=>{const e=Error(message);e.status=status;throw e;};
const copy=structuredClone;

export function portalSimulation(options) {
  let {descriptor,transport,http,store,exec,c,holder,metrics,probe,credentials,html=''}=options;
  const live=isLiveServices(options);
  if(!live&&(transport?.kind!=='in-memory-test'||http?.kind!=='in-memory-test'||store?.kind!=='in-memory-test'||exec?.kind!=='in-memory-test'))cloudPortalLive();
  if(descriptor.productionTransportEnabled!==false||descriptor.providerAcceptance!==false||descriptor.context!==transport.context||c.clusterUID!==transport.clusterUID)fail('Saved target identity differs');
  const config=copy(descriptor.config);config.enabled=true;
  if(config.provisioning.proxy?.mode&&config.provisioning.proxy.mode!=='envoy-only')fail('Fresh cloud portal requires Envoy-only routing');
  config.provisioning.proxy={maxUploadMiB:128,...config.provisioning.proxy,mode:'envoy-only'};
  if(config.installation!==c.installation||config.provisioning.namespace!==c.namespace||config.provisioning.storageClass!==c.policy.storageClass||!config.platformNamespace||new URL(config.origin).protocol!=='https:')fail('Portal and coordinator targets differ');
  if(config.provisioning.buildsEnabled!==true)fail('Cloud builds must use the checked pipeline');
  const cap=descriptor.capacity;
  if(!cap||cap.maxStagingPerProject!==c.policy.maxPerProject||cap.maxStagingTotal!==c.policy.maxTotal||cap.maxAgeSeconds!==c.policy.maxAgeSeconds||hash(cap.reserve)!==hash(c.policy.reserve))fail('Selected capacity policy differs from the coordinator');
  if(!credentials?.projectKey||!credentials.sessionKey)fail('Fresh in-memory signing credentials required');
  if(store.endpoint!==config.provisioning.backups.endpoint||store.bucket!==config.provisioning.backups.bucket)fail('Object store target differs from selected backup settings');
  const selectedStore=store;
  const prefix=config.provisioning.backups.prefix;
  const validKey=key=>typeof key==='string'&&!key.split('/').some(x=>!x||x==='.'||x==='..')&&[prefix+'/',prefix+'-imports/',prefix+'-import-rollback/'].some(p=>key.startsWith(p));
  store={kind:'in-memory-test',
    list:async project=>{if(!/^[a-z0-9][a-z0-9-]{0,62}$/.test(project))fail('Invalid backup project');const rows=await selectedStore.list(project);if(rows.some(r=>r.project!==project||r.key!==prefix+'/'+project+'/'+r.id+'.zip'||!r.versionId))fail('Backup inventory escaped the selected project');return rows;},
    get:(key,...args)=>{if(!validKey(key))fail('Object key escaped selected prefix');return selectedStore.get(key,...args);},
    upload:(key,...args)=>{if(!validKey(key))fail('Object upload escaped selected prefix');return selectedStore.upload(key,...args);},
    json:(key,...args)=>{if(!validKey(key))fail('Metadata escaped selected prefix');return selectedStore.json(key,...args);},
    remove:()=>fail('Object version cleanup requires separate review')};
  const ns=c.namespace,core='/api/v1/namespaces/'+ns,maps=core+'/configmaps',raw=transport.request;
  const owned=o=>o?.metadata?.namespace===ns&&o.metadata.labels?.[label]===c.installation&&!o.metadata.deletionTimestamp;
  const coordinator=createCloudCoordinator({transport,metrics,c,holder,baseProvision,buildFactory,now:transport.now});
  const deletion=createDeletionCoordinator({coordinator});
  const scope=new AsyncLocalStorage(),controlScope=new AsyncLocalStorage();
  async function exclusive(fn){const current=scope.getStore();if(current){await current.assertHeld();return fn(current);}return coordinator.exclusive(s=>scope.run(s,()=>fn(s)));}
  const control=fn=>exclusive(()=>controlScope.run(true,fn));
  async function verifyTarget(){const system=await getObject(raw,'/api/v1/namespaces/kube-system');if(system.metadata.uid!==c.clusterUID)fail('Target cluster identity changed');}
  async function kubernetes(path,body,method=body?'POST':'GET',options){
    await verifyTarget();const url=new URL(path,'https://api.invalid'),parts=url.pathname.split('/');
    const index=parts.indexOf('namespaces'),namespace=index>=0?parts[index+1]:null;
    if(![ns,config.platformNamespace].includes(namespace))fail('Portal request escaped selected namespaces',403);
    if(method==='GET'){
      if(url.pathname.includes('/secrets')&&!options?.metadataOnly)fail('Portal cannot read Secret contents',403);
      if(url.searchParams.has('labelSelector'))url.searchParams.set('labelSelector',url.searchParams.get('labelSelector')+','+label+'='+c.installation);
      const result=await raw(url.pathname+url.search,undefined,'GET',options);
      if(result.status===200&&result.data?.metadata?.uid&&result.data.kind!=='Namespace'&&result.data.metadata.labels?.[label]!==c.installation)fail('Foreign object is not a project resource');
      return result;
    }
    if(namespace!==ns)fail('Portal writes are restricted to the projects namespace',403);
    let wanted=copy(body);
    if(method==='POST'){
      if(!['ConfigMap','Job','CronJob','NetworkPolicy'].includes(wanted?.kind))fail('Unexpected portal create',403);
      wanted.metadata={...wanted.metadata,namespace:ns,labels:{...wanted.metadata.labels,[label]:c.installation,...(wanted.data?.name&&wanted.metadata.labels?.['hmlab.io/project-record']==='true'?{'hmlab.io/project':wanted.data.name}:{})}};
      if(wanted.kind==='ConfigMap'&&wanted.metadata.labels?.['hmlab.io/project']&&wanted.metadata.labels?.['hmlab.io/project-record']!=='true'&&!wanted.metadata.ownerReferences){
        const journal=await getObject(raw,maps+'/'+c.journalName);
        if(journal.metadata.uid!==c.journalUID||journal.metadata.labels?.[label]!==c.installation)fail('Reservation journal identity changed');
        const entry=JSON.parse(journal.data.journal).entries[wanted.metadata.labels['hmlab.io/project']];
        if(!entry||entry.phase==='deleted'||entry.deletion)fail('Environment does not own this metadata');
        wanted.metadata.labels[reservation]=entry.token;wanted.metadata.ownerReferences=[{apiVersion:'v1',kind:'ConfigMap',name:entry.stateName,uid:entry.stateUID}];
      }
      const existing=await getObject(raw,url.pathname+'/'+wanted.metadata.name,true);
      if(existing&&!owned(existing))fail('Existing resource belongs to another installation');
    } else {
      const old=await getObject(raw,url.pathname,true);if(!old)return {status:404};
      if(!owned(old))fail('Object ownership changed');
      if(controlScope.getStore()&&['Deployment','HTTPRoute'].includes(old.kind)){
        const session=scope.getStore();if(!session)fail('Control change requires the shared coordinator');
        const project=old.metadata.labels?.['hmlab.io/project'],entry=copy((await session.locked()).data.entries[project]);
        if(!entry||entry.deletion||entry.recovery||entry.activeBuild||entry.manualActive||entry.manualEpoch)fail('Build, import, deletion or recovery blocks environment controls');
        await environmentResources(session,entry);
        if(![entry.deploymentPath,...routePaths(session.c,entry)].includes(url.pathname)||old.metadata.uid!==entry.objectUIDs[url.pathname]||old.metadata.labels?.[reservation]!==entry.token||!old.metadata.ownerReferences?.some(r=>r.uid===entry.stateUID))fail('Control object identity changed');
      }

      if(method==='PATCH'||method==='PUT'){
        if(wanted.metadata?.resourceVersion&&wanted.metadata.resourceVersion!==old.metadata.resourceVersion)fail('Resource version changed');
        wanted.metadata={...wanted.metadata,uid:old.metadata.uid,resourceVersion:old.metadata.resourceVersion};
      } else if(method==='DELETE'){
        if(wanted.preconditions?.uid&&wanted.preconditions.uid!==old.metadata.uid)fail('Deletion UID changed');
        wanted={...wanted,preconditions:{uid:old.metadata.uid,resourceVersion:old.metadata.resourceVersion}};
      } else fail('Unexpected portal method',403);
    }
    return raw(url.pathname+url.search,wanted,method,options);
  }
  async function stateFor(pilot){
    const path=maps+'/'+pilot.stateName;let state=await getObject(raw,path,true);
    if(!state&&pilot.parentStateName){
      const parent=await getObject(raw,maps+'/'+pilot.parentStateName);if(!owned(parent))fail('Parent ownership differs');
      const labels={[label]:c.installation,'hmlab.io/project':pilot.project};
      const result=await raw(maps,{apiVersion:'v1',kind:'ConfigMap',metadata:{name:pilot.stateName,namespace:ns,labels,ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:parent.metadata.name,uid:parent.metadata.uid}]},data:{...pilot.record.data,name:pilot.project}},'POST');
      if(![201,409].includes(result.status))fail('Could not reserve owned Staging state');state=await getObject(raw,path);
    }
    if(!owned(state)||state.metadata.labels?.['hmlab.io/project']!==pilot.project)fail('Project state is foreign or changed');
    return {...pilot,record:{...state,data:{...state.data,...(pilot.parentStateName?{name:pilot.record.data.name}:{})}}};
  }
  let builds,backupRaw,importsRaw;
  const cloud={mode:live?'pilot-live':'in-memory-test',platformNamespace:config.platformNamespace,fetch:(...args)=>http.fetch(...args),
    routeAllowed(req){const u=new URL(req.url,'https://portal.invalid');if(live&&req.method==='POST'&&u.pathname==='/api/projects'){const name=u.searchParams.get('newRepository')||u.searchParams.get('name')?.split('/').pop();if(!name?.startsWith('pilot-'))return false;}return !(u.pathname==='/api/projects'&&req.method==='PATCH'&&u.searchParams.has('rename'));},
    async admit({project,production=false}){
      return coordinator.exclusive(async s=>{
        const pilot={project:project+'-preview',stateName:'project-'+project+'-preview',workloadNamespace:ns,workloadDeployment:project+'-preview-odoo',host:project+'-preview.'+config.provisioning.baseDomain,
          record:{metadata:{namespace:ns,uid:'preview-'+project,labels:{[label]:c.installation,'hmlab.io/project':project+'-preview'}},data:{name:project,odooRelease:'20-community',proxyMode:'envoy-only'}}};
        const compiled=await renderEnvironment({baseProvision,buildFactory,config,pilot,key:credentials.projectKey,sourceProject:production?undefined:project,state:pilot.record,contract:descriptor.contracts[production?'production':'staging']});
        const plan=admitCloud(await s.snapshot((await s.locked()).data.entries),compiled.demand,c.policy,s.now());
        return {simulation:!live,expiresAt:plan.expiresAt};
      });
    },
    async provision(pilot,key,sourceProject){
      const actual=await stateFor(pilot);
      const result=await coordinator.provision({config,pilot:actual,key,sourceProject,contract:descriptor.contracts[sourceProject?'staging':'production']});
      if(!result.receiptPersisted)fail('Waiting for owned bound CSI storage; retry provisioning');
      const db=await getObject(raw,'/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+pilot.project+'-db');
      if(!db.status?.conditions?.some(x=>x.type==='Ready'&&x.status==='True'))fail('Waiting for database readiness; retry provisioning');
      return result;
    },
    async delete(pilot){const entry=await coordinator.exclusive(async s=>copy((await s.locked()).data.entries[pilot.project]));if(!entry)fail('Environment reservation missing');const result=await deletion.step(pilot.project,entry.stateUID);if(!result.complete)fail('Cleanup is waiting for owned resources or CSI disappearance');return result;},
    async ensureDns(host){
      if(!host.endsWith('.'+config.provisioning.baseDomain)||host.split('.').length!==config.provisioning.baseDomain.split('.').length+1)fail('DNS host escaped selected base domain');
      const proof=await http.dns({host,...descriptor.dns,clusterUID:c.clusterUID});
      if(proof.clusterUID!==c.clusterUID||proof.host!==host||proof.matchesGateway!==true||proof.tlsCovered!==true)fail('DNS/TLS target verification failed');
    },
    async releaseDns(host){await cloud.ensureDns(host);return {sharedWildcardPreserved:true};},
    builds(options){
      const rawBuild=buildFactory({...options,fetchImpl:cloud.fetch});
      const safe=createBuildCoordinator({...options,coordinator,buildFactory:opts=>buildFactory({...opts,fetchImpl:cloud.fetch}),probe});
      builds={...rawBuild,
        async enqueue(pilot,event,live,development){
          if(pilot.stagingPending){
            const actual=await stateFor(pilot);const token=hash({installation:c.installation,stateUID:actual.record.metadata.uid,environment:pilot.project}).slice(0,32);
            const queue=buildFactory({...options,kubernetes:async(path,body,method)=>{
              if(body?.kind==='ConfigMap')body={...body,metadata:{...body.metadata,namespace:ns,labels:{...body.metadata.labels,[label]:c.installation,[reservation]:token},ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:actual.stateName,uid:actual.record.metadata.uid}]}};
              return kubernetes(path,body,method);
            }});return queue.enqueue(pilot,event,live,development);
          }
          return safe.enqueue(await stateFor(pilot),event,live,development);
        },
        async retry(){fail('Cloud retries require a new signed push; recovery is never automatically unlocked');},
        async refresh(){
          const records=await listAll(raw,maps+'?labelSelector='+encodeURIComponent('hmlab.io/build-record=true,'+label+'='+c.installation));
          for(const record of records){const state=JSON.parse(record.data.state);if(terminal.has(state.phase))continue;
            const env=await options.resolveEnvironment(state);if(!env||env.stagingPending)continue;
            await safe.step(state.environment,state.id);break;}
        }};return builds;
    },
    backups(options){backupRaw=backupFactory({...options,kubernetes:manualK,store});
      const wrapped=wrapManual(backupRaw);
      wrapped.reconcile=()=>exclusive(async()=>{
        for(const pilot of await options.projects()){
          if(pilot.parentStateName||!pilot.record.data.provisioned||pilot.record.data.deleting||expired(pilot.record.data))continue;
          const instant=new Date((transport.now?.()??Date.now()/1000)*1000);
          const schedule=/^(\d{1,2}) (\d{1,2}) \* \* \*$/.exec(config.provisioning.backups.schedule||'0 1 * * *');
          if(!schedule||Number(schedule[1])>59||Number(schedule[2])>23)fail('Only explicit daily UTC backup schedules are supported');
          if(instant.getUTCHours()*60+instant.getUTCMinutes()<Number(schedule[2])*60+Number(schedule[1]))continue;
          const day=instant.toISOString().slice(0,10).replaceAll('-','');
          const name='backup-auto-'+pilot.project.slice(0,24)+'-'+day;
          const path='/apis/batch/v1/namespaces/'+ns+'/jobs';
          if(await getObject(raw,path+'/'+name,true))continue;
          const template=await backupRaw.template(pilot,'automatic','Automatic daily backup');
          await manualK(path,{apiVersion:'batch/v1',kind:'Job',metadata:{...template.metadata,name},spec:template.spec},'POST');
        }
      });return wrapped;},
    imports(options){importsRaw=importFactory({...options,kubernetes:manualK,backups:backupRaw,store,fetchImpl:cloud.fetch});return wrapManual(importsRaw);},
    shell(options){return shellFactory({...options,openExec:input=>exec.open(input)});}
  };
  issued.add(cloud);
  function wrapManual(factory){return factory&&Object.fromEntries(Object.entries(factory).map(([name,fn])=>[name,(...args)=>exclusive(()=>fn(...args))]));}
  async function manualK(path,body,method=body?'POST':'GET',options){
    const session=scope.getStore();if(!session)fail('Manual operation requires the shared coordinator');
    await session.assertHeld();
    if(method==='GET')return kubernetes(path,body,method,options);
    // Native CronJobs cannot bypass shared capacity/epoch admission. The portal
    // scheduler creates each daily job explicitly under this coordinator.
    if(body?.kind==='CronJob'||path.includes('/cronjobs'))fail('Uncoordinated CronJob creation is disabled');
    return manualMutation(session,path,body,method,options);
  }
  async function manualMutation(session,path,body,method,options){
    // The safety wrapper is implemented below, separately from HTTP dispatch.
    return guardManual({session,path,body,method,options,raw,kubernetes,config,probe});
  }
  const sub=subscriptions(config,kubernetes);
  const subscriptionAdmin={...sub,refresh:()=>control(()=>sub.refresh())};
  const baseHandler=githubRoutes({config,credentials,kubernetes,html,cloud,projectSubscriptions:subscriptionAdmin});
  const handler=Object.assign((req,...args)=>{
    const url=new URL(req.url,'https://portal.invalid');
    return req.method==='PATCH'&&url.pathname==='/api/projects'&&url.searchParams.has('workers')?control(()=>baseHandler(req,...args)):baseHandler(req,...args);
  },baseHandler);
  return {handler,config,coordinator,cloud,kubernetes,subscriptions:subscriptionAdmin,providerAcceptance:false,productionTransportEnabled:live};
}

// Manual backup/import writes are allowed only through the same owned journal.
function wantedImportConflict(body,entry){
  if(!entry.manualActive||body?.kind!=='Job')return false;
  return ![entry.manualActive.id+'-validate',entry.manualActive.id+'-safety',entry.manualActive.id+'-apply',entry.manualActive.id+'-rollback'].includes(body.metadata.name);
}
async function guardManual({session,path,body,method,options,raw,kubernetes,config,probe}) {
  const current=method==='POST'?null:await getObject(raw,path,true);
  const project=body?.metadata?.labels?.['hmlab.io/project']||current?.metadata.labels?.['hmlab.io/project'];
  if(!project)fail('Manual operation has no owned environment');
  const entry=copy((await session.locked()).data.entries[project]);
  if(!entry||entry.deletion||entry.recovery||entry.activeBuild)fail('Build, deletion or recovery blocks manual operations');
  const resources=await environmentResources(session,entry);
  if(wantedImportConflict(body,entry))fail('Another import owns this environment');
  if(current&&current.kind==='ConfigMap'&&!current.metadata.ownerReferences?.some(r=>r.uid===entry.stateUID))fail('Manual record parent identity differs');
  let wanted=copy(body);
  const isImport=wanted?.metadata?.labels?.['hmlab.io/import-record']==='true'||current?.metadata?.labels?.['hmlab.io/import-record']==='true';
  if(isImport&&wanted?.data?.state){
    const state=JSON.parse(wanted.data.state);
    if(entry.manualActive&&entry.manualActive.id!==state.id)fail('Another import owns this environment');
    if(!['completed','rolled_back','failed','ready'].includes(state.phase)){
      entry.manualActive={id:state.id,phase:state.phase};await session.store(entry);
    }
  }
  const liveImport=path===resources.p.deployment||routePaths(session.c,entry).includes(path)||current?.data?.state&&['quiescing','backing_up','applying','starting','rolling_back','recovering','recovery_required'].includes(JSON.parse(current.data.state).phase);
  if(liveImport||wanted?.kind==='Job'&&!wanted.metadata.name.endsWith('-validate')){
    const epoch=await primaryEpoch(session,entry,resources.db,probe);
    if(entry.manualEpoch&&hash(epoch)!==hash(entry.manualEpoch)){
      entry.recovery={reason:'Primary changed during manual operation',manual:true};await session.store(entry);await maintenance(session,entry);
      if(entry.manualActive){
        const record=await getObject(raw,resources.p.maps+'/'+entry.manualActive.id,true);
        if(record&&record.metadata.ownerReferences?.some(r=>r.uid===entry.stateUID))await conditionalPatch(session,resources.p.maps+'/'+entry.manualActive.id,record,{data:{state:JSON.stringify({...JSON.parse(record.data.state),phase:'recovery_required',message:'Primary changed; administrator recovery required'})}});
      }
      fail('Primary changed; manual recovery required');
    }
    if(liveImport&&!entry.manualEpoch){entry.manualEpoch=epoch;await session.store(entry);}
    if(wanted?.kind==='Job'){
      wanted.spec.template.spec=pinManual(wanted.spec.template.spec,epoch);
    }
  }
  if(wanted?.kind==='Job'){
    wanted.spec.template.spec=boundBuildSpec(wanted.spec.template.spec,config.provisioning);
    const settings=config.provisioning.backups;
    const context={clusterUID:session.c.clusterUID,stateUID:entry.stateUID,databaseUID:entry.databaseUID,buildRecordUID:entry.stateUID,
      buildId:'build-'+hash(wanted.metadata.name).slice(0,32),revision:resources.deployment.spec.template.metadata.annotations?.['hmlab.io/git-revision']||'0'.repeat(40),environment:project,kind:'rollback'};
    const env={CLOUD_MANUAL_CONTEXT:JSON.stringify(context),CLOUD_ARCHIVE_MAX_BYTES:String(config.provisioning.buildSnapshots.maxArchiveBytes),CLOUD_BACKUP_PREFIX:settings.prefix,
      CLOUD_BACKUP_CA_SHA256:settings.caSHA256||'system',CLOUD_BACKUP_CA_REF:settings.caSecret?settings.caSecret+'/'+settings.caKey:'system'};
    for(const container of [...wanted.spec.template.spec.containers,...(wanted.spec.template.spec.initContainers||[])])
      container.env=[...(container.env||[]),...Object.entries(env).map(([name,value])=>({name,value}))];
    const pod=wanted.spec.template.spec;
    if(config.provisioning.imagePullSecret)pod.imagePullSecrets=[{name:config.provisioning.imagePullSecret}];
    const allowedImages=new Set([config.provisioning.odooImage,config.provisioning.postgresImage,settings.image,...(config.provisioning.odooReleases||[]).map(r=>r.image)]);
    if(pod.hostNetwork||pod.hostPID||pod.hostIPC||pod.nodeName||pod.automountServiceAccountToken!==false||pod.volumes?.some(v=>v.persistentVolumeClaim||v.hostPath)||[...pod.containers,...(pod.initContainers||[])].some(c=>!allowedImages.has(c.image)||c.securityContext?.privileged||c.securityContext?.allowPrivilegeEscalation))fail('Manual Job escaped its reviewed image, scratch or security profile');
    const operation=path+'/'+wanted.metadata.name,old=entry.manualJobs?.[operation];
    const demand={id:'manual-'+wanted.metadata.name,role:'manual',volumes:0,claimIds:[],spec:schedulingSpec(wanted.spec.template.spec)};
    const snapshot=await session.snapshot((await session.locked()).data.entries);
    if(!old){snapshot.reservations.push({id:demand.id,namespace:session.c.namespace,pods:[demand],claims:[]});revalidateReservations(snapshot,session.c.policy,session.now());
      entry.manualJobs={...entry.manualJobs,[operation]:{name:wanted.metadata.name,demand,status:'reserved'}};await session.store(entry);}
    else {if(hash(old.demand)!==hash(demand))fail('Manual Job resources or epoch changed');revalidateReservations(snapshot,session.c.policy,session.now());}
    wanted.metadata={...wanted.metadata,namespace:session.c.namespace,labels:{...wanted.metadata.labels,[label]:session.c.installation,[reservation]:entry.token},ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:entry.stateName,uid:entry.stateUID}]};
    wanted.spec.template.metadata={...wanted.spec.template.metadata,labels:{...wanted.spec.template.metadata?.labels,...wanted.metadata.labels}};
    const fingerprint=hash(wanted.spec);wanted.metadata.annotations={...wanted.metadata.annotations,'odoo-platform.io/manual-intent':fingerprint};
    const exists=await getObject(raw,operation,true);
    if(exists){if(exists.metadata.annotations?.['odoo-platform.io/manual-intent']!==fingerprint||exists.metadata.labels?.[label]!==session.c.installation||old?.uid&&old.uid!==exists.metadata.uid||!exists.metadata.ownerReferences?.some(r=>r.uid===entry.stateUID))fail('Manual Job identity changed');entry.manualJobs[operation].uid=exists.metadata.uid;entry.manualJobs[operation].status='created';await session.store(entry);return {status:201,data:exists};}
    const result=await kubernetes(path,wanted,method,options);
    if(result.status===201){entry.manualJobs[operation].uid=result.data.metadata.uid;entry.manualJobs[operation].status='created';await session.store(entry);}return result;
  }
  if(wanted?.kind==='ConfigMap')wanted.metadata={...wanted.metadata,namespace:session.c.namespace,labels:{...wanted.metadata.labels,[label]:session.c.installation,[reservation]:entry.token},ownerReferences:[{apiVersion:'v1',kind:'ConfigMap',name:entry.stateName,uid:entry.stateUID}]};
  const result=await kubernetes(path,wanted,method,options);
  if([200,201].includes(result.status)&&isImport&&wanted?.data?.state&&['completed','rolled_back','failed','ready'].includes(JSON.parse(wanted.data.state).phase)){delete entry.manualEpoch;delete entry.manualActive;await session.store(entry);}
  return result;
}
function pinManual(spec,epoch){
  spec=copy(spec);
  for(const container of [...(spec.containers||[]),...(spec.initContainers||[])]){
    const remote=container.env?.some(e=>['PGHOST','HOST'].includes(e.name)&&e.value&&!['127.0.0.1','localhost'].includes(e.value));
    if(!remote)continue;
    container.env=container.env.filter(e=>!['PGHOSTADDR','CLOUD_PRIMARY'].includes(e.name));
    container.env.push({name:'PGHOSTADDR',value:epoch.address},{name:'CLOUD_PRIMARY',value:JSON.stringify(epoch)});
    for(const env of container.env){if(['HOST','PGHOST'].includes(env.name))env.value=epoch.address;if(env.name==='HMLAB_SESSION_DSN')env.value='postgresql://odoo:$(PASSWORD)@'+(epoch.address.includes(':')?'['+epoch.address+']':epoch.address)+':5432/odoo';}
  }
  return spec;
}

// Name used by the separately activated native server; simulation API remains compatible.
export const createPortalRuntime=portalSimulation;
