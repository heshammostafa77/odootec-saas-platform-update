// Adapter around the preserved workload builder and the real build Job factory.
import {isDeepStrictEqual} from 'node:util';
import {createHash} from 'node:crypto';
import {blocked} from './cloud-snapshot.mjs';
import {snapshotSettings} from './cloud-build-snapshots.mjs';
export const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
export const copy=o=>structuredClone(o);
export const installationLabel='odoo-platform.io/installation';
export const reservationLabel='odoo-platform.io/reservation';
export function boundBuildSpec(spec,settings) {
  spec=copy(spec);
  for(const container of [...(spec.containers||[]),...(spec.initContainers||[])]) {
    const scratch=container.name==='postgres' ? settings.buildTestDatabaseSize||'4Gi' : '128Mi';
    container.resources??={};container.resources.requests??={};container.resources.limits??={};
    container.resources.requests['ephemeral-storage']??=scratch;
    container.resources.limits['ephemeral-storage']??=scratch;
  }
  return spec;
}
export function schedulingSpec(spec) {
  const container=c=>({name:c.name,resources:copy(c.resources),...(c.restartPolicy&&{restartPolicy:c.restartPolicy}),
    ...(c.ports&&{ports:copy(c.ports)}),...(c.resizePolicy&&{resizePolicy:copy(c.resizePolicy)})});
  return {containers:spec.containers.map(container),initContainers:(spec.initContainers||[]).map(container),
    ...Object.fromEntries(['nodeName','nodeSelector','affinity','topologySpreadConstraints','overhead','resources','resourceClaims','schedulerName','schedulingGates']
      .filter(k=>spec[k]!==undefined).map(k=>[k,copy(spec[k])]))};
}
export async function renderEnvironment({baseProvision,buildFactory,config,pilot,key,sourceProject,state,contract}) {
  if(state.metadata.namespace!==pilot.workloadNamespace || !state.metadata.uid || state.metadata.deletionTimestamp ||
     state.metadata.labels?.[installationLabel]!==config.installation || state.metadata.labels?.['hmlab.io/project']!==pilot.project)
    blocked('STATE_OWNERSHIP','Environment state must be owned by this installation in the projects namespace');
  const settings=copy(config.provisioning),objects=[];
  snapshotSettings(settings); // cloud compilation never falls back to the lab PVC backend
  if(settings.namespace!==pilot.workloadNamespace || !settings.postgresImage ||
    !settings.gatewayName || !settings.gatewayNamespace || !settings.httpsListener)
    blocked('WORKLOAD_CONFIG','Explicit namespace, runtime images and gateway/listener configuration are required');
  const mode=pilot.record?.data.proxyMode||settings.proxy?.mode||'envoy-only';
  if(mode!=='envoy-only')blocked('PROXY_MODE','Fresh cloud environments require Envoy-only routing');
  pilot={...pilot,record:{...pilot.record,data:{...pilot.record?.data,proxyMode:mode}}};
  settings.databaseInstances=sourceProject?1:3;settings.projectCapacity={enabled:true};settings.stagingCapacity={enabled:true};
  settings.checkLocalCapacity=false;settings.localVolumeRecycling={enabled:false};settings.buildsEnabled=true;
  await baseProvision(async(path,body)=>{objects.push({path,body:copy(body)});return {status:201};},
    {...config,provisioning:settings},pilot,key,sourceProject);
  const rolloutClaim=objects.findIndex(o=>o.body.kind==='PersistentVolumeClaim'&&o.body.metadata.name===pilot.project+'-build-backups');
  if(rolloutClaim>=0)objects.splice(rolloutClaim,1);
  const token=hash({installation:config.installation,stateUID:state.metadata.uid,environment:pilot.project}).slice(0,32);
  const labels={[installationLabel]:config.installation,'hmlab.io/project':pilot.project,[reservationLabel]:token};
  const owner={apiVersion:'v1',kind:'ConfigMap',name:state.metadata.name,uid:state.metadata.uid};
  for(const {body} of objects) {
    body.metadata={...body.metadata,namespace:pilot.workloadNamespace,labels:{...body.metadata.labels,...labels},ownerReferences:[owner]};
    if(body.kind==='Cluster') {
      body.spec.inheritedMetadata={labels,annotations:{'odoo-platform.io/state-uid':state.metadata.uid}};
      body.spec.resources.requests['ephemeral-storage']='256Mi';body.spec.resources.limits['ephemeral-storage']='1Gi';
      delete body.spec.affinity.nodeSelector;
    }
    if(body.kind==='PersistentVolumeClaim')delete body.spec.volumeName;
    if(body.kind==='Deployment') {
      body.spec.template.metadata.labels={...body.spec.template.metadata.labels,...labels};
      delete body.spec.template.spec.nodeSelector;
      for(const container of [...body.spec.template.spec.containers,...body.spec.template.spec.initContainers]) {
        container.resources.requests['ephemeral-storage']='256Mi';container.resources.limits['ephemeral-storage']='1Gi';
      }
    }
  }
  const db=objects.find(o=>o.body.kind==='Cluster').body,app=objects.find(o=>o.body.kind==='Deployment').body;
  if(settings.cloudNetwork?.reviewedForLive){
    const net=settings.cloudNetwork,namespace=pilot.workloadNamespace;
    const peer={podSelector:{matchLabels:{'cnpg.io/cluster':db.metadata.name}}};
    const appPeer={podSelector:{matchLabels:{[installationLabel]:config.installation,'hmlab.io/project':pilot.project}}};
    const forkPeer={podSelector:{matchLabels:{[installationLabel]:config.installation,'odoo-platform.io/source-project':pilot.project}}};
    const platformPeer={namespaceSelector:{matchLabels:{'kubernetes.io/metadata.name':settings.gatewayNamespace}},podSelector:{matchLabels:{[installationLabel]:config.installation}}};
    if(sourceProject)db.spec.inheritedMetadata.labels['odoo-platform.io/source-project']=sourceProject;
    const policy={apiVersion:'networking.k8s.io/v1',kind:'NetworkPolicy',metadata:{name:pilot.project+'-database',namespace,labels,ownerReferences:[owner]},spec:{
      podSelector:{matchLabels:{'cnpg.io/cluster':db.metadata.name}},policyTypes:['Ingress','Egress'],
      ingress:[{from:[peer,appPeer,forkPeer],ports:[{port:5432}]},{from:[platformPeer],ports:[{port:8000},{port:9187}]}],
      egress:[{to:[peer],ports:[{port:5432}]},{to:[{namespaceSelector:{matchLabels:{'kubernetes.io/metadata.name':net.dnsNamespace}},podSelector:{matchLabels:net.dnsSelector}}],ports:[{port:53,protocol:'UDP'},{port:53,protocol:'TCP'}]},
        {to:net.httpsCIDRs.map(cidr=>({ipBlock:{cidr}})),ports:[{port:443}]}]}};
    objects.push({path:'/apis/networking.k8s.io/v1/namespaces/'+namespace+'/networkpolicies',body:policy});
  }

  // The dependency-lock phase must supply operator-generated Pod resource
  // templates for this exact CNPG resource profile. Never invent plugin/init
  // overhead from only Cluster.spec.resources, or silently accept a new version.
  if(!contract || contract.profileHash!==hash(db.spec.resources)||!contract.operatorImage || contract.persistentVolumeCount!==1 ||
    !contract.sourceSHA256?.match(/^[a-f0-9]{64}$/)||!contract.podSpec?.containers?.length)
    blocked('OPERATOR_CONTRACT','An explicit operator-generated Pod budget contract for this resource profile is required');
  const pg=contract.podSpec.containers.find(c=>c.name==='postgres');
  if(!pg || !isDeepStrictEqual(pg.resources,db.spec.resources))blocked('OPERATOR_CONTRACT','PostgreSQL resources differ from the operator Pod template');
  const previous=copy(app.spec);
  const buildState={id:'build-'+token,environment:pilot.project,project:sourceProject||pilot.project,
    image:app.spec.template.spec.containers.find(c=>c.name==='odoo').image,postgresImage:db.spec.imageName,
    previous,parts:[],previousModules:[],addonsPath:'/mnt/extra-addons',sha:'0'.repeat(40),development:false,admissionPreview:true,
    cloudWorkloadLabels:labels,
    cloudSnapshotContext:{clusterUID:'admission-preview',stateUID:state.metadata.uid,databaseUID:'admission-preview',buildRecordUID:'admission-preview'}};
  const pipeline=buildFactory({kubernetes:()=>blocked('PREVIEW_IO','Build template preview attempted API I/O'),config:{...config,provisioning:settings}});
  const jobs=['check','backup','upgrade','restore'].map(type=>pipeline.previewJob(buildState,type));
  // Hold all four phase templates conservatively. They now use per-Job scratch
  // and no CSI claim or attach slots. Phase-specific release/resume is 1E work.
  const pods=Array.from({length:db.spec.instances},(_,i)=>({id:pilot.project+'-db-slot-'+i,role:'database',
    distinctGroup:db.metadata.name,volumes:1,claimIds:[pilot.project+'-db-slot-'+i],spec:schedulingSpec(contract.podSpec)}));
  pods.push({id:pilot.project+'-app',role:'application',volumes:0,claimIds:[],spec:schedulingSpec(app.spec.template.spec)});
  jobs.forEach((job,i)=>pods.push({id:pilot.project+'-build-'+i,role:'build',phase:['check','backup','upgrade','restore'][i],volumes:0,claimIds:[],spec:schedulingSpec(job.spec.template.spec)}));
  const claims=pods.filter(p=>p.role==='database').map(p=>({id:p.claimIds[0],storageClass:settings.storageClass,size:settings.storageSize}));
  const demand={environment:sourceProject?'staging':'production',project:sourceProject||pilot.project,environmentName:pilot.project,pods,claims};
  const fingerprint=hash({objects:objects.map(o=>({path:o.path,kind:o.body.kind,name:o.body.metadata.name,
    spec:o.body.spec,...(o.body.kind==='Secret'?{secretHash:hash(o.body.stringData)}:{})})),contract,demand,snapshotStorage:snapshotSettings(settings).s});
  for(const {body} of objects)body.metadata.annotations={...body.metadata.annotations,'odoo-platform.io/intent':fingerprint};
  return {objects,demand,token,fingerprint,dbName:db.metadata.name,contractImage:contract.operatorImage};
}
