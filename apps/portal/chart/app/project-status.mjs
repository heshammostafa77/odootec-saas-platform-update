import {stagingEnvironments} from './subscriptions.mjs';
// Availability uses observed ready replicas / PostgreSQL collector samples, not request latency.
export function availabilityWindow(average,count,days,step=300){
  const expected=Math.floor(days*86400/step)+1;
  const coverage=Number.isFinite(count)?Math.min(1,count/expected):0;
  return {percent:Number.isFinite(average)&&coverage>=0.95?Math.max(0,Math.min(100,average*100)):null,coverage};
}
export async function deploymentAvailability(prometheusUrl,namespace,deployment,fetcher=fetch){
  if(!prometheusUrl)return null;
  const selector='{namespace='+JSON.stringify(namespace)+',deployment='+JSON.stringify(deployment)+'}';
  const signal='(max(kube_deployment_status_replicas_available'+selector+') > bool 0)[1d:5m]';
  async function sample(operation){
    const url=new URL('/api/v1/query',prometheusUrl);
    url.searchParams.set('query',operation+'('+signal+')');
    const response=await fetcher(url,{signal:AbortSignal.timeout(6500)});
    const data=await response.json();
    return response.ok&&data.status==='success'?Number(data.data.result[0]?.value?.[1]):NaN;
  }
  try{
    const [average,count]=await Promise.all(['avg_over_time','count_over_time'].map(sample));
    return {
      ...availabilityWindow(average,count,1),
      observedPercent: count > 0 && Number.isFinite(average) && average >= 0 && average <= 1 ? average*100 : null
    };
  }catch{return null;}
}
export function projectStatus({config,kubernetes,projects,backups}){
  const cache=new Map();
  const ns=config.provisioning?.namespace||'',portalNs=process.env.NAMESPACE||'hmlab-platform',portalName=process.env.PORTAL_DEPLOYMENT||'platform-setup';
  const selector=(namespace,deployment)=>'{namespace='+JSON.stringify(namespace)+',deployment='+JSON.stringify(deployment)+'}';
  const deploymentSignal=(namespace,name)=>'(max(kube_deployment_status_replicas_available'+selector(namespace,name)+') > bool 0)';
  async function metric(query){
    if(!config.prometheusUrl)return null;
    try{const url=new URL('/api/v1/query',config.prometheusUrl);url.searchParams.set('query',query);
      const response=await fetch(url,{signal:AbortSignal.timeout(8000)}),data=await response.json();
      if(!response.ok||data.status!=='success')return null;
      const raw=data.data.result[0]?.value?.[1];if(raw===undefined)return null;const n=Number(raw);return Number.isFinite(n)?n:null;
    }catch{return null;}
  }
  async function history(signal){
    if(!signal)return [1,7,30].map(()=>({percent:null,coverage:0}));
    return Promise.all([1,7,30].map(async days=>{
      const [average,count]=await Promise.all([metric('avg_over_time('+signal+'['+days+'d:5m])'),metric('count_over_time('+signal+'['+days+'d:5m])')]);
      return availabilityWindow(average,count,days);
    }));
  }
  async function object(path){try{const r=await kubernetes(path);return r.status===200?r.data:null;}catch{return null;}}
  function deploymentState(d){return d?Number(d.status?.availableReplicas||0)>0:null;}
  async function collect(project,branch){
    const pilot=(await projects()).find(p=>p.project===project&&!p.record.data.deleting);
    if(!pilot){const e=Error('Project unavailable.');e.status=404;throw e;}
    if(branch){
      const stage=stagingEnvironments(pilot.record.data).find(s=>s.configured&&s.branch===branch);
      if(!stage){const e=Error('Staging unavailable.');e.status=404;throw e;}
      const d=await object('/apis/apps/v1/namespaces/'+ns+'/deployments/'+stage.name+'-odoo');
      const service={group:'Staging',name:stage.host,online:deploymentState(d),detail:'Odoo ready replicas · '+branch,history:await history(deploymentSignal(ns,stage.name+'-odoo'))};
      return {project,operational:service.online===true,services:[service],averages:service.history,updatedAt:new Date().toISOString(),method:'Staging ready replicas sampled every 5 minutes. Uptime requires 95% history coverage.'};
    }
    const [portal,production,database,archive]=await Promise.all([
      object('/apis/apps/v1/namespaces/'+portalNs+'/deployments/'+portalName),
      object('/apis/apps/v1/namespaces/'+ns+'/deployments/'+pilot.workloadDeployment),
      object('/apis/postgresql.cnpg.io/v1/namespaces/'+ns+'/clusters/'+project+'-db'),
      backups?backups.list(project).catch(()=>null):null
    ]);
    const completed=archive?.backups.filter(b=>b.status==='completed')||[],latest=completed[0];
    const storage=config.provisioning.backups;
    const services=[
      {group:'Platform',name:new URL(config.origin).hostname,online:deploymentState(portal),signal:deploymentSignal(portalNs,portalName),detail:'Portal ready replicas'},
      {group:'Production',name:pilot.host,online:deploymentState(production),signal:deploymentSignal(ns,pilot.workloadDeployment),detail:'Odoo ready replicas · '+pilot.record.data.branch},
      // Shown to every project member: no internal cluster names or storage addresses.
      {group:'Database',name:'Production database',online:database?Number(database.status?.readyInstances||0)>0:null,
        signal:'(max(cnpg_collector_up{namespace='+JSON.stringify(ns)+',cnpg_cluster='+JSON.stringify(project+'-db')+'}) > bool 0)',
        detail:database?(database.status?.readyInstances||0)+' / '+database.spec.instances+' database instances ready':'Database state unavailable'},
      {group:'Backup storage',name:storage?'Off-site backup storage':'Not configured',online:archive?true:null,signal:null,
        detail:latest?'Latest full backup: '+latest.createdAt:archive?'Waiting for the first completed full backup':'Backup storage could not be checked'}
    ];
    await Promise.all(services.map(async s=>{s.history=await history(s.signal);delete s.signal;}));
    const operational=services.every(s=>s.online===true);
    const averages=[0,1,2].map(i=>{
      const measured=services.filter(s=>s.group!=='Backup storage').map(s=>s.history[i]);
      return {percent:measured.every(w=>w.percent!==null)?measured.reduce((n,w)=>n+w.percent,0)/measured.length:null,coverage:Math.min(...measured.map(w=>w.coverage))};
    });
    return {project,operational,services,averages,updatedAt:new Date().toISOString(),method:'Availability sampled every 5 minutes. Uptime requires at least 95% history coverage for each window. Backup storage is checked live; historical storage uptime is not collected.',latestBackupAt:latest?.createdAt||null};
  }
  return async (project,branch)=>{
    const key=JSON.stringify([project,branch||null]);
    const old=cache.get(key);if(old&&Date.now()-old.at<30000)return old.promise;
    const promise=collect(project,branch);cache.set(key,{at:Date.now(),promise});if(cache.size>100)cache.delete(cache.keys().next().value);
    try{return await promise;}catch(error){cache.delete(key);throw error;}
  };
}
