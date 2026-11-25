import {useState} from 'react';
import type {Project} from './projects';
import {parseRuntime,runtimeUrl,setWorkers} from './settings-data';
import {useRemote} from './useRemote';
import {addressSpaceOverheadMiB,memoryProblem,reservedMemoryMiB,suggestedWorkerLimits,workerLimitFields,workerLimitProblem,workerLimitsEqual,type WorkerLimits} from './worker-limits';

// Project Settings → Odoo Workers: HTTP workers, cron workers (scheduled actions) and, with 2 or more
// HTTP workers, the per-worker limits. One request, one Production restart.
export function WorkerSettings({project,demo,disabled,run}:{project:Project;demo:boolean;disabled:boolean;run:(change:()=>Promise<unknown>,success:string)=>Promise<void>}){
  const current=project.workerLimits??null;
  const [workers,chooseWorkers]=useState(project.httpWorkers??0);
  const multiprocess=workers>0;
  const currentCron=project.cronThreads??0,podMemoryMiB=project.podMemoryMiB??null;
  const [cronThreads,chooseCron]=useState(currentCron),[sendQueued,setSendQueued]=useState(false);
  // Until the owner types a limit (or the project already has its own), the suggestion follows the
  // HTTP and cron worker counts so the form always starts from values that fit this pod.
  const [typed,setTyped]=useState<WorkerLimits|null>(current);
  const fit=suggestedWorkerLimits({workers,cronThreads,podMemoryMiB},typed??undefined);
  const limits=typed??fit;
  const cronChanged=cronThreads!==currentCron;
  // Turning cron workers on or off gets the Production Runtime safety review (queued mail, active builds, overdue actions).
  const review=useRemote(runtimeUrl(project.name,cronChanged?{cronThreads}:undefined),parseRuntime,0,demo,'',cronChanged,20000);
  const queued=cronChanged&&cronThreads>0?review.data?.refusals.find(r=>/queued outgoing/.test(r)):undefined;
  const refusals=cronChanged?(review.data?.refusals??[]).filter(r=>!/in Odoo Workers$/.test(r)&&!(sendQueued&&/queued outgoing/.test(r))):[];
  const problem=multiprocess?workerLimitProblem(limits,{workers,cronThreads,podMemoryMiB}):'';
  const changed=cronChanged||workers!==project.httpWorkers||(multiprocess&&!workerLimitsEqual(limits,current));
  const blocked=Boolean(problem)||refusals.length>0||(cronChanged&&!review.data);
  const set=(field:keyof WorkerLimits,value:string)=>setTyped({...limits,[field]:value===''?NaN:Number(value)});
  const canFit=Boolean(problem)&&memoryProblem(problem)&&!workerLimitProblem(fit,{workers,cronThreads,podMemoryMiB});
  return <form className="worker-settings" onSubmit={e=>{e.preventDefault();if(!blocked)void run(()=>setWorkers(project.name,workers,multiprocess?limits:null,fetch,cronThreads,sendQueued),'Worker settings saved. Check Status for Production rollout progress.');}}>
    <div className="settings-form-controls">
      <label>HTTP workers <select aria-label="Production HTTP workers" value={workers} disabled={disabled} onChange={e=>chooseWorkers(Number(e.target.value))}>{[0,2,3,4].map(n=><option key={n} value={n}>{n===0?'Threaded mode':n}</option>)}</select></label>
      <label>Cron workers <select aria-label="Production cron workers" value={cronThreads} disabled={disabled} onChange={e=>chooseCron(Number(e.target.value))}>{[0,1,2].map(n=><option key={n} value={n}>{n===0?'Off (no scheduled actions)':n}</option>)}</select></label>
    </div>
    <p className="settings-note worker-kinds"><strong>HTTP workers</strong> serve web pages and API requests; threaded mode serves them from one process. <strong>Cron workers</strong> run scheduled actions such as e-mail queues, recurring invoices and automations. Staging and Development never run scheduled actions.</p>
    {cronChanged&&review.loading&&!review.data&&<p role="status">Checking scheduled actions and mail…</p>}
    {cronChanged&&review.error&&<p role="alert">{review.error}</p>}
    {cronChanged&&review.data?.warnings.map(w=><p key={w} className="build-warning-line"><strong>Warning</strong> {w}</p>)}
    {queued&&<label className="settings-checkbox"><input type="checkbox" checked={sendQueued} disabled={disabled} onChange={e=>setSendQueued(e.target.checked)}/> Send the {review.data!.database.queuedMail} queued e-mails</label>}
    {refusals.map(r=><p key={r} role="alert">{r}</p>)}
    <fieldset className="worker-limits" disabled={disabled||!multiprocess}>
      <legend>Worker limits</legend>
      <p className="settings-note">{multiprocess
        ?<>Odoo counts each worker&apos;s address space, about {addressSpaceOverheadMiB} MiB more than the memory it holds: an idle worker already has about 300 MiB. A worker past the soft limit is replaced after its request; the hard limit leaves room for one large request, such as building the web assets.{podMemoryMiB?<> The {workers} HTTP workers{cronThreads?<> and {cronThreads===1?'the cron worker':cronThreads+' cron workers'}</>:null} must fit in this pod&apos;s {podMemoryMiB} MiB memory limit, less {reservedMemoryMiB} MiB kept for Odoo&apos;s main and live-chat processes.</>:null}{!current&&<> Production now runs Odoo&apos;s defaults; the values below are suggested to fit this pod and follow the worker counts until you change one.</>}</>
        :'Limits apply only with 2 to 4 HTTP workers. Threaded mode removes them and uses Odoo defaults.'}</p>
      <div className="worker-limit-grid">{workerLimitFields.map(({field,label,unit,min,max,help})=><label key={field}><span>{label}</span>
        <span className="worker-limit-input"><input type="number" inputMode="numeric" min={min} max={max} step={1} required={multiprocess} value={Number.isFinite(limits[field])?limits[field]:''}
          aria-describedby={'worker-limit-'+field} onChange={e=>set(field,e.target.value)}/><small>{unit}</small></span>
        <small id={'worker-limit-'+field}>{help}</small></label>)}</div>
      {problem&&<p role="alert" className="worker-limit-problem">{problem}</p>}
      {canFit&&<p className="worker-limit-fit"><button type="button" onClick={()=>setTyped(fit)}>Fit to this pod ({fit.memorySoftMiB} / {fit.memoryHardMiB} MiB)</button> Or choose fewer workers.</p>}
    </fieldset>
    <div className="settings-form-controls"><button disabled={disabled||!project.ready||project.expired||!changed||blocked}>Apply (restarts Production Odoo)</button></div>
  </form>;
}
