import {createContext,useContext,useEffect,useState,type ReactNode} from 'react';
import {previewHref} from './branch-history';
import {projectsPath} from './ui-location';
import {useRemote} from './useRemote';
import {metricValue,parseMonitor,ranges} from './monitor-data';
import {Chart} from './Monitor';
import {DigitalOceanEstimate,Figure,monthlyVolumeCost} from './DigitalOceanEstimate';
import {OciCostEstimate} from './OciCostEstimate';
import {RunningResources} from './RunningResources';
import {ProxmoxMonitor} from './ProxmoxMonitor';
import {CapacityPlanner} from './CapacityPlanner';
import {conditions,concerns,count,date,filterRows,infrastructureSelection,infrastructureViews,metric,parseInfrastructure,resourceMatches,resourceTotal,rows,splitResourceScope,text,type Row,type Snapshot} from './infrastructure-data';
type Column=[string,(row:Row)=>ReactNode,((rows:Row[])=>ReactNode)?];
const name:Column=['Name',r=>text(r.name)],ns:Column=['Namespace',r=>text(r.namespace)];
const strings=(v:unknown)=>Array.isArray(v)?v.map(text).join(', ')||'Not reported':'Not reported';
const field=(label:string,key:string):Column=>[label,r=>text(r[key])];
function Badge({children,tone='unknown'}:{children:ReactNode;tone?:string}){return <span className={'infra-badge infra-'+tone}>{children}</span>;}
const health=(value:unknown,good='Ready',bad='Not ready')=><Badge tone={value===true?'good':value===false?'bad':'unknown'}>{value===true?good:value===false?bad:'Not reported'}</Badge>;
const condition=(row:Row,type:string)=>{const c=rows(row.conditions).find(c=>c.type===type);return c?<Badge tone={c.status==='True'?'good':'warn'}>{text(c.type)} {text(c.status)}</Badge>:<Badge>Not reported</Badge>;};
const InfrastructureContext=createContext<{snapshot:Snapshot;namespace:string;query:string}|null>(null);
function Table({title,items,columns,note='',global=false,totals=false,resourceScope=''}:{title:string;items:Row[];columns:Column[];note?:string;global?:boolean;totals?:boolean;resourceScope?:string}){const {namespace,query}=useContext(InfrastructureContext)!;const data=filterRows(items,namespace,query,global),[page,setPage]=useState(1);useEffect(()=>setPage(1),[title,namespace,query,resourceScope]);const pages=Math.max(1,Math.ceil(data.length/200)),current=Math.min(page,pages);return <section className="infra-section"><h2>{title}</h2>{note&&<p className="infra-note">{note}</p>}{data.length?<div className="infra-table-wrap"><table><thead><tr>{columns.map(([label])=><th key={label} scope="col">{label}</th>)}</tr></thead><tbody>{data.slice((current-1)*200,current*200).map((row,i)=><tr key={text(row.namespace)+'/'+text(row.name)+'/'+i}>{columns.map(([label,value])=><td key={label}>{value(row)}</td>)}</tr>)}</tbody>{totals&&<tfoot><tr><th scope="row">Total · {data.length} rows</th>{columns.slice(1).map(([label,,total])=><td key={label}>{total?.(data)??'—'}</td>)}</tr></tfoot>}</table><div className="infra-pagination"><span>{data.length} matching resources · Page {current} of {pages}</span>{pages>1&&<><button disabled={current===1} onClick={()=>setPage(current-1)}>Previous</button><button disabled={current===pages} onClick={()=>setPage(current+1)}>Next</button></>}</div></div>:<p className="infra-note">No matching resources. Review collection warnings if this is unexpected.</p>}</section>;}
const buildId=(value:unknown)=>typeof value==='string'?/^(build-[a-f0-9]{32})-(?:copy|check|backup|refresh|upgrade|restore)$/.exec(value)?.[1]:undefined;
function ResourceFilter({usage,scope,onChange}:{usage:NonNullable<Snapshot['projectResources']>;scope:string;onChange:(scope:string)=>void}){
 const projectOptions=new Map<string,string>(),subscriptionOptions=new Map<string,string>(),buildOptions=new Map<string,string>();
 for(const row of [...usage.environments,...usage.jobs]){
  const name=text(row.displayName||row.project||row.environment||row.name);
  if(typeof row.subscription==='string'){
   if(!subscriptionOptions.has(row.subscription))subscriptionOptions.set(row.subscription,name+(row.host?' · '+text(row.host):''));
  }else{
   const id=text(row.project||row.environment||row.name);
   projectOptions.set(id,name);
  }
 }
 for(const row of usage.jobs){
  const id=buildId(row.name);
  if(id&&!buildOptions.has(id)){
   const name=text(row.displayName||row.project||row.environment);
   const revision=typeof row.commit==='string'?row.commit.slice(0,8):id.slice(6,14);
   buildOptions.set(id,name+(row.buildBranch?' · '+text(row.buildBranch):'')+' · '+revision+' · '+date(row.createdAt));
  }
 }
 const options = [
  {type:'project',label:'Projects',items:projectOptions},
  {type:'subscription',label:'SaaS subscriptions',items:subscriptionOptions},
  {type:'build',label:'Builds',items:buildOptions}
 ];
 return <label>Resource<select value={scope} onChange={event=>onChange(event.target.value)}>
  <option value="all">All projects and builds</option>
  {options.map(({type,label,items})=><optgroup key={type} label={label}>
   {[...items].map(([key,name])=><option key={key} value={type+':'+key}>{name}</option>)}
  </optgroup>)}
 </select></label>;
}
function ResourceHistory({demo,paused,scope}:{demo:boolean;paused:boolean;scope:string}){
 const [hours,setHours]=useState(24);
 const [kind,id]=splitResourceScope(scope);
 const history=useRemote('/api/infrastructure?'+new URLSearchParams({view:'history',hours:String(hours),scope:kind,id}),
  parseMonitor,paused?0:30000,demo,'',!demo,15000);
 return <section className="infra-section" aria-labelledby="resource-history-title">
  <h2 id="resource-history-title">Historical resource usage</h2>
  <div className="infra-controls infra-history-controls">
   <label>Time range<select value={hours} onChange={event=>setHours(Number(event.target.value))}>
    {ranges.map(([value,label])=><option key={value} value={value}>{label}</option>)}
   </select></label>
  </div>
  {demo&&<p className="infra-note">Historical charts use Prometheus data from HMLAB.</p>}
  {!demo&&!history.data&&history.loading&&<p role="status">Loading historical usage…</p>}
  {history.error&&<p role="alert" className="infra-warning">{history.error} <button className="link" onClick={()=>void history.refresh()}>Retry</button></p>}
  {history.data&&<div className="infra-history-grid">{history.data.sections.flatMap(section=>section.metrics).map(metric=><article className="infra-history-chart" key={metric.title}>
   <h3>{metric.title}</h3><p className="infra-note">{metric.description}</p>
   {metric.error&&<p className="infra-note" role="status">Some metric queries are unavailable.</p>}
   {metric.series.some(series=>series.points.some(([,value])=>value!==null))?
    <Chart metric={metric} start={history.data!.start} end={history.data!.end} light/>:
    metric.title!=='Storage size and requests'||kind!=='build'?<p className="infra-note">No samples in this time range.</p>:null}
  </article>)}</div>}
 </section>;
}
function ProjectResources({demo,paused}:{demo:boolean;paused:boolean}){
 const {snapshot,namespace,query}=useContext(InfrastructureContext)!;
 const [sort,setSort]=useState('memory'),[scope,setScope]=useState('all');
 const [worker,setWorker]=useState(''),[branch,setBranch]=useState(''),[phase,setPhase]=useState(''),[buildSort,setBuildSort]=useState('recent');
 const usage=snapshot.projectResources;
 if(!usage)return <p className="infra-note">Project resource data is unavailable.</p>;
 const total=(data:Row[],key:string,unit:string,aggregate:'sum'|'max')=>{
  const {value,missing}=resourceTotal(data,key,aggregate);
  return value===null?'—':<>{metricValue(value,unit)}{missing>0&&<small className="infra-resource-detail">{missing} missing</small>}</>;
 };
 const value=(label:string,key:string,unit:string,aggregate:'sum'|'max'='sum'):Column=>[
  label,row=>metricValue(count(row[key]),unit),data=>total(data,key,unit,aggregate)
 ];
 const project:Column=['Project / subscription',row=>{
  const title=text(row.displayName||row.environment||row.name);
  const branch=row.environment?row.buildBranch:row.branch;
  const href=typeof row.project==='string' ? previewHref(row.project, typeof branch==='string'?branch:'', 1, demo, row.environment?'builds':undefined) : '';
  return <><bdi>{href?<a href={href}>{title}</a>:title}</bdi>
   {row.host?<small className="infra-resource-detail">{text(row.host)}</small>:null}
   {typeof row.subscription==='string'&&<a className="infra-resource-detail" href={projectsPath()+'?'+new URLSearchParams({screen:'saas-subscriptions',subscription:row.subscription})}>View SaaS subscription</a>}
  </>;
 }];
 const cpu=value('CPU used','cpu','cores'),memory=value('Memory used','memory','bytes');
 const requests=[value('CPU requested','cpuRequest','cores'),value('Memory requested','memoryRequest','bytes')];
 const volumeBytes=(row:Row)=>{
  const project=count(row.storageRequest), backup=count(row.buildStorageRequest);
  return project===null||backup===null?null:project+backup;
 };
 const volumeCost:Column=['DO volumes / mo',row=>{
  const bytes=volumeBytes(row);
  return bytes===null?'—':monthlyVolumeCost(bytes);
 },data=>{
  const {value,missing}=resourceTotal(data.map(row=>({costBasis:volumeBytes(row)})),'costBasis','sum');
  return value===null?'—':<>{monthlyVolumeCost(value)}{missing>0&&<small className="infra-resource-detail">{missing} missing</small>}</>;
 }];
 const branches=[...new Set([...usage.environments.map(row=>row.branch),...usage.jobs.map(row=>row.buildBranch)].filter((value):value is string=>typeof value==='string'&&!!value))].sort();
 const phases=[...new Set(usage.jobs.map(row=>row.phase).filter((value):value is string=>typeof value==='string'&&!!value))].sort();
 const nodeNames=(row:Row)=>typeof row.nodes==='string'?row.nodes.split(',').map(node=>node.trim()):[];
 const workers=[...new Set([...usage.environments,...usage.jobs].flatMap(nodeNames))].filter(node=>node&&node!=='Not reported').sort();
 const selected=(row:Row,key:string)=>resourceMatches(row,scope)&&(!branch||row[key]===branch)&&(!worker||nodeNames(row).includes(worker));
 const sortValue=(row:Row)=>sort==='cost'?volumeBytes(row):count(row[sort]);
 const ordered=usage.environments.filter(row=>selected(row,'branch')).sort((a,b)=>(sortValue(b)??-1)-(sortValue(a)??-1)||text(a.displayName||a.name).localeCompare(text(b.displayName||b.name)));
 const jobs=usage.jobs.filter(row=>selected(row,'buildBranch')&&(!phase||row.phase===phase));
 if(buildSort!=='recent')jobs.sort((a,b)=>(count(b[buildSort])??-1)-(count(a[buildSort])??-1));
 const current=filterRows(ordered,namespace,query),currentJobs=filterRows(jobs,namespace,query);
 const tableScope=JSON.stringify([scope,worker,branch,phase]);
 const figure=(data:Row[],key:string,unit:string)=>metricValue(resourceTotal(data,key,'sum').value,unit);
 const filter=(label:string,value:string,options:string[],change:(value:string)=>void)=><label>{label}<select value={value} onChange={event=>change(event.target.value)}>
  <option value="">All</option>{options.map(option=><option key={option}>{option}</option>)}
 </select></label>;
 const [kind]=splitResourceScope(scope);
 return <>
  <section className="infra-section infra-usage-summary">
   <h2>Resource usage at a glance</h2>
   <div className="infra-controls infra-resource-toolbar"><ResourceFilter usage={usage} scope={scope} onChange={setScope}/>
    {filter('Worker',worker,workers,setWorker)}{filter('Branch',branch,branches,setBranch)}{filter('Build status',phase,phases,setPhase)}
    <label>Sort environments by<select value={sort} onChange={event=>setSort(event.target.value)}>
     <option value="memory">Memory used</option><option value="cpu">CPU used</option>
     <option value="memoryRequest">Memory requested</option><option value="cpuRequest">CPU requested</option>
     <option value="databaseBytes">Database size</option><option value="volumeDisk">Project disk used</option>
     <option value="cost">Estimated volume cost</option>
     <option value="storageRequest">Project PVC requested</option><option value="buildStorageRequest">Build backup PVC requested</option>
    </select></label>
    <label>Sort builds by<select value={buildSort} onChange={event=>setBuildSort(event.target.value)}>
     <option value="recent">Most recent</option><option value="peakCpu">Peak CPU</option>
     <option value="peakMemory">Peak memory</option><option value="scratchPeak">Peak scratch disk</option>
    </select></label>
    <button type="button" onClick={()=>{setScope('all');setWorker('');setBranch('');setPhase('');setSort('memory');setBuildSort('recent');}}>Reset filters and sort</button>
   </div>
   {kind!=='build'&&<div className="infra-figure-grid">
    <Figure label="CPU used" value={figure(current,'cpu','cores')} detail={figure(current,'cpuRequest','cores')+' requested'} tone="blue"/>
    <Figure label="Memory used" value={figure(current,'memory','bytes')} detail={figure(current,'memoryRequest','bytes')+' requested'} tone="teal"/>
    <Figure label="Database size" value={figure(current,'databaseBytes','bytes')} detail="Includes PostgreSQL-backed attachments" tone="purple"/>
    <Figure label="Measured project disk" value={figure(current,'volumeDisk','bytes')} detail="Construction Kit pilot volumes" tone="amber"/>
   </div>}
   {kind==='build'&&<div className="infra-figure-grid">
    <Figure label="Peak CPU" value={metricValue(resourceTotal(currentJobs,'peakCpu','max').value,'cores')} detail="Highest sampled job" tone="blue"/>
    <Figure label="Peak memory" value={metricValue(resourceTotal(currentJobs,'peakMemory','max').value,'bytes')} detail="Highest sampled job" tone="teal"/>
    <Figure label="Peak scratch disk" value={metricValue(resourceTotal(currentJobs,'scratchPeak','max').value,'bytes')} detail="Highest sample in the past 24 hours" tone="amber"/>
   </div>}
   <p className="infra-note">Worker and branch narrow the tables and figures. Build status applies to build jobs. Historical charts follow the Resource selection.</p>
  </section>
  <ResourceHistory demo={demo} paused={paused} scope={scope}/>
  {splitResourceScope(scope)[0]!=='build'&&<Table totals resourceScope={tableScope} title="Project environments" items={ordered} note="Live CPU is a five-minute average. Memory is the working set. DigitalOcean volume estimates use the project and backup PVC capacity requests. Database size includes PostgreSQL-backed attachments." columns={[project,field('Branch','branch'),field('Nodes','nodes'),cpu,memory,...requests,value('Database size','databaseBytes','bytes'),value('Project disk used','volumeDisk','bytes'),value('Build backup disk used','backupDisk','bytes'),value('Project PVC requested','storageRequest','bytes'),value('Build backup PVC requested','buildStorageRequest','bytes'),volumeCost]}/>}
  <Table totals resourceScope={tableScope} title="Build jobs" items={jobs} note="Latest retained jobs first. Completed jobs release compute resources. Peaks are the highest per-pod sample in the past 24 hours. The footer shows the highest peak across matching jobs. Scratch limits are summed for active jobs." columns={[project,name,field('Branch','buildBranch'),['Commit',row=>typeof row.commit==='string'?row.commit.slice(0,8):'—'],field('Status','phase'),['Created',row=>date(row.createdAt)],cpu,memory,...requests,value('Peak CPU','peakCpu','cores','max'),value('Peak memory','peakMemory','bytes','max'),value('Scratch used','scratchDisk','bytes'),value('Peak scratch (24h)','scratchPeak','bytes','max'),['Scratch limit',row=>metricValue(count(row.scratchLimit),'bytes'),data=>{const active=data.filter(row=>row.phase==='Active');return active.length?total(active,'scratchLimit','bytes','sum'):metricValue(0,'bytes');}]]}/>
 </>;
}
// OpenEBS LVM LocalPV: each worker's volume group (size, allocated, free) and every logical volume with its claim.
function OpenEbs(){const {snapshot:s}=useContext(InfrastructureContext)!;const o=s.openebs;
 if(!o)return <section className="infra-section"><h2>OpenEBS LVM</h2><p className="infra-note">OpenEBS LVM LocalPV is not installed on this cluster.</p></section>;
 const used=(r:Row)=>{const size=count(r.sizeBytes),free=count(r.freeBytes);return size!==null&&free!==null?size-free:null;};
 const share=(r:Row)=>{const u=used(r),size=count(r.sizeBytes);return u!==null&&size?Math.round(u/size*100):null;};
 const unhealthy=o.volumes.filter(v=>v.state!=='Ready'||v.pvPhase!=='Bound'||v.deleting);
 return <>
  <section className="infra-section"><h2>LVM volume groups</h2><p className="infra-note">Reported by the OpenEBS agent on each worker, refreshed about every minute. New volumes and grown volumes on a worker come out of its free space; a released volume returns its space once it is deleted.</p>
   <div className="infra-db-grid">{o.nodes.map(n=>{const p=share(n);return <article className="infra-db" key={text(n.node)+'/'+text(n.volumeGroup)}><h3>{text(n.node)} · {text(n.volumeGroup)}</h3><Badge tone={p===null?'unknown':p>=90?'bad':p>=80?'warn':'good'}>{p===null?'Not reported':p+'% allocated'}</Badge>
    <dl>{([['Size',metricValue(count(n.sizeBytes),'bytes')],['Allocated',metricValue(used(n),'bytes')],['Free',metricValue(count(n.freeBytes),'bytes')],['Logical volumes',text(n.volumes)],['Listed in Kubernetes',String(o.volumes.filter(v=>v.node===n.node&&v.volumeGroup===n.volumeGroup).length)]] as [string,ReactNode][]).map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl></article>;})}
   {!o.nodes.length&&<p className="infra-note">No OpenEBS LVM nodes reported.</p>}</div></section>
  {(unhealthy.length>0||o.missing.length>0)&&<div className="infra-warning" role="alert"><strong>Volumes needing attention</strong>{unhealthy.length>0&&<p>{unhealthy.length} logical volume(s) are not Ready, not Bound, or being deleted. A Released volume keeps its data and space until it is deleted.</p>}{o.missing.length>0&&<p>{o.missing.length} OpenEBS PersistentVolume(s) have no logical volume.</p>}</div>}
  <Table title="LVM volumes" items={o.volumes} note="One row per logical volume. Size is the allocated logical volume; filesystem used comes from kubelet while a pod mounts the volume." columns={[ns,['Claim',r=>text(r.claim)||'—'],field('Node','node'),['Size',r=>metricValue(count(r.capacityBytes),'bytes')],['Filesystem used',r=>metricValue(metric(s.metrics.volumes,{namespace:text(r.namespace),persistentvolumeclaim:text(r.claim)}),'bytes')],['LVM state',r=>r.deleting?<Badge tone="warn">Deleting</Badge>:<Badge tone={r.state==='Ready'?'good':r.state==='Failed'?'bad':'warn'}>{text(r.state)}</Badge>],['PersistentVolume',r=><Badge tone={r.pvPhase==='Bound'?'good':'warn'}>{text(r.pvPhase)}</Badge>],field('Reclaim policy','reclaim'),field('Volume','volume'),['Created',r=>date(r.createdAt)]]}/>
  {o.missing.length>0&&<Table title="OpenEBS PersistentVolumes without a logical volume" global items={o.missing} columns={[name,field('Claim','claim'),field('Status','phase')]}/>}
 </>;}
function Databases({main=false}:{main?:boolean}){const {snapshot:s,namespace,query}=useContext(InfrastructureContext)!;const data=main?s.databases.filter(d=>d.main):filterRows(s.databases,namespace,query);return <section className="infra-section"><h2>{main?'Main platform PostgreSQL':'PostgreSQL clusters'}</h2><p className="infra-note">HA reflects ready instances and placement across nodes. A completed backup is distinct from a verified restore.</p><div className="infra-db-grid">{data.map(d=><article className="infra-db" key={text(d.namespace)+'/'+text(d.name)}><h3>{text(d.name)}{d.main?' · Main platform':''}</h3>{health(d.healthy)} <Badge tone={d.ha==='Ready across nodes'?'good':'warn'}>{text(d.ha)}</Badge><dl>{[['Namespace',text(d.namespace)],['Primary',text(d.primary)||'Not elected'],['Instances ready',text(d.ready)+' / '+text(d.desired)],['Instance nodes',strings(d.instanceNodes)],['Volume per instance',text(d.storage)],['StorageClass',text(d.storageClass)],['Last completed backup',date(d.lastBackup)],['Backup object store',text(d.objectStore)],['Archiving',text(rows(d.conditions).find(c=>c.type==='ContinuousArchiving')?.status)],['Synchronous policy',d.synchronous?JSON.stringify(d.synchronous):'Not explicitly configured'],['Earliest recovery point',date(d.recoveryPoint)]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{value}</dd></div>)}</dl><details><summary>Conditions</summary><p>{conditions(d)}</p></details></article>)}{!data.length&&<p className="infra-note">No matching PostgreSQL clusters.</p>}</div></section>;}
function ProductionPlacement({capacity}:{capacity:NonNullable<Snapshot['capacity']>}){
 const units=(key:string,unit:string)=>metricValue(count(capacity.budget[key]),unit);
 return <Table title="Production placement" global items={capacity.workers}
  note={'One worker needs '+units('cpu','cores')+' of unreserved CPU, '+units('memory','bytes')+
   ' of unreserved and host-available memory, '+units('disk','bytes')+' of available disk, and eligible local volumes. This snapshot checks placement capacity. Create Project also checks platform readiness and subscription eligibility.'}
  columns={[name,
   ['Placement',row=><Badge tone={row.fits?'good':'warn'}>{text(row.result)}</Badge>],
   ['CPU unreserved',row=>metricValue(count(row.cpu),'cores')],
   ['Memory unreserved',row=>metricValue(count(row.memory),'bytes')],
   ['Host memory available',row=>metricValue(count(row.availableMemory),'bytes')],
   ['Disk available',row=>metricValue(count(row.disk),'bytes')]
  ]}/>;
}
export function Infrastructure({demo}:{demo:boolean}){
 const [selection,setSelection]=useState(()=>infrastructureSelection(location.search)),[paused,setPaused]=useState(false);
 const remote=useRemote('/api/infrastructure',parseInfrastructure,paused?0:30000,demo,'',true,25000),s=remote.data;
 useEffect(()=>{const back=()=>setSelection(infrastructureSelection(location.search));window.addEventListener('popstate',back);return()=>window.removeEventListener('popstate',back);},[]);
 function select(patch:Partial<typeof selection>){const next={...selection,...patch};setSelection(next);const q=new URLSearchParams(location.search);q.set('view',next.view.toLowerCase());for(const [k,v] of [['namespace',next.namespace],['search',next.query]])if(v)q.set(k,v);else q.delete(k);history.replaceState(null,'',location.pathname+'?'+q);}

 const phase=(r:Row)=><Badge tone={['Bound','completed','Succeeded','Running'].includes(text(r.phase))?'good':r.phase==='failed'?'bad':'warn'}>{text(r.phase)}</Badge>;
 let content:ReactNode;
 if(s)switch(selection.view){
 case 'Overview':content=<><Databases main/><Table title="Resources needing attention" items={concerns(s)} columns={[ns,name,field('Reason','reason')]} note="Historical warnings and retained backup failures may refer to recovered problems. Node conditions remain available in Nodes regardless of namespace."/><section className="infra-section"><h2>Monitoring collection</h2><p className="infra-note">{s.metrics.scrapeTargets.length?'Unreachable Prometheus scrape targets:':'No failing Prometheus targets returned. Review collection warnings for unavailable metrics.'}</p>{s.metrics.scrapeTargets.map((m,i)=><p key={i}>{text((m.labels as Row)?.job)} — {text(m.value)} down</p>)}</section></>;break;
 case 'Capacity':content=<CapacityPlanner plan={s.capacityPlan}/>;break;
 case 'Resource usage':content=<ProjectResources demo={demo} paused={paused}/>;break;
 case 'Running environments':content=<RunningResources demo={demo} paused={paused} namespace={selection.namespace} query={selection.query}/>;break;
 case 'Proxmox':content=<ProxmoxMonitor demo={demo} paused={paused}/>;break;
 case 'DigitalOcean Cost':content=<DigitalOceanEstimate snapshot={s}/>;break;
 case 'Oracle OCI Cost':content=<OciCostEstimate/>;break;
 case 'Nodes':content=<>{s.capacity&&<ProductionPlacement capacity={s.capacity}/>}<Table title="Nodes" items={s.nodes} global note="Cluster-scoped. Workload CPU is a five-minute rate; workload memory excludes host services and kernel memory." columns={[name,['Ready',r=>health(r.ready)],['Scheduling',r=>r.unschedulable?'Cordoned':'Enabled'],['Roles',r=>strings(r.roles)],field('Kubelet','version'),['Allocatable CPU',r=>text((r.allocatable as Row)?.cpu)],['Allocatable memory',r=>text((r.allocatable as Row)?.memory)],['Workload CPU',r=>metricValue(metric(s.metrics.cpu,{node:text(r.name)}),'cores')],['Workload memory',r=>metricValue(metric(s.metrics.memory,{node:text(r.name)}),'bytes')],['Conditions',conditions]]}/></>;break;
 case 'Namespaces':content=<Table title="Namespaces" items={s.namespaces.map(n=>{const pods=s.pods.filter(p=>p.namespace===n.name);return {...n,namespace:n.name,pods:pods.length,running:pods.filter(p=>p.ready).length,issues:pods.filter(p=>!p.ready&&p.phase!=='Succeeded'&&!p.deleting).length};})} columns={[name,field('Phase','phase'),field('Pods','pods'),field('Ready pods','running'),field('Pods needing attention','issues')]}/>;break;
 case 'Pods':content=<Table title="Pods" items={s.pods} note="Completed Jobs are shown alongside running workloads. Readiness is reported by Kubernetes." columns={[ns,name,['State',r=>r.deleting?<Badge tone="warn">Terminating</Badge>:health(r.phase==='Succeeded'||r.ready===true,text(r.phase),text(r.phase))],['Ready containers',r=>rows(r.containers).filter(c=>c.state!=='terminated'&&c.ready).length],['Restarts',r=>rows(r.containers).reduce((n,c)=>n+(count(c.restarts)||0),0)],field('Node','node'),['Created',r=>date(r.createdAt)],['Container details',r=><details><summary>Show containers</summary><pre>{rows(r.containers).map(c=>[c.name,c.state,c.reason||(c.ready?'Ready':'Not ready'),'restarts '+text(c.restarts),c.lastExit?'previous exit '+text(c.lastExit):''].filter(Boolean).join(' · ')).join('\n')}{'\n\nRequests and limits\n'+JSON.stringify(r.resources,null,2)}</pre></details>]]}/>;break;
 case 'Workloads':content=<Table title="Workloads" items={s.workloads} columns={[ns,name,field('Kind','kind'),['Ready',r=><Badge tone={Number(r.ready)>=Number(r.desired)?'good':'warn'}>{text(r.ready)} / {text(r.desired)}</Badge>],field('Updated','updated'),['Conditions',conditions]]}/>;break;
 case 'PostgreSQL':content=<Databases/>;break;
 case 'Backups':content=<><Table title="Backup schedules" items={s.schedules} note="CloudNativePG uses six-field cron syntax. An enabled schedule does not prove completion. Times use your browser time zone." columns={[ns,name,field('Cluster','cluster'),field('Schedule','schedule'),['State',r=><Badge tone={r.suspended?'warn':'good'}>{r.suspended?'Suspended':'Enabled'}</Badge>],['Last scheduled',r=>date(r.lastRun)],['Next scheduled',r=>date(r.nextRun)]]}/><Table title="PostgreSQL backups" items={[...s.backups].sort((a,b)=>text(b.createdAt).localeCompare(text(a.createdAt)))} note="Retained Kubernetes Backup objects. Completed does not mean restore-verified." columns={[ns,name,field('Cluster','cluster'),['Status',phase],field('Method','method'),['Started',r=>date(r.startedAt)],['Completed',r=>date(r.stoppedAt)]]}/><Table title="Barman Cloud object stores" items={s.stores} columns={[ns,name,field('Retention','retention'),['Recovery windows',r=>rows(r.recoveryWindows).map(w=>text(w.server)+' · last backup '+date(w.lastBackup)+' · earliest recovery '+date(w.firstRecovery)).join('\n')||'Not reported'],['Conditions',conditions]]}/></>;break;
 case 'OpenEBS':content=<OpenEbs/>;break;
 case 'Storage':content=<><Table title="Persistent volume claims" items={s.pvcs} note="Local/host-path claims may repeat shared backing-filesystem capacity and usage. Never add these values together as per-project usage." columns={[ns,name,['Status',phase],field('Requested','requested'),field('Reported capacity','capacity'),field('StorageClass','storageClass'),field('Volume','volume'),['Filesystem used',r=>metricValue(metric(s.metrics.volumes,{namespace:text(r.namespace),persistentvolumeclaim:text(r.name)}),'bytes')]]}/><Table title="Persistent volumes" items={s.pvs} global note="Cluster-scoped: all volumes remain visible with a namespace filter." columns={[name,field('Status','phase'),field('Capacity','capacity'),field('Claim','claim'),field('StorageClass','storageClass'),field('Driver','driver'),['Node affinity',r=>strings(r.nodes)],field('Reclaim policy','reclaim')]}/></>;break;
 case 'Networking':content=<><Table title="Gateways" items={s.gateways} columns={[ns,name,['Addresses',r=>strings(r.addresses)],['Accepted',r=>condition(r,'Accepted')],['Programmed',r=>condition(r,'Programmed')],['Listeners',r=>rows(r.listeners).map(l=>text(l.name)+' · '+conditions(l)).join('\n')]]}/><Table title="Routes" items={s.routes} columns={[ns,name,['Hosts',r=>strings(r.hostnames)],['Gateway status',r=>rows(r.parents).map(p=>text(p.name)+' · '+conditions(p)).join('\n')||'Not reported']]}/><Table title="TLS certificates" items={s.certificates} columns={[ns,name,['Domains',r=>strings(r.domains)],['Ready',r=>typeof r.expiresAt==='string'&&Date.parse(r.expiresAt)<=Date.now()?<Badge tone="bad">Expired</Badge>:health(r.ready)],['Expires',r=>date(r.expiresAt)],['Renewal',r=>date(r.renewAt)]]}/><Table title="Services" items={s.services} columns={[ns,name,field('Type','type'),field('Cluster address','address'),field('External address','external'),field('Ports','ports')]}/></>;break;
 case 'Events':content=<Table title="Recent Kubernetes warnings" items={s.events} note="Up to 200 most recent Warning events retained by Kubernetes. Events can describe a problem that has already recovered." columns={[ns,field('Resource','object'),field('Reason','reason'),field('Occurrences','count'),['Last observed',r=>date(r.timestamp)]]}/>;
 }
 const pods=s?.pods.filter(p=>p.phase!=='Succeeded'&&!p.deleting)||[];
 const cards=s?[['API readiness',s.apiReady===null?'Unknown':s.apiReady?'Ready':'Not ready',s.version],['Nodes ready',s.nodes.filter(n=>n.ready).length+' / '+s.nodes.length,'Kubernetes Ready condition'],['Active pods ready',pods.filter(p=>p.ready).length+' / '+pods.length,'Excludes completed and terminating pods'],['Namespaces',s.namespaces.length,'Cluster-wide inventory'],['PostgreSQL ready',s.databases.filter(d=>d.healthy).length+' / '+s.databases.length,'CloudNativePG Ready condition'],['Volume claims bound',s.pvcs.filter(p=>p.phase==='Bound').length+' / '+s.pvcs.length,'Persistent storage bindings']]:[];
 return <section className="infra-page" aria-label="Infrastructure Monitoring"><h1>Kubernetes Infrastructure</h1><p className="infra-note">Administrator · Read only · Cluster health, PostgreSQL availability, backups and storage. Summary cards show the full cluster.</p><div className="infra-controls"><label>Namespace<select value={selection.namespace} onChange={e=>select({namespace:e.target.value})}><option value="">All namespaces</option>{selection.namespace&&!s?.namespaces.some(n=>n.name===selection.namespace)&&<option value={selection.namespace}>{selection.namespace} (not in snapshot)</option>}{s?.namespaces.map(n=><option key={text(n.name)} value={text(n.name)}>{text(n.name)}</option>)}</select></label><label>Search<input type="search" placeholder="Resource name, node, or status" value={selection.query} onChange={e=>select({query:e.target.value})}/></label><button onClick={()=>setPaused(!paused)}>{paused?'Resume auto-refresh':'Pause auto-refresh'}</button><span role="status">{s?'Updated '+date(s.checkedAt)+' · '+(paused?'Paused':'Updates every 30 seconds'):'Loading infrastructure…'}</span></div>{remote.error&&<p className="infra-warning" role="alert">{remote.error} {s?'Showing the previous snapshot.':''} <button className="link" onClick={()=>void remote.refresh()}>Retry collection</button></p>}{s&&<InfrastructureContext.Provider value={{snapshot:s,namespace:selection.namespace,query:selection.query}}>{s.errors.length>0&&<div className="infra-warning" role="alert"><strong>Partial collection — some resources or metrics are unavailable.</strong>{s.errors.map((e,i)=><p key={i}>{text(e.source)} — {text(e.message)}</p>)}</div>}<div className="infra-cards">{cards.map(([label,value,note])=><article key={label} className="infra-summary"><h2>{label}</h2><strong>{value}</strong><p>{note}</p></article>)}</div><nav className="infra-tabs" aria-label="Infrastructure views">{infrastructureViews.map(view=><button key={view} aria-current={selection.view===view?'page':undefined} onClick={()=>select({view})}>{view}</button>)}</nav>{content}</InfrastructureContext.Provider>}</section>;
}
