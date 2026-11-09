// Bound cleanup memory: list metadata, never retained source/backup payloads.
export async function* metadataPages(k,path,{limit=50}={}) {
  const [resource,query='']=path.split('?'), base=new URLSearchParams(query);
  let next='';const seen=new Set();
  do {
    const params=new URLSearchParams(base);params.set('limit',String(limit));
    if(next)params.set('continue',next);
    const result=await k(resource+'?'+params,undefined,'GET',{metadataOnly:true,maxResponseBytes:2*1024*1024});
    if(result.status!==200)throw Error('Could not list cleanup metadata ('+result.status+'). Retry cleanup.');
    // Kubernetes omits items for an empty PartialObjectMetadataList.
    const items=result.data?.items??[];
    if(!Array.isArray(items)||items.some(o=>o.data||o.binaryData))throw Error('Cleanup requires metadata-only responses; source bundles were not loaded.');
    yield items;
    next=result.data.metadata?.continue||'';
    if(next&&seen.has(next))throw Error('Cleanup pagination did not advance. Retry cleanup.');
    seen.add(next);
  }while(next);
}
export async function metadataList(k,path) {
  const objects=[];for await(const page of metadataPages(k,path))objects.push(...page);return objects;
}
export async function removeMetadata(k,path,selector,accept=()=>true) {
  // Do not delete while traversing a continuation snapshot; names/UIDs are small.
  const objects=await metadataList(k,path+'?labelSelector='+encodeURIComponent(selector));
  for(const object of objects.filter(accept)){
    if(!object.metadata?.uid)throw Error('Cleanup requires object UID preconditions.');
    const r=await k(path+'/'+object.metadata.name,{propagationPolicy:'Foreground',preconditions:{uid:object.metadata.uid}},'DELETE');
    if(![200,202,404].includes(r.status))throw Error('Could not remove cleanup resource ('+r.status+'). Retry cleanup.');
  }
}
