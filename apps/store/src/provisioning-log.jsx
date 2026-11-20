import React, { useEffect, useState } from 'react';
import { api, Icon } from './ui.jsx';

// Administrator step log for one subscription (Requests → a subscription). Store jobs and the
// HMLAB managed-SaaS steps, each with status, start, end and duration; refreshed while it runs.
const clock = value => value ? new Intl.DateTimeFormat(undefined,{timeStyle:'medium'}).format(new Date(value)) : '';
const full = value => value ? new Intl.DateTimeFormat(undefined,{dateStyle:'medium',timeStyle:'medium'}).format(new Date(value)) : '';
export function duration(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '';
  const seconds = Math.floor(ms/1000);
  if (seconds < 60) return seconds+'s';
  const minutes = Math.floor(seconds/60);
  if (minutes < 60) return minutes+'m '+String(seconds%60).padStart(2,'0')+'s';
  return Math.floor(minutes/60)+'h '+String(minutes%60).padStart(2,'0')+'m';
}
const statusText = {pending:'Pending',running:'Running',done:'Done',failed:'Failed'};
const icon = {done:'check',failed:'alert',running:'refresh',pending:'clock'};

function Step({step,now,nested=false}) {
  const end = step.finishedAt ? Date.parse(step.finishedAt) : step.status==='running' ? now : null;
  const took = step.startedAt && end ? duration(end-Date.parse(step.startedAt)) : '';
  return <li className="step-log-item" data-state={step.status} data-nested={nested || undefined}>
    <span className="step-log-dot" aria-hidden="true"><Icon name={icon[step.status]}/></span>
    <div className="step-log-body">
      <div className="step-log-line">
        <strong>{step.label}</strong>
        <span className="step-log-status">{statusText[step.status]}</span>
        <span className="step-log-time">
          {step.startedAt && <time dateTime={step.startedAt} title={full(step.startedAt)}>{clock(step.startedAt)}</time>}
          {step.finishedAt && <> → <time dateTime={step.finishedAt} title={full(step.finishedAt)}>{clock(step.finishedAt)}</time></>}
        </span>
        <span className="step-log-duration">{took}</span>
      </div>
      {step.detail && <p className="step-log-detail" dir="auto">{step.detail}</p>}
      {step.error && <p className="step-log-error" dir="auto"><Icon name="alert"/>{step.error}</p>}
      {step.nextAttemptAt && step.status==='running' && <p className="step-log-detail">Next attempt {clock(step.nextAttemptAt)}</p>}
      {step.steps?.length > 0 && <ol className="step-log" aria-label={step.label+' steps'}>
        {step.steps.map(child=><Step key={child.key} step={child} now={now} nested/>)}
      </ol>}
    </div>
  </li>;
}

// HMLAB's steps say where provisioning is or where it broke; the Store's job only polls them.
const hmlabFirst = sections => [...sections.filter(section => section.source==='hmlab'), ...sections.filter(section => section.source!=='hmlab')];
function firstFailure(sections) {
  for (const section of hmlabFirst(sections)) for (const step of section.steps) {
    const child = step.steps?.find(item => item.status==='failed');
    if (child) return {section,step,child};
    if (step.status==='failed') return {section,step};
  }
  return null;
}
function current(sections) {
  for (const section of hmlabFirst(sections)) for (const step of section.steps) {
    if (step.status!=='running') continue;
    return step.steps?.find(item => item.status==='running') || step;
  }
  return null;
}

function Recovery({data,onRetry,busy}) {
  const {retry,retries=[],actions={}}=data;
  const history = retries.length > 0 && <p className="step-log-detail">Retried {retries.length===1?'once':retries.length+' times'}:{' '}
    {retries.map(item=>clock(item.at)+' '+(item.automatic?'automatically':'by an administrator')+(item.mode==='release'?' with the current Kit release':'')).join(' · ')}</p>;
  if (retry?.nextAt) return <div className="notice" data-tone="warn" role="status">
    <strong>Retrying automatically at {clock(retry.nextAt)}</strong> (retry {retry.retries+1} of {retry.max}). This looks like an infrastructure problem; the customer still sees that their instance is being prepared.
    {history}
  </div>;
  if (!actions.retry) return history || null;
  return <div className="step-log-recovery">
    <p>{retry?.kind==='needs-admin'
      ? 'This failure needs an administrator. If it came from the Kit’s code, approve a fixed Kit release and retry with it; otherwise fix the cause and retry.'
      : retry ? 'Automatic retries are used up. Check the failed step, then retry.' : 'HMLAB never accepted this order. Retry it once HMLAB is reachable.'}
      {' '}The customer is emailed when Odoo is ready.</p>
    {history}
    <div className="actions">
      <button type="button" className="button primary" disabled={busy} onClick={()=>onRetry('same')}><Icon name="refresh"/>{busy==='same'?'Retrying…':'Retry provisioning'}</button>
      {actions.release && <button type="button" className="button" disabled={busy} onClick={()=>onRetry('release')}><Icon name="layers"/>{busy==='release'?'Retrying…':'Retry with the current Kit release'}</button>}
    </div>
  </div>;
}

export function ProvisioningLog({request, initial=null, onChanged}) {
  const {id,status,reviewed_at,ready_at,provisioning_finished_at}=request;
  const [state,setState]=useState({data:initial,error:'',busy:false});
  const [now,setNow]=useState(Date.now);
  const [version,setVersion]=useState(0);
  const live = status==='provisioning' || Boolean(state.data?.running);
  const [retrying,setRetrying]=useState({busy:'',error:''});
  async function retry(mode) {
    setRetrying({busy:mode,error:''});
    try {
      await api('/admin/subscriptions/'+id+'/retry',{method:'POST',body:JSON.stringify({mode})});
      setRetrying({busy:'',error:''});
      onChanged?.();
      setVersion(value=>value+1);
    } catch (error) { setRetrying({busy:'',error:error.message}); }
  }
  useEffect(() => {
    if (initial) return;
    let active = true;
    const load = async () => {
      setState(previous=>({...previous,busy:true}));
      try { const data=await api('/admin/subscriptions/'+id+'/steps'); if (active) setState({data,error:'',busy:false}); }
      catch (error) { if (active) setState(previous=>({...previous,error:error.message,busy:false})); }
    };
    void load();
    const timer = live ? setInterval(() => { if (!document.hidden) void load(); },5000) : null;
    return () => { active=false; clearInterval(timer); };
  },[id,live,version,initial]);
  useEffect(() => {
    if (!live) return;
    const timer=setInterval(()=>setNow(Date.now()),1000);
    return ()=>clearInterval(timer);
  },[live]);
  if (!reviewed_at || status==='declined') return null;
  const sections = state.data?.sections || [];
  const finishedAt = ready_at || provisioning_finished_at;
  const total = duration((finishedAt?Date.parse(finishedAt):now)-Date.parse(reviewed_at));
  const failure = firstFailure(sections);
  const running = current(sections);
  return <section className="provisioning-activity" aria-label="Provisioning activity">
    <div className="step-log-head">
      <div>
        <h3>Provisioning activity</h3>
        <p><strong>{total}</strong> {status==='provisioning'?'elapsed':'total'}
          {state.data?.checkedAt && <span className="step-log-checked"> · Updated {clock(state.data.checkedAt)}{live && ' · refreshes every 5s'}</span>}</p>
      </div>
      <button type="button" className="button" disabled={state.busy} onClick={()=>setVersion(value=>value+1)}>
        <Icon name="refresh"/>{state.busy?'Refreshing…':'Refresh'}</button>
    </div>
    {failure && !state.data?.retry?.nextAt && <p className="notice" data-tone="bad" role="status">
      <strong>Failed at {failure.step.label}{failure.child && ' › '+failure.child.label}.</strong>{' '}
      {(failure.child || failure.step).error || 'This step did not complete.'}</p>}
    {!failure && running && <p className="note" role="status">Running: <strong>{running.label}</strong>
      {running.startedAt && <> for {duration(now-Date.parse(running.startedAt))}</>}</p>}
    {state.data && <Recovery data={state.data} onRetry={retry} busy={retrying.busy}/>}
    {retrying.error && <p className="notice" data-tone="bad" role="alert">{retrying.error}</p>}
    {state.error && <p className="notice" data-tone="warn">{state.error}</p>}
    {state.data?.hmlabError && <p className="notice" data-tone="warn">{state.data.hmlabError}</p>}
    {!state.data && !state.error && <p className="note">Loading the step log…</p>}
    <div className="step-log-sections">
      {sections.map(section=><div key={section.key} className="step-log-section">
        <h4>{section.label}<span>{section.source==='hmlab'?'HMLAB':'Store'}</span></h4>
        <ol className="step-log">{section.steps.map(step=><Step key={step.key} step={step} now={now}/>)}</ol>
      </div>)}
    </div>
  </section>;
}
