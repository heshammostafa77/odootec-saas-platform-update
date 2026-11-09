// CSI ownership receipts and cleanup decisions only; no API/client/exec calls.
// Persist the receipt immutably BEFORE deleting the CNPG Cluster or any PVC.
// The eventual lifecycle executor must re-read every object and use these UID
// and resourceVersion preconditions. It must never mutate a cluster-scoped PV.
const fail=(code,message)=>{throw Object.assign(new Error(message),{code});};
const requireValue=(ok,message)=>{if(!ok)fail('STORAGE_OWNERSHIP',message);};
const owned=(o,id)=>o.metadata?.namespace===id.namespace &&
  o.metadata.labels?.['odoo-platform.io/installation']===id.installation &&
  o.metadata.labels?.['hmlab.io/project']===id.environment;
export const cnpgClaimOwned=(claim,id)=>!!id.databaseUID && (
  claim.metadata?.ownerReferences?.some(o=>o.kind==='Cluster'&&o.uid===id.databaseUID) ||
  claim.metadata?.annotations?.['odoo-platform.io/database-uid']===id.databaseUID &&
  claim.metadata?.annotations?.['odoo-platform.io/state-uid']===id.stateUID);

function binding(pv, claim, id) {
  requireValue(pv?.metadata.uid && pv.spec?.storageClassName===id.storageClass &&
    !pv.spec.local && !pv.spec.hostPath && pv.spec.csi?.driver===id.driver && pv.spec.csi.volumeHandle &&
    pv.spec.claimRef?.namespace===id.namespace && pv.spec.claimRef?.name===claim.name && pv.spec.claimRef?.uid===claim.uid,
    'CSI binding does not match the original owned claim');
  if(pv.spec.persistentVolumeReclaimPolicy!=='Delete')
    fail('RETAINED_STORAGE_REVIEW','Retained or unknown-reclaim storage needs separate administrator review; never scrub or recycle it');
}
function validateIdentity(id) {
  requireValue(id && ['clusterUID','installation','namespace','environment','stateUID','databaseUID','storageClass','driver'].every(k=>typeof id[k]==='string'&&id[k].length>0),'Incomplete installation/environment identity');
  requireValue(id.driver==='dobs.csi.digitalocean.com','Only the reviewed DigitalOcean CSI driver is supported');
}
function validateSnapshot(snapshot,id) {
  requireValue(snapshot.complete===true && snapshot.clusterUID===id.clusterUID && snapshot.namespace===id.namespace &&
    ['claims','volumes','pods','attachments'].every(k=>Array.isArray(snapshot[k])),'A complete snapshot of the original cluster/namespace is required');
}
export function captureStorageReceipt(snapshot,id) {
  validateIdentity(id);validateSnapshot(snapshot,id);
  const selected=snapshot.claims.filter(c=>c.metadata.namespace===id.namespace &&
    (c.metadata.labels?.['hmlab.io/project']===id.environment || c.metadata.labels?.['cnpg.io/cluster']===id.environment+'-db'));
  requireValue(selected.length>0,'No owned storage exists to capture');
  const claims=selected.map(c=>{
    requireValue(owned(c,id) && c.metadata.uid && c.metadata.resourceVersion && c.spec.storageClassName===id.storageClass,
      'Claim identity, installation or storage class mismatch');
    const database=c.metadata.labels?.['cnpg.io/cluster']===id.environment+'-db';
    const direct=database&&c.metadata.ownerReferences?.some(o=>o.uid===id.databaseUID&&o.kind==='Cluster');
    const ownerKind=database?(direct?'Cluster':'CNPGInheritance'):'ConfigMap',ownerUID=database?id.databaseUID:id.stateUID;
    requireValue(database?cnpgClaimOwned(c,id):c.metadata.ownerReferences?.some(o=>o.uid===ownerUID&&o.kind===ownerKind),'Claim lacks the expected database/project state UID proof');
    requireValue(c.spec.volumeName && c.status?.phase==='Bound','Wait for bound storage before capturing its deletion receipt');
    const record={name:c.metadata.name,uid:c.metadata.uid,ownerKind,ownerUID};
    const pv=snapshot.volumes.find(v=>v.metadata.name===c.spec.volumeName);binding(pv,record,id);
    return {...record,volume:{name:pv.metadata.name,uid:pv.metadata.uid,handle:pv.spec.csi.volumeHandle}};
  });
  requireValue(new Set(claims.map(c=>c.uid)).size===claims.length && new Set(claims.map(c=>c.volume.uid)).size===claims.length,'Duplicate claim or volume identity');
  return {schemaVersion:1,scope:'csi-environment-storage',identity:{...id},claims};
}

export function planStorageCleanup(snapshot,receipt) {
  requireValue(receipt.schemaVersion===1 && receipt.scope==='csi-environment-storage' && receipt.claims?.length,'Invalid immutable receipt');
  const id=receipt.identity;validateIdentity(id);validateSnapshot(snapshot,id);
  requireValue(receipt.claims.every(c=>[c.name,c.uid,c.volume?.name,c.volume?.uid,c.volume?.handle].every(v=>typeof v==='string'&&v.length>0) &&
    (['Cluster','CNPGInheritance'].includes(c.ownerKind)&&c.ownerUID===id.databaseUID || c.ownerKind==='ConfigMap'&&c.ownerUID===id.stateUID)) &&
    new Set(receipt.claims.map(c=>c.uid)).size===receipt.claims.length &&
    new Set(receipt.claims.map(c=>c.volume.uid)).size===receipt.claims.length,'Invalid claim identity or owner proof in receipt');
  const actions=[];
  requireValue(!snapshot.claims.some(c=>c.metadata.namespace===id.namespace &&
    (c.metadata.labels?.['hmlab.io/project']===id.environment || c.metadata.labels?.['cnpg.io/cluster']===id.environment+'-db') &&
    !receipt.claims.some(original=>original.uid===c.metadata.uid&&original.name===c.metadata.name)),
    'New or unrecorded environment claims appeared after the receipt; cleanup stopped');
  // Verify ALL identities first: do not partly delete an environment whose other
  // claims have been replaced, retained, or rebound since the intent was saved.
  for(const original of receipt.claims) {
    const claim=snapshot.claims.find(c=>c.metadata.namespace===id.namespace&&c.metadata.name===original.name);
    const pv=snapshot.volumes.find(v=>v.metadata.name===original.volume.name);
    if(claim) {
      requireValue(owned(claim,id) && claim.metadata.uid===original.uid && claim.metadata.resourceVersion &&
        claim.spec.storageClassName===id.storageClass && claim.spec.volumeName===original.volume.name &&
        (original.ownerKind==='CNPGInheritance'?claim.metadata.annotations?.['odoo-platform.io/database-uid']===original.ownerUID &&
          claim.metadata.annotations?.['odoo-platform.io/state-uid']===id.stateUID:
          claim.metadata.ownerReferences?.some(o=>o.kind===original.ownerKind&&o.uid===original.ownerUID)),
        'Claim was replaced or its ownership changed; cleanup stopped');
      requireValue(pv,'A live bound claim has lost its volume; investigate before cleanup');
    }
    if(pv) {
      requireValue(pv.metadata.uid===original.volume.uid && pv.spec?.csi?.volumeHandle===original.volume.handle,'Volume was replaced; cleanup stopped');
      binding(pv,original,id);
    }
    if(claim && !claim.metadata.deletionTimestamp) actions.push({action:'delete-owned-pvc',namespace:id.namespace,name:original.name,
      preconditions:{uid:original.uid,resourceVersion:claim.metadata.resourceVersion}});
    else if(claim || pv) actions.push({action:'wait-for-csi-deletion',namespace:id.namespace,name:original.name,volumeName:original.volume.name});
  }
  if(snapshot.databasePresent!==false || snapshot.workloadsStopped!==true)
    return {executed:false,complete:false,actions:[],blockedBy:'Stop owned Odoo/build/backup workloads and remove the owned CNPG Cluster first; preserve the immutable receipt'};
  const names=new Set(receipt.claims.map(c=>c.name));
  if(snapshot.pods.some(p=>p.metadata.namespace===id.namespace && p.spec?.volumes?.some(v=>names.has(v.persistentVolumeClaim?.claimName))))
    return {executed:false,complete:false,actions:[],blockedBy:'Wait for every pod referencing these claims to disappear, including completed Job pods'};
  const pvs=new Set(receipt.claims.map(c=>c.volume.name));
  if(snapshot.attachments.some(a=>a.spec?.attacher===id.driver&&pvs.has(a.spec.source?.persistentVolumeName)))
    return {executed:false,complete:false,actions:[],blockedBy:'Wait for CSI attachments to detach; never remove finalizers or force detach'};
  return {executed:false,complete:actions.length===0,actions,persistentVolumeMutations:[],
    note:'PVC deletion allows the CSI provisioner to remove Delete-policy storage. This plan does not prove provider disk deletion or execute anything.'};
}
