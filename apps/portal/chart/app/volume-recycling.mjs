import {posix} from 'node:path';
import {isDeepStrictEqual} from 'node:util';

// Growable local volumes (OpenEBS LVM LocalPV, providers/hmlab/manifests/openebs-lvm). Each is its own logical
// volume on a dedicated disk, so worker root-disk headroom does not apply, and deleting one returns its
// space to the volume group instead of a recycled pool slot. Off unless github.provisioning.growableStorageClass is set.
export const growableDriver = 'local.csi.openebs.io';
export const growableVolume = (volume, settings) => Boolean(settings?.growableStorageClass &&
  volume?.spec?.storageClassName === settings.growableStorageClass && volume.spec.csi?.driver === growableDriver);
// ext4 volumes (OpenEBS LVM, e.g. build-backups) carry a root-owned lost+found that the uid 26 scrub can
// neither remove nor needs to: it is part of the empty filesystem, so it is skipped and ignored by the check.
export const scrubCommand = 'find /data -mindepth 1 -maxdepth 1 ! -name lost+found -exec rm -rf -- {} +; test -z "$(ls -A /data | grep -vx lost+found)"';

// Only recycle the exact local directory whose successful scrub was durably
// recorded. Never clear a claimRef or overwrite an existing volume to reuse it.
export function localVolumeRecycler(k,settings,pilot,storageClasses=[settings.storageClass]) {
  const policy=settings.localVolumeRecycling;
  if(!policy?.enabled)return {prepare:async()=>{},restore:async()=>{}};
  const project=pilot.project,namespace=pilot.workloadNamespace;
  const core='/api/v1/namespaces/'+namespace,volumes='/api/v1/persistentvolumes';
  const maps=core+'/configmaps';
  const marker='hmlab.io/recycle-receipt';
  const label='hmlab.io/volume-recycle';
  const fail=()=>{throw Error('Local volume recycling stopped: the slot, scrub evidence or ownership does not match. Administrator review is required.');};
  async function call(path,body,method,allowed=[200,404]) {
    const r=await k(path,body,method);
    if(!allowed.includes(r.status))throw Error('Local volume recycling could not access '+path.split('?')[0]+' ('+r.status+'). Retry cleanup.');
    return r.status===404?null:r.data;
  }
  function specOf(volume) {
    const s=volume.spec,path=s?.local?.path,root=policy.rootPath;
    const terms=s?.nodeAffinity?.required?.nodeSelectorTerms;
    const expression=terms?.[0]?.matchExpressions?.[0];
    if(!root||posix.resolve(root)!==root||!path||posix.resolve(path)!==path||!path.startsWith(root+'/')||
       !storageClasses.includes(s.storageClassName)||s.persistentVolumeReclaimPolicy!=='Retain'||
       s.csi||s.hostPath||s.mountOptions?.length||Object.keys(s.local||{}).some(k=>k!=='path')||(s.volumeMode||'Filesystem')!=='Filesystem'||
       !isDeepStrictEqual(s.accessModes,['ReadWriteOnce'])||!/^[1-9]\d*(?:Mi|Gi|Ti)$/.test(s.capacity?.storage)||
       terms?.length!==1||terms[0].matchExpressions?.length!==1||terms[0].matchFields?.length||
       expression?.key!=='kubernetes.io/hostname'||expression.operator!=='In'||expression.values?.length!==1||
       !policy.nodes?.includes(expression.values[0])) fail();
    return {capacity:{storage:s.capacity.storage},accessModes:['ReadWriteOnce'],volumeMode:'Filesystem',
      persistentVolumeReclaimPolicy:'Retain',storageClassName:s.storageClassName,
      local:{path},nodeAffinity:s.nodeAffinity};
  }
  function recordOf(receipt) {
    if(receipt?.immutable!==true||!receipt.metadata.uid||receipt.metadata.labels?.['hmlab.io/project']!==project||receipt.metadata.labels?.[label]!=='true')fail();
    const r=JSON.parse(receipt.data.record);
    if(r.project!==project||r.namespace!==namespace||!r.originalUid||!r.claim?.uid||!r.scrubUid||
       r.claim.namespace!==namespace||receipt.metadata.name!=='recycle-'+r.claim.uid||
       !(r.claim.name===project+'-build-backups'||new RegExp('^'+project+'-db-\\d+(?:-(?:wal|tbs-.+))?$').test(r.claim.name))||
       !/^[a-z0-9][a-z0-9.-]*$/.test(r.volumeName)||!isDeepStrictEqual(specOf({spec:r.spec}),r.spec))fail();
    return r;
  }
  async function prepare(volume,job) {
    const claim=volume.spec.claimRef;
    const container=job?.spec?.template?.spec?.containers?.find(c=>c.name==='scrub');
    if(!volume.metadata.uid||claim?.namespace!==namespace||!claim.uid||!job?.metadata.uid||
       job.metadata.name!=='scrub-'+claim.uid||job.metadata.labels?.['hmlab.io/project']!==project||!job.status?.succeeded||
       !isDeepStrictEqual(container?.command,['sh','-ec',scrubCommand])||
       !job.spec.template.spec.volumes?.some(v=>v.name==='database'&&v.persistentVolumeClaim?.claimName===claim.name))fail();
    const record={project,namespace,volumeName:volume.metadata.name,originalUid:volume.metadata.uid,
      claim:{name:claim.name,namespace,uid:claim.uid},scrubUid:job.metadata.uid,spec:specOf(volume)};
    const name='recycle-'+claim.uid;
    let receipt=await call(maps+'/'+name);
    if(!receipt) {
      await call(maps,{apiVersion:'v1',kind:'ConfigMap',metadata:{name,labels:{'hmlab.io/project':project,[label]:'true'}},
        immutable:true,data:{record:JSON.stringify(record)}},'POST',[201,409]);
      receipt=await call(maps+'/'+name);
    }
    if(!isDeepStrictEqual(recordOf(receipt),record))fail();
  }
  async function restore() {
    const list=await call(maps+'?labelSelector='+encodeURIComponent('hmlab.io/project='+project+','+label+'=true'),undefined,'GET',[200]);
    for(const receipt of list.items) {
      const record=recordOf(receipt),path=volumes+'/'+record.volumeName;
      let current=await call(path);
      if(current?.metadata.annotations?.[marker]===receipt.metadata.uid) {
        if(current.metadata.uid===record.originalUid||!isDeepStrictEqual(specOf(current),record.spec))fail();
        continue; // It can already be bound to a new project. Do not touch it.
      }
      if(current) {
        if(current.metadata.uid!==record.originalUid||!isDeepStrictEqual(specOf(current),record.spec)||
           current.spec.claimRef?.uid!==record.claim.uid||current.spec.claimRef?.namespace!==namespace||current.spec.claimRef?.name!==record.claim.name)fail();
      }
      if(await call(core+'/persistentvolumeclaims/'+record.claim.name))throw Error('Waiting for the old claim to disappear before recycling its slot. Retry cleanup.');
      const pods=await call(core+'/pods',undefined,'GET',[200]);
      if(pods.items.some(p=>p.spec?.volumes?.some(v=>v.persistentVolumeClaim?.claimName===record.claim.name)))
        throw Error('Waiting for pods to release the cleared volume before recycling. Retry cleanup.');
      if(current) {
        await call(path,{propagationPolicy:'Foreground',preconditions:{uid:record.originalUid,...(current.metadata.resourceVersion&&{resourceVersion:current.metadata.resourceVersion})}},'DELETE',[200,202,404]);
        for(let i=0;i<25;i++) {
          current=await call(path);if(!current)break;
          if(current.metadata.uid!==record.originalUid)fail();
          await new Promise(resolve=>setTimeout(resolve,1000));
        }
        if(current)throw Error('Waiting for the cleared PersistentVolume to be removed. Retry cleanup.');
      }
      await call(volumes,{apiVersion:'v1',kind:'PersistentVolume',metadata:{name:record.volumeName,
        labels:{'hmlab.io/managed-local-slot':'true'},annotations:{[marker]:receipt.metadata.uid}},spec:record.spec},'POST',[201,409]);
      const created=await call(path);
      if(created?.metadata.annotations?.[marker]!==receipt.metadata.uid||created.metadata.uid===record.originalUid||!isDeepStrictEqual(specOf(created),record.spec))fail();
    }
  }
  return {prepare,restore};
}
