import {useEffect,useRef,useState} from 'react';
import type {Project} from './projects';
import {useRemote} from './useRemote';
import {useSlow,waitingMessage} from './waiting';
import {BranchUncertain,changeProductionBranch,parseProductionChangePreview} from './branch-actions';

// Change Production branch (docs/PRODUCTION-BRANCH-CHANGE.md): a Development branch becomes the Production branch.
// Production keeps its database, attachments, sessions and address; the old branch becomes a Development branch.
export function ProductionBranchDialog({project,branch,demo,waitingFor='',onClose,onChanged,onUncertain}:{project:Project;branch:string;demo:boolean;waitingFor?:string;onClose:()=>void;onChanged:()=>void;onUncertain:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null),lock=useRef(false),alive=useRef(true),[confirmation,setConfirmation]=useState(''),[busy,setBusy]=useState(false),[finished,setFinished]=useState(false),[blocked,setBlocked]=useState(false),[message,setMessage]=useState('');
 useEffect(()=>{alive.current=true;dialog.current?.showModal();return()=>{alive.current=false;};},[]);
 const slow=useSlow(busy);
 const preview=useRemote('/api/project-production-branch?'+new URLSearchParams({project:project.name,branch}),parseProductionChangePreview,0,demo,'',true,15000);
 const p=preview.data&&preview.data.project===project.name&&preview.data.target===branch?preview.data:null;
 const eligible=Boolean(p?.checksPassed&&confirmation===project.name);
 async function submit(){if(lock.current||blocked||finished||!eligible||!p)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only. Nothing was changed.');return;}lock.current=true;setBusy(true);setMessage('Submitting once…');try{await changeProductionBranch(project.name,branch,p,confirmation);if(alive.current){setFinished(true);onChanged();setMessage('Change started. Production keeps serving while '+branch+' is checked against a copy of its data. Follow it in Builds.');}}catch(e){if(alive.current){setMessage(e instanceof Error?e.message:'Action failed.');setBlocked(true);if(e instanceof BranchUncertain)onUncertain();}}finally{lock.current=false;if(alive.current)setBusy(false);}}
 return <dialog ref={dialog} className="backup-dialog branch-action-dialog production-branch-dialog" aria-labelledby="production-branch-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}><form onSubmit={e=>{e.preventDefault();void submit();}}>
  <h2 id="production-branch-title">Make {branch} the Production branch</h2>
  <div className="merge-flow merge-flow--production" role="img" aria-label={branch+' replaces '+project.branch+' as the Production branch'}><span className="merge-node merge-node--source"><small>Development</small><strong>{branch}</strong></span><span className="merge-path" aria-hidden="true"><i/><i/><i/></span><span className="merge-node merge-node--target"><small>Production</small><strong>{project.branch} → {branch}</strong></span></div>
  <ul className="production-branch-steps">
   <li><strong>Data is kept.</strong> Production keeps its database, attachments and sessions. {branch}’s code is checked against a copy of it, then upgraded onto it. Nothing is merged in Git.</li>
   <li><strong>Backup first.</strong> A Before Production branch change backup is taken off-site while Odoo is stopped. It is kept {p?.backupDays||90} days and can be restored from Backups.</li>
   <li><strong>Same address.</strong> {p?.host||project.host} does not change. The maintenance page shows for a few minutes during the upgrade.</li>
   <li><strong>{project.branch} becomes a Development branch.</strong> Its Development checks run afterwards, so you can make it Production again later.</li>
   <li><strong>Automatic undo.</strong> If the checks, backup, upgrade or readiness fail, Production returns to {project.branch} with its data as it was.</li>
  </ul>
  {preview.loading&&!preview.data&&<p role="status">Checking both branches…</p>}
  {preview.error&&<p className="import-warning" role="alert">{preview.error}</p>}
  {p&&<p className="import-info">{p.ahead} commit{p.ahead===1?'':'s'} on {branch} that {project.branch} does not have, {p.behind} on {project.branch} that {branch} does not have, {p.files}{p.filesMayBeTruncated?'+':''} changed file{p.files===1?'':'s'}. Modules that {branch} has in an older version than the Production database, or installed modules missing from {branch}, stop the change at the check. Then merge {project.branch} into {branch} first.</p>}
  {p&&!p.checksPassed&&<p className="import-warning" role="alert">Development checks must pass for the latest commit of {branch} ({p.targetSha.slice(0,7)}) first. Push to it and wait for its build.</p>}
  {p?.checksPassed&&<label>Type the project name <strong>{project.name}</strong> to confirm<input autoFocus autoComplete="off" value={confirmation} disabled={busy||finished||blocked} onChange={e=>setConfirmation(e.target.value)}/></label>}
  <p role="status">{waitingMessage(busy&&slow,waitingFor,message)}</p>
  <div className="backup-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>{finished?'Done':'Cancel'}</button>{!finished&&<button type="submit" disabled={busy||blocked||!eligible}>{busy?'Working…':'Make '+branch+' Production'}</button>}</div>
 </form></dialog>;
}

// Dropping a branch on Production: merge its code (as before) or make it the Production branch.
export function ProductionDropChoice({project,branch,canChange,onMerge,onChange,onClose}:{project:Project;branch:string;canChange:boolean;onMerge:()=>void;onChange:()=>void;onClose:()=>void}){
 const dialog=useRef<HTMLDialogElement>(null);
 useEffect(()=>{dialog.current?.showModal();},[]);
 return <dialog ref={dialog} className="backup-dialog branch-action-dialog production-drop-choice" aria-labelledby="production-drop-title" onCancel={e=>{e.preventDefault();onClose();}}>
  <h2 id="production-drop-title">{branch} onto Production</h2>
  <div className="production-drop-options">
   <button type="button" autoFocus onClick={onMerge}><strong>Merge into {project.branch}</strong><span>Only code is merged. {project.branch} stays the Production branch.</span></button>
   <button type="button" disabled={!canChange} title={canChange?undefined:'Unavailable for this project'} onClick={onChange}><strong>Make {branch} the Production branch</strong><span>{project.branch} becomes a Development branch. Production keeps its data and address.</span></button>
  </div>
  <div className="backup-dialog-actions"><button type="button" onClick={onClose}>Cancel</button></div>
 </dialog>;
}
