import {useState} from 'react';
import {Figure} from './DigitalOceanEstimate';
import {metricValue} from './monitor-data';
import {failureHeadroom,maxIfLargestFails,maxNow,placeOnWorkers,type CapacityPlan,type Kind} from './capacity-plan';

const cores=(v:number)=>metricValue(v,'cores'),bytes=(v:number|null)=>metricValue(v,'bytes');
const percent=(part:number,whole:number)=>whole>0?Math.round(part/whole*100):0;
function Meter({booked,used,total,label}:{booked:number;used:number;total:number;label:string}){
 const b=Math.min(100,percent(booked,total)),u=Math.min(100,percent(used,total));
 return <span className="cap-meter" role="img" aria-label={label+': '+b+'% booked, '+u+'% used'}>
  <span className="cap-meter-booked" style={{width:b+'%'}}/><span className="cap-meter-used" style={{width:u+'%'}}/>
 </span>;
}
const footprint=(k:Kind)=>cores(k.cpu)+' · '+bytes(k.memory)+(k.storage!==null?' · '+bytes(k.storage)+' disk':'');
const label=(plan:CapacityPlan,id:string)=>plan.kinds.find(k=>k.id===id)?.label.toLowerCase()||id;

export function CapacityPlanner({plan}:{plan:CapacityPlan|null|undefined}){
 const [counts,setCounts]=useState<Record<string,string>>({});
 if(!plan)return <section className="infra-section"><h2>Capacity</h2><p className="infra-note">Capacity data is unavailable. Review collection warnings above.</p></section>;
 const workers=plan.nodes.filter(n=>n.role==='worker'),usable=workers.filter(n=>n.usable);
 const sum=(nodes:typeof plan.nodes,key:'cpu'|'memory',field:'allocatable'|'booked'|'used')=>nodes.reduce((t,n)=>t+n[key][field],0);
 const {cpu:alertCpu,memory:alertMemory}=plan.alert;
 const spare=failureHeadroom(plan);
 const demand=plan.kinds.map(kind=>({kind,count:Math.max(0,Math.min(500,Math.floor(Number(counts[kind.id])||0)))}));
 const wanted=demand.filter(d=>d.count>0);
 const total=wanted.reduce((t,{kind,count})=>({cpu:t.cpu+kind.cpu*count,memory:t.memory+kind.memory*count}),{cpu:0,memory:0});
 const now=placeOnWorkers(plan,wanted),after=failureHeadroom(plan,total);
 const failOk=after.cpu>=0&&after.memory>=0;
 return <>
  <section className="infra-section infra-usage-summary">
   <h2>Cluster capacity</h2>
   <p className="infra-note">Booked is what pods reserve (requests). The scheduler and the portal's create checks place new environments by booked resources, so booked, not used, decides what still fits. Used is the live working set and five-minute CPU average.</p>
   {!plan.complete&&<p className="infra-warning" role="status">Some nodes or pods could not be read, so these figures may be low.</p>}
   <div className="infra-figure-grid">
    <Figure label="Memory booked" value={bytes(alertMemory.booked)} detail={'of '+bytes(alertMemory.allocatable)+' allocatable on '+plan.nodes.length+' nodes · '+bytes(sum(plan.nodes,'memory','used'))+' used'} tone="teal"/>
    <Figure label="CPU booked" value={cores(alertCpu.booked)} detail={'of '+cores(alertCpu.allocatable)+' allocatable · '+cores(sum(plan.nodes,'cpu','used'))+' used'} tone="blue"/>
    <Figure label="Spare if the largest node fails" value={bytes(spare.memory)} detail={cores(spare.cpu)+' CPU · alerts fire below zero'} tone={spare.memory<0||spare.cpu<0?'amber':'purple'}/>
    <Figure label="Workers taking new environments" value={usable.length+' of '+workers.length} detail={bytes(sum(usable,'memory','allocatable')-sum(usable,'memory','booked'))+' memory and '+cores(sum(usable,'cpu','allocatable')-sum(usable,'cpu','booked'))+' CPU unbooked'} tone="amber"/>
   </div>
  </section>
  <section className="infra-section" aria-labelledby="cap-fit">
   <h2 id="cap-fit">How many more fit</h2>
   <p className="infra-note">Now: environments placed one at a time on the worker with the most free memory, keeping the free headroom the portal's create check requires. If the largest node fails: the KubeCPUOvercommit and KubeMemoryOvercommit rule, which needs every booked pod to fit on the remaining nodes. Kinds are counted on their own; use the calculator for a mix.</p>
   <div className="infra-table-wrap"><table><thead><tr>
    <th scope="col">Kind</th><th scope="col">Books per environment</th><th scope="col">Where the figure comes from</th><th scope="col">Fit now</th><th scope="col">If the largest node fails</th><th scope="col">Notes</th>
   </tr></thead><tbody>{plan.kinds.map(kind=>{
    const fit=maxNow(plan,kind,500),fail=maxIfLargestFails(plan,kind);
    const notes=[fit.blocked?'Then limited by '+fit.blocked.reason:'',
     kind.headroom?'Create check keeps '+bytes(kind.headroom.memory)+' and '+cores(kind.headroom.cpu)+' free on the chosen worker':'',
     kind.limit?kind.limit.current+' of '+kind.limit.max+' exist'+(kind.limit.perProject?', at most '+kind.limit.perProject+' per project':''):'',
     kind.databaseInstances>1?kind.databaseInstances+' database instances on separate workers':''].filter(Boolean);
    return <tr key={kind.id}><th scope="row">{kind.label}</th><td>{footprint(kind)}</td><td>{kind.source}</td>
     <td><strong>{fit.placed[kind.id]??0}</strong></td>
     <td><strong>{fail.count??'—'}</strong>{fail.count!==null&&<small className="infra-resource-detail">{fail.limiting==="The configured limit"?"Configured limit reached":fail.limiting+" runs out first"}</small>}</td>
     <td>{notes.map(n=><small key={n} className="infra-resource-detail">{n}</small>)}</td></tr>;
   })}</tbody></table></div>
   {!plan.kinds.some(k=>k.id==='demos')&&<p className="infra-note">Demo clients are not listed: no demo is running to measure. The Demos engine has its own settings.</p>}
   <p className="infra-note">Running more than one kind at once shares the same room, so the counts above are not additive.{plan.storage?' Disk is free space in '+plan.storage+' on each worker.':' Disk is not checked here: new volumes come from block storage.'}</p>
  </section>
  <section className="infra-section" aria-labelledby="cap-calc">
   <h2 id="cap-calc">Calculator</h2>
   <p className="infra-note">Enter how many new environments you plan to add.</p>
   <div className="infra-estimate-fields cap-inputs">{plan.kinds.map(kind=><label key={kind.id}>{kind.label}
    <input type="number" min="0" max="500" inputMode="numeric" value={counts[kind.id]??''} placeholder="0" onChange={e=>setCounts({...counts,[kind.id]:e.target.value})}/></label>)}</div>
   {wanted.length>0?<div className="cap-result">
    <p><strong>Adds {cores(total.cpu)} CPU and {bytes(total.memory)} memory booked.</strong></p>
    <p className={now.blocked?'infra-warning':'cap-ok'} role="status">{now.blocked?'Does not fit now: after '+Object.entries(now.placed).map(([id,n])=>n+' '+label(plan,id)).join(', ')+', the next '+label(plan,now.blocked.kind)+' needs more '+now.blocked.reason+'.':'Fits on the current workers.'}</p>
    <p className={failOk?'cap-ok':'infra-warning'} role="status">{failOk?'Still fits if the largest node fails: '+bytes(after.memory)+' and '+cores(after.cpu)+' CPU to spare.':'Would not survive losing the largest node: short by '+[after.memory<0?bytes(-after.memory)+' memory':'',after.cpu<0?cores(-after.cpu)+' CPU':''].filter(Boolean).join(' and ')+'. The overcommit alerts would fire.'}</p>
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
     <td><span className={'infra-badge infra-'+(n.usable?'good':n.ready?'unknown':'bad')}>{n.usable?'Yes':n.role==='control-plane'?'No (control plane)':n.ready?'No (cordoned or tainted)':'Not ready'}</span></td>
     <td>{bytes(n.memory.booked)} of {bytes(n.memory.allocatable)}<Meter booked={n.memory.booked} used={n.memory.used} total={n.memory.allocatable} label={n.name+' memory'}/></td><td>{bytes(n.memory.used)}</td>
     <td>{cores(n.cpu.booked)} of {cores(n.cpu.allocatable)}<Meter booked={n.cpu.booked} used={n.cpu.used} total={n.cpu.allocatable} label={n.name+' CPU'}/></td><td>{cores(n.cpu.used)}</td>
     <td>{bytes(n.hostAvailableMemory)}</td>{plan.storage&&<td>{bytes(n.storageFree)}</td>}</tr>)}</tbody></table></div>
   <p className="infra-note">Largest node: {bytes(alertMemory.largest)} memory and {cores(alertCpu.largest)} CPU. {alertCpu.source==='prometheus'?'Booked totals use the same Prometheus rules as the overcommit alerts.':'Booked totals are summed from pod requests (the alert rules were not available).'}</p>
  </section>
 </>;
}
