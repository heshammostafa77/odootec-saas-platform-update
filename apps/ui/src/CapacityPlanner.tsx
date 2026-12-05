import {useState} from 'react';
import {Figure} from './DigitalOceanEstimate';
import {metricValue} from './monitor-data';
import {failureHeadroom,maxIfLargestFails,maxNow,placeOnWorkers,sizeChoices,sizedKind,workerFailureRoom,type CapacityPlan,type Kind} from './capacity-plan';

const cores=(v:number)=>metricValue(v,'cores'),bytes=(v:number|null)=>metricValue(v,'bytes');
const percent=(part:number,whole:number)=>whole>0?Math.round(part/whole*100):0;
function Meter({booked,used,total,label}:{booked:number;used:number;total:number;label:string}){
 const b=Math.min(100,percent(booked,total)),u=Math.min(100,percent(used,total));
 return <span className="cap-meter" role="img" aria-label={label+': '+b+'% booked, '+u+'% used'}>
  <span className="cap-meter-booked" style={{width:b+'%'}}/><span className="cap-meter-used" style={{width:u+'%'}}/>
 </span>;
}
const footprint=(k:Kind)=>cores(k.cpu)+' · '+bytes(k.memory)+(k.storage!==null?' · '+bytes(k.storage)+' disk':'');

type Row={kind:string;size:string;workers:string;disk:string;import:string;count:string};
const blankRow=(kind='projects'):Row=>({kind,size:'default',workers:'2',disk:'',import:'',count:'1'});
const whole=(v:string,max:number)=>Math.max(0,Math.min(max,Math.floor(Number(v)||0)));

export function CapacityPlanner({plan}:{plan:CapacityPlan|null|undefined}){
 const [rows,setRows]=useState<Row[]>([blankRow()]);
 if(!plan)return <section className="infra-section"><h2>Capacity</h2><p className="infra-note">Capacity data is unavailable. Review collection warnings above.</p></section>;
 const workers=plan.nodes.filter(n=>n.role==='worker'),usable=workers.filter(n=>n.usable),other=plan.nodes.filter(n=>!n.usable);
 const sum=(nodes:typeof plan.nodes,key:'cpu'|'memory',field:'allocatable'|'booked'|'used')=>nodes.reduce((t,n)=>t+n[key][field],0);
 const {cpu:alertCpu,memory:alertMemory}=plan.alert;
 const spare=failureHeadroom(plan),room=workerFailureRoom(plan);
 const disks=usable.map(n=>n.storageFree).filter((v):v is number=>v!==null);
 const kindOf=(id:string)=>plan.kinds.find(k=>k.id===id)||plan.kinds[0];
 const setRow=(i:number,change:Partial<Row>)=>setRows(rows.map((r,j)=>j===i?{...r,...change}:r));
 const sized=rows.map((r,i)=>{const kind=kindOf(r.kind);
  const size=sizeChoices(plan,kind).some(c=>c.id===r.size)?r.size:'default';
  return {row:r,kind:sizedKind(plan,kind,{size,workers:whole(r.workers,32),diskGiB:kind.disk?whole(r.disk,200):0,importGiB:kind.storage!==null?whole(r.import,200):0},'row-'+i),count:whole(r.count,500),size};});
 const wanted=sized.filter(d=>d.count>0).map(({kind,count})=>({kind,count}));
 const total=wanted.reduce((t,{kind,count})=>({cpu:t.cpu+kind.cpu*count,memory:t.memory+kind.memory*count}),{cpu:0,memory:0});
 const now=placeOnWorkers(plan,wanted),after=workerFailureRoom(plan,total),alertAfter=failureHeadroom(plan,total);
 const failOk=after.cpu>=0&&after.memory>=0,alertOk=alertAfter.cpu>=0&&alertAfter.memory>=0;
 const rowLabel=(id:string)=>sized.find(d=>d.kind.id===id)?.kind.label.toLowerCase()||id;
 const nodeCounts=plan.nodes.length+' nodes ('+workers.length+' worker'+(workers.length===1?'':'s')+(plan.nodes.length>workers.length?' and '+(plan.nodes.length-workers.length)+' control plane':'')+')';
 return <>
  <section className="infra-section infra-usage-summary">
   <h2>Cluster capacity</h2>
   <p className="infra-note">Booked is what pods reserve (requests). The scheduler and the portal's create checks place new environments by booked resources, so booked, not used, decides what still fits. Used is the live working set and five-minute CPU average. Totals count all {nodeCounts}; the worker figure matches Running environments.</p>
   {!plan.complete&&<p className="infra-warning" role="status">Some nodes or pods could not be read, so these figures may be low.</p>}
   <div className="infra-figure-grid">
    <Figure label="Memory booked" value={bytes(alertMemory.booked)} detail={'of '+bytes(alertMemory.allocatable)+' allocatable on '+nodeCounts+' · '+bytes(sum(workers,'memory','allocatable'))+' on workers · '+bytes(sum(plan.nodes,'memory','used'))+' used'} tone="teal"/>
    <Figure label="CPU booked" value={cores(alertCpu.booked)} detail={'of '+cores(alertCpu.allocatable)+' allocatable · '+cores(sum(workers,'cpu','allocatable'))+' on workers · '+cores(sum(plan.nodes,'cpu','used'))+' used'} tone="blue"/>
    <Figure label="Room for new environments if a worker fails" value={bytes(room.memory)} detail={cores(room.cpu)+' CPU · on the '+usable.length+' workers taking new environments, after losing the largest'} tone={room.memory<0||room.cpu<0?'amber':'purple'}/>
    <Figure label="Workers taking new environments" value={usable.length+' of '+workers.length} detail={bytes(sum(usable,'memory','allocatable')-sum(usable,'memory','booked'))+' memory and '+cores(sum(usable,'cpu','allocatable')-sum(usable,'cpu','booked'))+' CPU unbooked'+(workers.some(n=>!n.usable)?' · not taking: '+workers.filter(n=>!n.usable).map(n=>n.name+' ('+(n.reason||'unavailable')+')').join(', '):'')} tone="amber"/>
    {plan.storage&&<Figure label={'Disk free ('+plan.storage+')'} value={bytes(disks.reduce((t,v)=>t+v,0))} detail={disks.length?'on '+disks.length+' workers · at most '+bytes(Math.max(...disks))+' on one worker, which is what one environment can use':'not reported by the workers'} tone="teal"/>}
   </div>
   <p className="infra-note">Overcommit alert view (KubeCPUOvercommit and KubeMemoryOvercommit, counted over all {plan.nodes.length} nodes{other.length?' including '+other.map(n=>n.name).join(', '):''}): {bytes(spare.memory)} memory and {cores(spare.cpu)} CPU spare if the largest node fails; the alerts fire below zero.</p>
  </section>
  <section className="infra-section" aria-labelledby="cap-fit">
   <h2 id="cap-fit">How many more fit</h2>
   <p className="infra-note">At the portal's default size for each kind. Now: environments placed one at a time on the worker with the most free memory, keeping the free headroom the portal's create check requires. If a worker fails: what would still fit on the other workers that take new environments, never more than fit now. Kinds are counted on their own; use the calculator for a mix, other sizes, real clients and imports.</p>
   <div className="infra-table-wrap"><table><thead><tr>
    <th scope="col">Kind</th><th scope="col">Books per environment</th><th scope="col">Where the figure comes from</th><th scope="col">Fit now</th><th scope="col">If a worker fails</th><th scope="col">Notes</th>
   </tr></thead><tbody>{plan.kinds.map(kind=>{
    const fit=maxNow(plan,kind,500),fail=maxIfLargestFails(plan,kind);
    const notes=[fit.blocked?'Stops because '+fit.blocked.reason:'',
     kind.headroom?'Create check keeps '+bytes(kind.headroom.memory)+' and '+cores(kind.headroom.cpu)+' free on the chosen worker':'',
     kind.limit?kind.limit.current+' of '+kind.limit.max+' running (platform limit)':'',
     kind.perProject?'At most '+kind.perProject+' per project; no platform-wide limit':'',
     kind.storage===null&&['development','builds'].includes(kind.id)?'Database on the worker\'s scratch disk, not '+(plan.storage||'block storage'):'',
     kind.databaseInstances>1?kind.databaseInstances+' database instances on separate workers':'',
     kind.sharedDatabase?'Database on '+(kind.sharedDatabase.servers===1?'a shared server':kind.sharedDatabase.servers+' shared servers')+', booking '+bytes(kind.sharedDatabase.serverBooked.memory)+' and '+cores(kind.sharedDatabase.serverBooked.cpu)+', split over '+(kind.sharedDatabase.per?kind.sharedDatabase.per+' clients per server':(kind.sharedDatabase.clients??0)+' demos running now'):''].filter(Boolean);
    return <tr key={kind.id}><th scope="row">{kind.label}</th><td>{footprint(kind)}</td><td>{kind.source}</td>
     <td><strong>{fit.placed[kind.id]??0}</strong></td>
     <td><strong>{fail.count??'—'}</strong>{fail.count!==null&&<small className="infra-resource-detail">{fail.limiting==='The platform limit'?'Platform limit reached':fail.limiting==='Fit now'?'Same as fit now':fail.limiting+' runs out first'}</small>}</td>
     <td>{notes.map(n=><small key={n} className="infra-resource-detail">{n}</small>)}</td></tr>;
   })}</tbody></table></div>
   {!plan.kinds.some(k=>k.id==='demos')&&<p className="infra-note">Demo clients are not listed: no demo is running to measure. The Demos engine has its own settings.</p>}
   <p className="infra-note">Running more than one kind at once shares the same room, so the counts above are not additive.{plan.storage?' Disk is free space in '+plan.storage+' on each worker; one environment\'s disks must fit on one worker.':' Disk is not checked here: new volumes come from block storage.'}</p>
  </section>
  <section className="infra-section" aria-labelledby="cap-calc">
   <h2 id="cap-calc">Calculator</h2>
   <p className="infra-note">Add a line for each kind of client you plan to add. Size: the portal's default, a Production size (Small, Medium, Large), a planned size by Odoo workers (0.5 CPU and 384 MiB per worker on a 0.5 CPU and 512 MiB base, from the 2026-12-02 load test; the portal does not book by workers yet), or "Like" a running client, which copies its bookings and disks. Import size grows the disks as a database import does: database disk 2 × the database + 2 GiB, rollback disk 3.5 × the database.</p>
   {rows.map((r,i)=>{const {kind,size,count}=sized[i],base=kindOf(r.kind);
    const fit=maxNow(plan,kind,500),fail=maxIfLargestFails(plan,kind);
    return <fieldset key={i} className="cap-row"><legend>Line {i+1}</legend>
     <div className="infra-estimate-fields cap-inputs">
      <label>Kind<select value={base.id} onChange={e=>setRow(i,{kind:e.target.value,size:'default'})}>{plan.kinds.map(k=><option key={k.id} value={k.id}>{k.label}</option>)}</select></label>
      <label>Size<select value={size} onChange={e=>setRow(i,{size:e.target.value})}>{sizeChoices(plan,base).map(c=><option key={c.id} value={c.id}>{c.label}</option>)}</select></label>
      {size==='workers'&&<label>Odoo workers<input type="number" min="1" max="32" inputMode="numeric" value={r.workers} onChange={e=>setRow(i,{workers:e.target.value})}/></label>}
      {base.disk&&!size.startsWith('client:')&&<label>Database disk (GiB)<input type="number" min="0" max="200" inputMode="numeric" value={r.disk} placeholder={String(Math.round(base.disk.database/2**30))} onChange={e=>setRow(i,{disk:e.target.value})}/></label>}
      {base.storage!==null&&<label>Import size (GiB)<input type="number" min="0" max="200" inputMode="numeric" value={r.import} placeholder="0" onChange={e=>setRow(i,{import:e.target.value})}/></label>}
      <label>How many<input type="number" min="0" max="500" inputMode="numeric" value={r.count} placeholder="0" onChange={e=>setRow(i,{count:e.target.value})}/></label>
     </div>
     <p className="infra-note">Each books {footprint(kind)}. On their own: {fit.placed[kind.id]??0} fit now, {fail.count??'—'} if a worker fails.{count>0&&count>(fit.placed[kind.id]??0)?' This line alone does not fit.':''}</p>
     {rows.length>1&&<div className="infra-controls"><button type="button" onClick={()=>setRows(rows.filter((_,j)=>j!==i))}>Remove line {i+1}</button></div>}
    </fieldset>;})}
   <div className="infra-controls"><button type="button" onClick={()=>setRows([...rows,blankRow(rows[rows.length-1]?.kind)])}>Add a line</button></div>
   {wanted.length>0?<div className="cap-result">
    <p><strong>Adds {cores(total.cpu)} CPU and {bytes(total.memory)} memory booked.</strong></p>
    <p className={now.blocked?'infra-warning':'cap-ok'} role="status">{now.blocked?'Does not fit now: '+(Object.values(now.placed).some(n=>n>0)?'after placing '+Object.entries(now.placed).filter(([,n])=>n>0).map(([id,n])=>n+' × '+rowLabel(id)).join(', ')+', ':'')+'the next '+rowLabel(now.blocked.kind)+' does not fit because '+now.blocked.reason+'.':'Fits on the current workers.'}</p>
    <p className={failOk?'cap-ok':'infra-warning'} role="status">{failOk?'Still fits if a worker fails: '+bytes(after.memory)+' and '+cores(after.cpu)+' CPU to spare on the other workers.':'Would not fit if a worker fails: short by '+[after.memory<0?bytes(-after.memory)+' memory':'',after.cpu<0?cores(-after.cpu)+' CPU':''].filter(Boolean).join(' and ')+'.'}</p>
    {!alertOk&&<p className="infra-warning" role="status">The overcommit alerts (all {plan.nodes.length} nodes) would fire: short by {[alertAfter.memory<0?bytes(-alertAfter.memory)+' memory':'',alertAfter.cpu<0?cores(-alertAfter.cpu)+' CPU':''].filter(Boolean).join(' and ')}.</p>}
    {!now.blocked&&<div className="infra-table-wrap"><table><thead><tr><th scope="col">Worker</th><th scope="col">Memory unbooked after</th><th scope="col">CPU unbooked after</th>{plan.storage&&<th scope="col">Disk free after</th>}</tr></thead>
     <tbody>{now.workers.map(w=><tr key={w.name}><th scope="row">{w.name}</th><td>{bytes(w.memory)}</td><td>{cores(w.cpu)}</td>{plan.storage&&<td>{bytes(w.storage)}</td>}</tr>)}</tbody></table></div>}
   </div>:<p className="infra-note">Results show here.</p>}
  </section>
  <section className="infra-section" aria-labelledby="cap-areas">
   <h2 id="cap-areas">Booked and used by area</h2>
   <p className="infra-note">Bars are shares of all allocatable resources: dark is booked, light is used. Environments count running Odoo and database pods.</p>
   <div className="infra-table-wrap"><table><thead><tr><th scope="col">Area</th><th scope="col">Environments</th><th scope="col">Memory booked</th><th scope="col">Memory used</th><th scope="col">CPU booked</th><th scope="col">CPU used</th></tr></thead>
    <tbody>{plan.areas.map(a=><tr key={a.id}><th scope="row">{a.label}</th><td>{['builds','platform'].includes(a.id)?'—':a.environments}</td>
     <td>{bytes(a.memory.booked)}<Meter booked={a.memory.booked} used={a.memory.used} total={alertMemory.allocatable} label={a.label+' memory'}/></td><td>{bytes(a.memory.used)}</td>
     <td>{cores(a.cpu.booked)}<Meter booked={a.cpu.booked} used={a.cpu.used} total={alertCpu.allocatable} label={a.label+' CPU'}/></td><td>{cores(a.cpu.used)}</td></tr>)}</tbody></table></div>
  </section>
  <section className="infra-section" aria-labelledby="cap-nodes">
   <h2 id="cap-nodes">Nodes</h2>
   <p className="infra-note">Read live from the cluster, so a resized worker shows here after its kubelet reports the new size. Host memory available is what the kernel reports and can be lower than unbooked memory.</p>
   <div className="infra-table-wrap"><table><thead><tr><th scope="col">Node</th><th scope="col">Takes new environments</th><th scope="col">Memory booked</th><th scope="col">Memory used</th><th scope="col">CPU booked</th><th scope="col">CPU used</th><th scope="col">Host memory available</th>{plan.storage&&<th scope="col">Disk free ({plan.storage})</th>}</tr></thead>
    <tbody>{plan.nodes.map(n=><tr key={n.name}><th scope="row">{n.name}<small className="infra-resource-detail">{n.role==='control-plane'?'Control plane':'Worker'}</small></th>
     <td><span className={'infra-badge infra-'+(n.usable?'good':n.ready?'unknown':'bad')}>{n.usable?'Yes':'No ('+(n.reason||'unavailable')+')'}</span></td>
     <td>{bytes(n.memory.booked)} of {bytes(n.memory.allocatable)}<Meter booked={n.memory.booked} used={n.memory.used} total={n.memory.allocatable} label={n.name+' memory'}/></td><td>{bytes(n.memory.used)}</td>
     <td>{cores(n.cpu.booked)} of {cores(n.cpu.allocatable)}<Meter booked={n.cpu.booked} used={n.cpu.used} total={n.cpu.allocatable} label={n.name+' CPU'}/></td><td>{cores(n.cpu.used)}</td>
     <td>{bytes(n.hostAvailableMemory)}</td>{plan.storage&&<td>{bytes(n.storageFree)}</td>}</tr>)}</tbody></table></div>
   <p className="infra-note">Largest node: {bytes(alertMemory.largest)} memory and {cores(alertCpu.largest)} CPU. {alertCpu.source==='prometheus'?'Booked totals use the same Prometheus rules as the overcommit alerts.':'Booked totals are summed from pod requests (the alert rules were not available).'}</p>
  </section>
 </>;
}
