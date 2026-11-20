import {useState} from 'react';
import type {Project} from './projects';
import {setWorkers} from './settings-data';
import {workerLimitFields,workerLimitProblem,workerLimitsEqual,type WorkerLimits} from './worker-limits';

const fallback:WorkerLimits={memorySoftMiB:2048,memoryHardMiB:2560,timeCpu:60,timeReal:120,request:65536};

// Project Settings → Odoo Workers: HTTP workers and, with 2 or more, the per-worker limits.
export function WorkerSettings({project,disabled,run}:{project:Project;disabled:boolean;run:(change:()=>Promise<unknown>,success:string)=>Promise<void>}){
  const current=project.workerLimits??null;
  const [workers,chooseWorkers]=useState(project.httpWorkers??0);
  const [limits,setLimits]=useState<WorkerLimits>(current??project.workerLimitDefaults??fallback);
  const multiprocess=workers>0;
  const cronThreads=project.cronThreads??0,podMemoryMiB=project.podMemoryMiB??null;
  const problem=multiprocess?workerLimitProblem(limits,{workers,cronThreads,podMemoryMiB}):'';
  const changed=workers!==project.httpWorkers||(multiprocess&&!workerLimitsEqual(limits,current));
  const set=(field:keyof WorkerLimits,value:string)=>setLimits(previous=>({...previous,[field]:value===''?NaN:Number(value)}));
  return <form className="worker-settings" onSubmit={e=>{e.preventDefault();if(!problem)void run(()=>setWorkers(project.name,workers,multiprocess?limits:null),'Worker settings saved. Check Status for Production rollout progress.');}}>
    <div className="settings-form-controls">
      <label>HTTP workers per Odoo pod <select aria-label="Production HTTP workers" value={workers} disabled={disabled} onChange={e=>chooseWorkers(Number(e.target.value))}>{[0,2,3,4].map(n=><option key={n} value={n}>{n===0?'Threaded mode':n}</option>)}</select></label>
    </div>
    <fieldset className="worker-limits" disabled={disabled||!multiprocess}>
      <legend>Worker limits</legend>
      <p className="settings-note">{multiprocess
        ?<>Each of the {workers} HTTP workers and {cronThreads===1?'1 scheduled-action worker':cronThreads+' scheduled-action workers'} (Production Runtime) may grow to the soft limit.{podMemoryMiB?<> Together they must fit in this pod&apos;s {podMemoryMiB} MiB memory limit.</>:null}{!current&&<> Production now runs Odoo&apos;s defaults; the values below are suggested to fit this pod.</>}</>
        :'Limits apply only with 2 to 4 HTTP workers. Threaded mode removes them and uses Odoo defaults.'}</p>
      <div className="worker-limit-grid">{workerLimitFields.map(({field,label,unit,min,max,help})=><label key={field}><span>{label}</span>
        <span className="worker-limit-input"><input type="number" inputMode="numeric" min={min} max={max} step={1} required={multiprocess} value={Number.isFinite(limits[field])?limits[field]:''}
          aria-describedby={'worker-limit-'+field} onChange={e=>set(field,e.target.value)}/><small>{unit}</small></span>
        <small id={'worker-limit-'+field}>{help}</small></label>)}</div>
      {problem&&<p role="alert" className="worker-limit-problem">{problem}</p>}
    </fieldset>
    <div className="settings-form-controls"><button disabled={disabled||!project.ready||project.expired||!changed||Boolean(problem)}>Apply (restarts Production Odoo)</button></div>
  </form>;
}
