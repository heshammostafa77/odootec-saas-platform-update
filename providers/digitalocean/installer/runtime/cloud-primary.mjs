import {isIP} from 'node:net';
import {blocked} from './cloud-snapshot.mjs';
export function pinPrimaryJob(spec,state,type) {
  if(!state.cloudPrimary||state.development)return spec;
  const epoch=state.cloudPrimary;
  if(!epoch.podUID||!isIP(epoch.address)||!Number.isFinite(Date.parse(epoch.started)))blocked('PRIMARY_IDENTITY','Invalid saved primary epoch');
  spec=structuredClone(spec);
  for(const container of [...spec.containers,...(spec.initContainers||[])]) {
    const remote=type==='check'?container.name==='snapshot':['backup','restore'].includes(type)?container.name==='database':type==='upgrade'&&container.name==='odoo';
    if(!remote)continue;
    container.env=(container.env||[]).filter(e=>!['PGHOSTADDR','CLOUD_PRIMARY'].includes(e.name));
    container.env.push({name:'CLOUD_PRIMARY',value:JSON.stringify(epoch)},{name:'PGHOSTADDR',value:epoch.address});
    if(type==='upgrade') {
      const address=epoch.address.includes(':')?'['+epoch.address+']':epoch.address;
      container.env=container.env.filter(e=>!['HOST','HMLAB_SESSION_DSN','BACKUP_LOCK_ENABLED'].includes(e.name));
      container.env.push({name:'HOST',value:epoch.address},{name:'HMLAB_SESSION_DSN',value:'postgresql://odoo:$(PASSWORD)@'+address+':5432/odoo'},{name:'BACKUP_LOCK_ENABLED',value:'true'});
    }
  }
  return spec;
}
