// All I/O is supplied by the caller. No kubeconfig, network or provider SDK here.
export const blocked=(code,message)=>{throw Object.assign(new Error(message),{code});};
export async function getObject(k,path,missing=false) {
  const r=await k(path,undefined,'GET');
  if(missing&&r.status===404)return null;
  if(r.status!==200||!r.data?.metadata?.uid)blocked('API_READ','Could not verify resource identity');
  return r.data;
}
export async function listAll(k,path,{metadataOnly=false}={}) {
  const [base,query='']=path.split('?'),params=new URLSearchParams(query),tokens=new Set(),ids=new Set(),items=[];
  params.set('limit','200');let next='',version;
  for(let page=0;page<1000;page++) {
    if(next)params.set('continue',next);
    const r=await k(base+'?'+params,undefined,'GET',{metadataOnly,maxResponseBytes:8*1024*1024});
    if(r.status!==200||!Array.isArray(r.data?.items)||!r.data.metadata?.resourceVersion)
      blocked('INCOMPLETE_LIST','Inventory failed, expired or omitted its snapshot resourceVersion');
    version??=r.data.metadata.resourceVersion;
    if(version!==r.data.metadata.resourceVersion)blocked('INCOMPLETE_LIST','Inventory changed across continuation pages');
    for(const o of r.data.items) {
      if(metadataOnly && (o.data||o.binaryData))blocked('INCOMPLETE_LIST','Metadata inventory unexpectedly included ConfigMap payloads');
      if(!o.metadata?.uid||ids.has(o.metadata.uid))blocked('INCOMPLETE_LIST','Missing or repeated inventory UID');
      ids.add(o.metadata.uid);items.push(o);
    }
    next=r.data.metadata.continue||'';
    if(!next)return items;
    if(tokens.has(next))blocked('INCOMPLETE_LIST','Inventory continuation did not advance');
    tokens.add(next);
  }
  blocked('INCOMPLETE_LIST','Inventory exceeded its page bound');
}
export async function collectSnapshot(k,metrics,c,now=()=>Date.now()/1000) {
  const started=now(),core='/api/v1/namespaces/'+c.namespace;
  const cluster=await getObject(k,'/api/v1/namespaces/kube-system');
  if(cluster.metadata.uid!==c.clusterUID)blocked('CLUSTER_IDENTITY','Target cluster identity changed');
  const paths={nodes:'/api/v1/nodes',pods:'/api/v1/pods',claims:'/api/v1/persistentvolumeclaims',volumes:'/api/v1/persistentvolumes',
    attachments:'/apis/storage.k8s.io/v1/volumeattachments',csiNodes:'/apis/storage.k8s.io/v1/csinodes',
    quotas:core+'/resourcequotas',limitRanges:core+'/limitranges',clusters:'/apis/postgresql.cnpg.io/v1/namespaces/'+c.namespace+'/clusters',
    replicaSets:'/apis/apps/v1/namespaces/'+c.namespace+'/replicasets',jobs:'/apis/batch/v1/namespaces/'+c.namespace+'/jobs',
    buildRecords:core+'/configmaps?labelSelector='+encodeURIComponent('hmlab.io/build-record=true')};
  const arrays=await Promise.all(Object.entries(paths).map(([name,p])=>listAll(k,p,{metadataOnly:name==='buildRecords'})));
  const result=Object.fromEntries(Object.keys(paths).map((n,i)=>[n,arrays[i]]));
  result.storageClass=await getObject(k,'/apis/storage.k8s.io/v1/storageclasses/'+c.policy.storageClass);
  const operator=await getObject(k,'/apis/apps/v1/namespaces/'+c.operatorNamespace+'/deployments/'+c.operatorDeployment);
  if(operator.status?.observedGeneration!==operator.metadata.generation||!operator.status.availableReplicas)
    blocked('OPERATOR_UNAVAILABLE','PostgreSQL operator is not available at its observed generation');
  result.operatorImage=operator.spec?.template?.spec?.containers?.find(o=>o.name===c.operatorContainer)?.image;
  if(!result.operatorImage)blocked('OPERATOR_UNAVAILABLE','Selected operator container image is missing');
  const samples=await metrics(result.nodes.map(n=>({name:n.metadata.name,uid:n.metadata.uid})),c.namespace);
  if(!Array.isArray(samples?.workers))blocked('TELEMETRY_MISSING','UID-bound worker telemetry is required');
  result.metrics=samples.workers;result.databaseSizes=samples.databases||[];
  if(new Set(result.metrics.map(m=>m.nodeUID)).size!==result.metrics.length)
    blocked('TELEMETRY_AMBIGUOUS','Duplicate worker telemetry identity');
  // Detect node replacement during collection; never bind old node metrics to a
  // recycled hostname. Series must carry the real node UID, not a name-only join.
  const after=await listAll(k,paths.nodes);
  if(JSON.stringify(result.nodes.map(n=>[n.metadata.name,n.metadata.uid]).sort())!==JSON.stringify(after.map(n=>[n.metadata.name,n.metadata.uid]).sort()))
    blocked('NODE_REPLACED','Worker identity changed while collecting telemetry');
  if(now()-started>c.policy.maxAgeSeconds)blocked('STALE_SNAPSHOT','Collection exceeded the telemetry freshness budget');
  return {schemaVersion:1,complete:true,clusterUID:c.clusterUID,namespace:c.namespace,capturedAt:started,
    ...result,reservations:[],stages:[]};
}
