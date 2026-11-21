import {useState} from 'react';
import type {Project} from './projects';
import {applySize,growDisk,parseSize,sizeUrl,type SizeDisk,type SizePreset} from './settings-data';
import {useRemote} from './useRemote';
import {workerLimitProblem} from './worker-limits';
import {metricValue} from './monitor-data';

// Memory each preset reserves on the worker (the server's production-size.mjs is the authority).
const reservedMiB:Record<string,number>={small:512,medium:1024,large:2048};
const describe=(p:SizePreset)=>p.label+' · '+p.cpu+' CPU · '+(p.memoryMiB/1024)+' GiB';

// Project Settings → Production size: CPU and memory presets for Production Odoo, and growing its
// database and rollback disks. A SaaS subscription shows its plan read-only; the Store changes it.
export function ProductionSize({project,environment,demo,disabled,run}:{project:Project;environment?:string;demo:boolean;disabled:boolean;run:(change:()=>Promise<unknown>,success:string)=>Promise<void>}){
 const remote=useRemote(sizeUrl(project.name,environment),parseSize,30000,demo,'',true,15000);
 const data=remote.data;
 const [choice,setChoice]=useState<string|null>(null);
 const [targets,setTargets]=useState<Record<string,string>>({});
 if(!data)return <>{remote.error?<p role="alert">{remote.error} <button className="link" onClick={()=>void remote.refresh()}>Retry</button></p>:<p role="status">Loading Production size…</p>}</>;
 const current=data.presets.find(p=>p.id===data.size.preset);
 const selected=data.presets.find(p=>p.id===(choice??data.size.preset));
 // Same checks as the server, before anything is sent.
 const workers=project.httpWorkers??0,limits=project.workerLimits??null;
 const fitProblem=selected&&workers&&limits?workerLimitProblem(limits,{workers,cronThreads:project.cronThreads??0,podMemoryMiB:selected.memoryMiB}):'';
 const roomProblem=selected&&data.freeMemoryMiB!==null&&data.freeMemoryMiB<(reservedMiB[selected.id]??0)
  ?`${data.node||'The worker'} has ${data.freeMemoryMiB} MiB of memory free to reserve; ${selected.label} reserves ${reservedMiB[selected.id]} MiB.`:'';
 const problem=fitProblem?`The current Odoo Workers settings do not fit ${selected!.label}: ${fitProblem} Change Odoo Workers first.`:roomProblem;
 const changed=Boolean(selected&&selected.id!==data.size.preset);
 const refresh=async(change:()=>Promise<unknown>,success:string)=>{await run(change,success);setChoice(null);setTargets({});void remote.refresh();};
 const diskRow=(disk:SizeDisk)=>{
  const raw=targets[disk.id]??'',target=Number(raw),min=Math.floor(disk.sizeGiB)+1;
  // Network block storage (e.g. DigitalOcean) has no per-worker limit; node-local disks stop at the worker's free space.
  const max=disk.networkStorage?200:disk.freeGiB===null?min:Math.floor(disk.sizeGiB+disk.freeGiB);
  const valid=Number.isInteger(target)&&target>=min&&target<=Math.min(200,max);
  return <tr key={disk.id}><th scope="row">{disk.label[0].toUpperCase()+disk.label.slice(1)}</th>
   <td>{disk.sizeGiB} GiB{disk.usedBytes!==null&&<small> · {metricValue(disk.usedBytes,'bytes')} used</small>}</td>
   <td>{data.readOnly?<small>Managed in the Store</small>:!disk.growable?<small>Fixed storage (cannot grow)</small>:
    <form className="disk-grow" onSubmit={e=>{e.preventDefault();if(valid)void refresh(()=>growDisk(project.name,disk.id,target,fetch,environment),`Growing the ${disk.label} to ${target} GiB. Odoo keeps running.`);}}>
     <label>Grow to <input type="number" inputMode="numeric" min={min} max={Math.min(200,max)} step={1} value={raw} placeholder={String(min)} disabled={disabled}
      aria-label={`New ${disk.label} size in GiB`} onChange={e=>setTargets(t=>({...t,[disk.id]:e.target.value}))}/> GiB</label>
     <button disabled={disabled||!valid}>Grow</button>
     {disk.networkStorage?<small>Network block storage</small>:disk.freeGiB!==null&&<small>{disk.freeGiB} GiB free on {disk.node}</small>}
    </form>}</td></tr>;
 };
 return <div className="production-size">
  {data.readOnly&&<p className="settings-note">This subscription&apos;s size is part of its plan. Change it in the Store.</p>}
  {!data.staging&&<p className="settings-note">Now: <strong>{current?describe(current):`Custom · ${data.size.cpuMillis/1000} CPU · ${data.size.memoryMiB} MiB`}</strong>{data.node&&<> on {data.node}</>}.</p>}
  {!data.readOnly&&!data.staging&&<form onSubmit={e=>{e.preventDefault();if(selected&&changed&&!problem)void refresh(()=>applySize(project.name,selected.id),`Saved. Production Odoo restarts as ${selected.label}. Check Odoo Workers for new suggested limits.`);}}>
   <fieldset className="size-presets" disabled={disabled}><legend>Size</legend>
    {data.presets.map(p=><label key={p.id}><input type="radio" name="production-size" value={p.id} checked={(choice??data.size.preset)===p.id} onChange={()=>setChoice(p.id)}/>
     <span>{describe(p)}{p.id===data.size.preset&&<small> (current)</small>}</span></label>)}
   </fieldset>
   {changed&&problem&&<p role="alert" className="worker-limit-problem">{problem}</p>}
   <div className="settings-form-controls"><button disabled={disabled||!changed||Boolean(problem)||!project.ready}>Apply size (restarts Production Odoo)</button></div>
  </form>}
  <table className="disk-table"><caption>Disks</caption><tbody>{data.disks.map(diskRow)}</tbody></table>
  <p className="settings-note">Disks only grow, while Odoo keeps running (about a minute).</p>
 </div>;
}
