import {useEffect,useRef,useState,type MouseEvent} from 'react';
import type {Project} from './projects';
import {buildStatus,connectHref,previewHref,type Build} from './branch-history';
import {buildElapsed,buildEnvironment,filterBuilds,freshDataWarning,rebuildable,rebuildBuild,retryChecks,RetryUncertain,type BuildEnvironment} from './project-builds';
import {useRemote} from './useRemote';
import {parseRollback,rollbackCandidate,rollbackProduction} from './project-rollback';

type RetryState={phase:'pending'|'queued'|'error'|'uncertain';message:string};
export function Builds({project,builds,loading,error,demo,administrator,onLogs,onRefresh,navigate}:{project:Project;builds:Build[]|undefined;loading:boolean;error:string;demo:boolean;administrator:boolean;onLogs:(build:Build,diagnosticsOnly:boolean)=>void;onRefresh:()=>void;navigate:(project:string,branch:string)=>void}){
 const [environment,setEnvironment]=useState<'all'|BuildEnvironment>('all'),[search,setSearch]=useState(''),[retryState,setRetryState]=useState<Record<string,RetryState>>({}),[confirmFresh,setConfirmFresh]=useState<Build|null>(null),[rollingBack,setRollingBack]=useState(false);const pending=useRef(new Set<string>());
 const rollback=administrator&&builds?rollbackCandidate(builds,project.branch):undefined;
 async function retry(build:Build,rebuild=false){
  if(pending.current.has(build.id))return;pending.current.add(build.id);setRetryState(old=>({...old,[build.id]:{phase:'pending',message:''}}));
  try{
   if(import.meta.env.DEV&&demo)throw Error('This sample preview does not queue builds.');
   if(rebuild)await rebuildBuild(build);else await retryChecks(build);
   setRetryState(old=>({...old,[build.id]:{phase:'queued',message:rebuild?(buildEnvironment(build,project.name)==='staging'?'Rebuild queued with a fresh copy of Production data':'Rebuild queued'):'Retry queued'}}));onRefresh();
  }catch(e){const uncertain=e instanceof RetryUncertain;setRetryState(old=>({...old,[build.id]:{phase:uncertain?'uncertain':'error',message:e instanceof Error?e.message:'Could not queue the build.'}}));if(!uncertain)pending.current.delete(build.id);}
 }
 const filtered=filterBuilds(builds||[],project.name,environment,search);
 function openBranch(event:MouseEvent<HTMLAnchorElement>,branch:string){if(event.button===0&&!event.metaKey&&!event.ctrlKey&&!event.shiftKey&&!event.altKey){event.preventDefault();navigate(project.name,branch);}}
 return <section className="project-builds" aria-label="Project builds"><div className="builds-toolbar"><h2>Project builds</h2><select aria-label="Filter build environment" value={environment} onChange={e=>setEnvironment(e.target.value as typeof environment)}><option value="all">All environments</option>{project.role!=='developer'&&<option value="production">Production</option>}<option value="staging">Staging</option>{project.role!=='developer'&&<option value="development">Development</option>}</select><input className="build-search" type="search" aria-label="Filter builds" placeholder="Filter branch, commit or message…" value={search} onChange={e=>setSearch(e.target.value)}/></div>
 <p className="history-context">{project.role==='developer'?'Staging builds for this project.':'All project branches · Development runs isolated checks. Production and configured staging branches deploy automatically after checks pass.'}</p>
 {error&&<p className="status error" role="alert">{error} <button className="link" onClick={onRefresh}>Retry loading builds</button></p>}
 {!builds&&loading&&<div className="history-loading" role="status" aria-busy="true"><span className="history-loading-spinner" aria-hidden="true"/><span>Loading builds…</span></div>}
 {builds&&(['production','staging','development'] as const).filter(type=>(project.role!=='developer'||type==='staging')&&(environment==='all'||type===environment)).map(type=><section className="build-environment" key={type} aria-label={type+' builds'}><h3>{type==='production'?'Production':type==='staging'?'Staging':'Development'}</h3>{!filtered.some(b=>buildEnvironment(b,project.name)===type)&&<p className="build-empty">No matching builds yet.</p>}{filtered.filter(b=>buildEnvironment(b,project.name)===type).map(build=>{
  const outcome=buildStatus(build),instance=type==='production'?project:project.staging.find(s=>s.name===build.environment&&s.branch===build.branch),connection=instance&&instance.revision===build.sha?connectHref(project,instance,type==='production'?'Production':'Staging'):null,retryStatus=retryState[build.id];
  return <article className={'project-build-row build-'+outcome.tone} key={build.id||build.branch+build.sha}><div className="build-branch"><a className="build-branch-name" href={previewHref(project.name,build.branch,1,demo)} onClick={event=>openBranch(event,build.branch)}>{build.branch}</a><a href={project.repository+'/tree/'+encodeURIComponent(build.branch)} target="_blank" rel="noopener noreferrer">GitHub ↗</a></div><div className="build-card"><div className="build-card-head"><strong>{(build.commitMessage||build.message||'GitHub push').split('\n')[0]}</strong><div className="build-timing"><time dateTime={build.createdAt}>{Number.isFinite(Date.parse(build.createdAt))?new Date(build.createdAt).toLocaleString():'Time unavailable'}</time><span>Elapsed: {buildElapsed(build)}</span></div></div><p className="commit-meta">{build.author&&build.author+' · '}{build.version||project.odooVersion}</p><a className="build-revision" href={project.repository+'/commit/'+encodeURIComponent(build.sha)} target="_blank" rel="noopener noreferrer">{build.sha.slice(0,12)}</a>{build.message&&<p className="build-summary">{build.message.split('\n').find(Boolean)?.slice(0,250)}</p>}{build.warnings?.map((warning,index)=><p className="build-warning-line" key={index}><strong>Warning</strong> {warning.slice(0,300)}</p>)}<div className="build-card-footer"><span className="build-badge">build</span><span className="build-badge">{build.version||project.odooVersion}</span><button className="build-badge build-phase" disabled={!build.id} onClick={()=>onLogs(build,outcome.failed)} title="Open build logs">{build.phase.replaceAll('_',' ')}</button>{type==='development'&&<span className="build-badge">Checks only</span>}<div className="build-actions"><button type="button" disabled={!build.id} onClick={()=>onLogs(build,true)}>Errors / warnings</button><button type="button" disabled={!build.id} onClick={()=>onLogs(build,false)}>Build logs</button>{administrator&&(build.phase==='failed'||build.development&&build.phase==='skipped')&&<button type="button" disabled={!build.id||Boolean(retryStatus&&retryStatus.phase!=='error')} onClick={()=>void retry(build)}>{retryStatus?.phase==='pending'?'Queuing retry…':retryStatus?.phase==='queued'?'Retry queued':retryStatus?.phase==='uncertain'?'Check retry status':build.phase==='skipped'?'Run checks':'Retry checks'}</button>}{administrator&&!(build.phase==='failed'||build.development&&build.phase==='skipped')&&rebuildable(build,builds||[],project.name)&&<button type="button" disabled={Boolean(retryStatus&&retryStatus.phase!=='error')} title={type==='staging'?'Run this commit again on a fresh, neutralized copy of Production. Current Staging data is replaced; its rollback snapshot is kept.':'Run this commit\'s checks again on a new database.'} onClick={()=>type==='staging'?setConfirmFresh(build):void retry(build,true)}>{retryStatus?.phase==='pending'?'Queuing rebuild…':retryStatus?.phase==='queued'?'Rebuild queued':retryStatus?.phase==='uncertain'?'Check rebuild status':type==='staging'?'Rebuild with fresh data':'Rebuild'}</button>}{rollback?.id===build.id&&build.id&&<button type="button" title="Return Production to the revision that served before this update. Data is kept." onClick={()=>setRollingBack(true)}>Roll back…</button>}{connection&&type!=='development'&&<div className="build-connection"><a className="connect" href={connection} target="_blank" rel="noopener noreferrer">Connect ↗</a><span className="deployment-ready">Deployment ready</span></div>}</div></div>{retryStatus?.message&&<p className={'build-retry-message '+(['error','uncertain'].includes(retryStatus.phase)?'error':'')} role="status">{retryStatus.message}</p>}</div></article>;
 })}</section>)}
 {rollingBack&&rollback&&<RollbackDialog project={project.name} demo={demo} onClose={()=>setRollingBack(false)} onDone={onRefresh}/>}
 {confirmFresh&&<FreshDataDialog staging={confirmFresh.branch} production={project.branch} onCancel={()=>setConfirmFresh(null)} onConfirm={()=>{const build=confirmFresh;setConfirmFresh(null);void retry(build,true);}}/>}
 </section>;
}

// Confirmation before Rebuild with fresh data replaces a Staging database.
function FreshDataDialog({staging,production,onCancel,onConfirm}:{staging:string;production:string;onCancel:()=>void;onConfirm:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),text=freshDataWarning(staging,production);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="backup-dialog" aria-labelledby="fresh-data-title" onCancel={e=>{e.preventDefault();onCancel();}}>
  <h2 id="fresh-data-title">{text.title}</h2><p className="import-warning">{text.body}</p>
  <div className="backup-dialog-actions"><button type="button" autoFocus onClick={onCancel}>Cancel</button><button type="button" className="danger" onClick={onConfirm}>{text.confirm}</button></div>
 </dialog>;
}

// Production "Roll back this update" (code only). The preview comes from the server, which also says why a
// rollback is not possible (for example, the update upgraded modules).
function RollbackDialog({project,demo,onClose,onDone}:{project:string;demo:boolean;onClose:()=>void;onDone:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),[busy,setBusy]=useState(false),[done,setDone]=useState(false),[blocked,setBlocked]=useState(false),[message,setMessage]=useState('');
 const preview=useRemote('/api/project-rollback?'+new URLSearchParams({project}),parseRollback,0,demo,'',true,30000),p=preview.data;
 useEffect(()=>{dialog.current?.showModal();},[]);
 const when=p&&Number.isFinite(Date.parse(p.deployedAt))?new Date(p.deployedAt).toLocaleString():'';
 async function submit(){
  if(lock.current||!p||done||blocked)return;
  if(import.meta.env.DEV&&demo){setMessage('Sample preview only. Nothing was changed.');return;}
  lock.current=true;setBusy(true);setMessage('Creating the rollback commit…');
  try{const result=await rollbackProduction(p);setDone(true);onDone();
   setMessage('Rollback commit '+result.sha.slice(0,7)+' added to '+p.branch+'. '+(result.queued?'Production checks are queued; it rolls out like any update.':'Check Builds for the webhook before trying again.'));}
  catch(e){setMessage(e instanceof Error?e.message:'The rollback failed.');setBlocked(true);}
  finally{lock.current=false;setBusy(false);}
 }
 return <dialog ref={dialog} className="backup-dialog rollback-dialog" aria-labelledby="rollback-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
  <h2 id="rollback-title">Roll back Production</h2>
  {preview.loading&&!p&&!preview.error&&<p role="status">Checking whether this update can be rolled back…</p>}
  {preview.error&&<p className="import-warning" role="alert">{preview.error}</p>}
  {p&&<>
   <div className="merge-flow merge-flow--production" role="img" aria-label={'Production returns from '+p.from.slice(0,7)+' to '+p.to.slice(0,7)}><span className="merge-node merge-node--source"><small>Now running</small><strong>{p.from.slice(0,7)}</strong></span><span className="merge-path" aria-hidden="true"><i/><i/><i/></span><span className="merge-node merge-node--target"><small>Returns to</small><strong>{p.to.slice(0,7)}</strong></span></div>
   <p>Undoes <strong>{p.fromMessage||p.from.slice(0,7)}</strong>{when&&<> (deployed {when})</>} and returns {p.branch} to <strong>{p.toMessage||p.to.slice(0,7)}</strong>.</p>
   <p className="import-info">This adds a new commit on {p.branch} with the files of {p.to.slice(0,7)}. It then runs like any update: checks, a pre-update backup and a rollout without downtime. <strong>Data is kept</strong>: records created or changed since the update stay. If the update damaged data, restore its <em>Before update</em> backup instead: <strong>Backups</strong>, tick <strong>Show system backups</strong>, <strong>Restore…</strong>.</p>
   <details><summary>{p.files.length} file{p.files.length===1?'':'s'} will return to {p.to.slice(0,7)}</summary><ul>{p.files.map(f=><li key={f.name}>{f.name} · {f.status}</li>)}</ul>{p.filesMayBeTruncated&&<p>GitHub limits this list. Review the comparison on GitHub.</p>}</details>
  </>}
  <p role="status">{message}</p>
  <div className="backup-dialog-actions"><button type="button" disabled={busy} autoFocus onClick={onClose}>{done?'Done':'Cancel'}</button>{!done&&p&&<button type="button" className="danger" disabled={busy||blocked} onClick={()=>void submit()}>{busy?'Working…':'Roll back Production'}</button>}</div>
 </dialog>;
}
