import {useState} from 'react';
import type {Project} from './projects';
import {createUpgradeRehearsal,loadUpgradedDatabase,reviewProductionUpgrade,saveUpgradeCode,sendTestUpgrade,upgradeProduction} from './branch-actions';
import {useRemote} from './useRemote';
import {parseUpgrade,upgradeCommand} from './upgrade-data';
import type {ProductionUpgradePreview,UpgradeContract,UpgradeTransfer,UpgradeTransfers} from './upgrade-data';

// Upgrade tab (Production Branch Settings): what is ready before Production moves to a newer Odoo version with Odoo's own
// upgrade service. Where the administrator enabled it, the platform can send a Production backup to Odoo as a TEST request.
function Rehearsal({project,branch,version,demo,onChanged}:{project:Project;branch:string;version:string;demo:boolean;onChanged:()=>void}){
 const [name,setName]=useState('upgrade-'+version.replace('.','-')),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const existing=project.staging.find(s=>s.odooVersion===version&&s.branch===name);
 if(existing)return <p className="settings-hint">Rehearsal Staging <code>{existing.branch}</code> runs Odoo {version}. Load a test upgrade's result into it from the list below, or Odoo's upgraded dump with Import Database.</p>;
 return <form onSubmit={e=>{e.preventDefault();if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}setBusy(true);setMessage('Creating…');void createUpgradeRehearsal(project.name,branch,name.trim()).then(()=>{setMessage('Rehearsal Staging '+name.trim()+' is being created on an empty Odoo '+version+' database. When it is ready, load Odoo\'s upgraded dump with Import Database.');onChanged();},e=>setMessage(e instanceof Error?e.message:'Could not create the rehearsal.')).finally(()=>setBusy(false));}}>
  <label>Rehearsal Staging name<input maxLength={48} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label> <button disabled={busy||!name.trim()}>Create rehearsal Staging</button>
  <p className="settings-hint">An empty Staging on Odoo {version} built from <code>{branch}</code>. No Production data is copied; you load the upgraded database from Odoo into it.</p>{message&&<p role="status">{message}</p>}
 </form>;
}
// This project's own Odoo subscription code (portal upgrade-transfer.mjs). Write-only: once saved it is never shown
// again, only who set it and when. Every request this project sends to Odoo uses it; without one nothing is sent.
function UpgradeCode({project,contract,demo,onChanged}:{project:Project;contract:UpgradeContract;demo:boolean;onChanged:()=>void}){
 const [code,setCode]=useState(''),[editing,setEditing]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const run=(value:string|null)=>{if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}
  try{setBusy(true);setMessage(value===null?'Removing…':'Saving…');void saveUpgradeCode(project.name,value).then(()=>{setMessage(value===null?'Removed. This project cannot send data to Odoo until a code is entered again.':'Saved. The code is stored for this project only and is not shown again.');setCode('');setEditing(false);onChanged();},e=>setMessage(e instanceof Error?e.message:'Could not change the code.')).finally(()=>setBusy(false));}
  catch(e){setBusy(false);setMessage(e instanceof Error?e.message:'Could not change the code.');}};
 return <section className="upgrade-code" aria-label="Odoo subscription code">
  <h4>Odoo subscription code</h4>
  <p className="settings-hint">Upgrades through Odoo use this project's own Odoo Enterprise subscription code (the one on its Odoo contract), never another project's. It is stored for this project only and cannot be read back.</p>
  {contract.set&&!editing?<p>Set{contract.setBy&&<> by {contract.setBy}</>}{contract.setAt&&<> on {new Date(contract.setAt).toLocaleString()}</>}. <button type="button" className="link" disabled={busy} onClick={()=>{setEditing(true);setMessage('');}}>Replace</button> <button type="button" className="link" disabled={busy} onClick={()=>run(null)}>Remove</button></p>
  :<form onSubmit={e=>{e.preventDefault();run(code);}}>
    <label>{contract.set?'New code':'Code'}<input type="password" value={code} disabled={busy} maxLength={128} onChange={e=>setCode(e.target.value)} autoComplete="off" spellCheck={false}/></label> <button disabled={busy||!code.trim()}>Save code</button>{contract.set&&<> <button type="button" className="link" disabled={busy} onClick={()=>{setEditing(false);setCode('');setMessage('');}}>Cancel</button></>}
   </form>}
  {message&&<p role="status">{message}</p>}
 </section>;
}
// Sends the newest completed Production backup to Odoo as a test request (never a production upgrade).
function SendTest({project,version,transfer,demo,onSent}:{project:Project;version:string;transfer:UpgradeTransfers;demo:boolean;onSent:()=>void}){
 const [confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const running=transfer.transfers.some(t=>t.status==='running');
 return <form className="upgrade-send" onSubmit={e=>{e.preventDefault();if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}
   try{setBusy(true);setMessage('Sending…');void sendTestUpgrade(project.name,version,confirm.trim()).then(()=>{setMessage('Sent. Odoo usually takes from minutes to a few hours; the result is listed below.');setConfirm('');onSent();},e=>setMessage(e instanceof Error?e.message:'Could not send the test upgrade.')).finally(()=>setBusy(false));}
   catch(e){setBusy(false);setMessage(e instanceof Error?e.message:'Could not send the test upgrade.');}}}>
  <p className="settings-hint">Or let the platform send it: the newest completed Production backup goes to Odoo as a test request for {version}, with this project's Odoo subscription code. Nothing changes on Production. The upgraded dump is kept 7 days.</p>
  <label>Type <code>{project.name}</code> to send this project's data to Odoo<input value={confirm} disabled={busy||running} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label> <button disabled={busy||running||confirm.trim()!==project.name}>Send test upgrade to Odoo</button>
  {running&&<p className="settings-hint">A test upgrade of this project is already running.</p>}{message&&<p role="status">{message}</p>}
 </form>;
}
// Loads one succeeded result into the rehearsal Staging: isolated validation first, then the typed confirmation in that
// Staging's Backups tab replaces its database. Production is never touched.
function LoadResult({project,t,rehearsal,demo}:{project:Project;t:UpgradeTransfer;rehearsal:UpgradeTransfers['rehearsal'];demo:boolean}){
 const [busy,setBusy]=useState(false),[message,setMessage]=useState('');
 if(!rehearsal||rehearsal.version!==t.target)return <div className="settings-hint">Create the rehearsal Staging for Odoo {t.target||'?'} above to load this upgraded database into it.</div>;
 if(!rehearsal.ready)return <div className="settings-hint">Rehearsal Staging <code>{rehearsal.branch}</code> is still being created. Load this database when it is ready.</div>;
 return <div><button type="button" disabled={busy} onClick={()=>{if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}
   try{setBusy(true);setMessage('Queuing…');void loadUpgradedDatabase(project.name,t.id,rehearsal.branch).then(()=>setMessage('Queued. The upgraded database is checked on '+rehearsal.branch+'\'s code in an isolated database first. When the check passes, open '+rehearsal.branch+' → Backups and confirm the replacement there.'),e=>setMessage(e instanceof Error?e.message:'Could not load the upgraded database.')).finally(()=>setBusy(false));}
   catch(e){setBusy(false);setMessage(e instanceof Error?e.message:'Could not load the upgraded database.');}}}>Load into rehearsal Staging {rehearsal.branch}</button>{message&&<p role="status">{message}</p>}</div>;
}
// Production upgrade (portal production-upgrade.mjs): review first (every gate is checked again on start), then the typed
// project name starts it. Production stays in maintenance until Odoo returns the upgraded database and it is in place.
function ProductionUpgrade({project,version,demo,onStarted}:{project:Project;version:string;demo:boolean;onStarted:()=>void}){
 const [preview,setPreview]=useState<ProductionUpgradePreview|null>(null),[confirm,setConfirm]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const review=()=>{if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}setBusy(true);setMessage('Checking…');setPreview(null);
  void reviewProductionUpgrade(project.name).then(p=>{if(p.target.version!==version)throw Error('The rehearsal runs Odoo '+p.target.version+', not '+version+'.');setPreview(p);setMessage('');})
   .catch(e=>setMessage(e instanceof Error?e.message:'The upgrade could not be reviewed.')).finally(()=>setBusy(false));};
 if(!preview)return <div className="upgrade-send"><button type="button" disabled={busy} onClick={review}>Review Production upgrade to {version}</button>{message&&<p role="status">{message}</p>}</div>;
 return <form className="upgrade-send" onSubmit={e=>{e.preventDefault();if(busy)return;
   try{setBusy(true);setMessage('Starting…');void upgradeProduction(project.name,preview,confirm.trim()).then(()=>{setMessage('Started. Production is in maintenance until the upgrade finishes; follow it in Production → Backups (Import history). Odoo usually takes from minutes to a few hours.');setConfirm('');setPreview(null);onStarted();},e=>setMessage(e instanceof Error?e.message:'Could not start the upgrade.')).finally(()=>setBusy(false));}
   catch(e){setBusy(false);setMessage(e instanceof Error?e.message:'Could not start the upgrade.');}}}>
  <ul className="upgrade-steps">
   <li>Production (<code>{preview.productionBranch}</code> at <code>{preview.productionSha.slice(0,7)}</code>) moves from Odoo {preview.current.version} to <strong>{preview.target.version}</strong> with the code that <code>{preview.rehearsal.branch}</code> runs (<code>{preview.rehearsal.sha.slice(0,7)}</code>){preview.rehearsal.loadedFrom&&<>, tested there with upgraded database {preview.rehearsal.loadedFrom}</>}.</li>
   <li>Production goes into maintenance, then a final backup is taken and kept {preview.backupDays} days.</li>
   <li>{preview.mode==='test'?<>That backup goes to Odoo as a <strong>test</strong> request. Odoo returns a neutralized database: scheduled actions and outgoing mail servers are switched off, as on a Staging copy.</>:<>That backup goes to Odoo as a <strong>production</strong> request.</>}</li>
   <li>The upgraded database is checked on Odoo {preview.target.version} in isolation, then replaces Production's. If anything fails before that, Production restarts unchanged; if it fails after, the final backup is restored with the previous code.</li>
   <li>When Production is Ready, the project moves to Odoo {preview.target.version} and an upgrade commit puts the tested code on <code>{preview.productionBranch}</code>. Rebuild other Staging branches afterwards so they get the upgraded data.</li>
  </ul>
  <label>Type <code>{project.name}</code> to upgrade Production<input value={confirm} disabled={busy} onChange={e=>setConfirm(e.target.value)} autoComplete="off"/></label> <button disabled={busy||confirm.trim()!==project.name}>Upgrade Production to {preview.target.version}</button> <button type="button" className="link" disabled={busy} onClick={()=>{setPreview(null);setConfirm('');setMessage('');}}>Cancel</button>
  {message&&<p role="status">{message}</p>}
 </form>;
}
function Transfers({project,transfer,demo}:{project:Project;transfer:UpgradeTransfers;demo:boolean}){
 if(!transfer.transfers.length&&!transfer.error)return null;
 const label={running:'Running',succeeded:'Upgraded dump ready',failed:'Failed'};
 return <section aria-label="Test upgrades sent to Odoo"><h4>Test upgrades sent to Odoo</h4>{transfer.error&&<p role="alert">{transfer.error}</p>}
  <ul className="upgrade-transfers">{transfer.transfers.map(t=><li key={t.id}><strong>{label[t.status]}</strong> · Odoo {t.target||'?'} · backup <code>{t.backup}</code> · {t.createdAt?new Date(t.createdAt).toLocaleString():''}{t.requestedBy&&<> · by {t.requestedBy}</>}
   {t.status==='succeeded'&&t.size>0&&<> · {(t.size/1048576).toFixed(1)} MiB</>}{t.error&&<div className="settings-hint">{t.error}</div>}
   {t.status==='succeeded'&&/\.zip$/i.test(t.file)&&<LoadResult project={project} t={t} rehearsal={transfer.rehearsal} demo={demo}/>}</li>)}</ul>
 </section>;
}
export function UpgradePanel({project,demo,onChanged=()=>{}}:{project:Project;demo:boolean;onChanged?:()=>void}){
 const remote=useRemote('/api/project-upgrade?'+new URLSearchParams({project:project.name}),parseUpgrade,60000,demo),data=remote.data;
 if(!data)return <p role="status">{remote.error||'Checking upgrade readiness…'}</p>;
 if(!data.eligible)return <p>{data.reason}</p>;
 const date=(iso:string)=>new Date(iso).toLocaleString();
 // The platform may send this project's data to Odoo only with the project's own subscription code.
 const offered=data.transfer.enabled&&data.transfer.allowed,ready=offered&&data.transfer.contract.set,needsCode=offered&&!data.transfer.contract.set;
 return <div className="upgrade-panel">
  <p>Production runs Odoo <strong>{data.current.version} {data.current.edition}</strong>. Moving it to a newer version uses Odoo's own upgrade service (upgrade.odoo.com). Production's database is not changed by this page.</p>
  {data.communityNote&&<p className="settings-hint">Odoo's documentation describes the upgrade service for Enterprise databases and does not mention Community. Check that your Odoo account can upgrade this database before relying on it.</p>}
  <p className="settings-hint">The database dump goes to Odoo's platform under their privacy policy. Only the person who submits the request can download the result, and a production upgrade cannot be reverted by Odoo.</p>
  {offered&&<UpgradeCode project={project} contract={data.transfer.contract} demo={demo} onChanged={()=>void remote.refresh()}/>}
  {data.targets.map(t=><section key={t.id} aria-label={'Upgrade to Odoo '+t.version}>
   <h4>To Odoo {t.version}</h4>
   {data.transfer.unsupported.includes(t.version)&&<p role="note" className="upgrade-unsupported"><strong>Odoo's upgrade service does not support upgrades to Odoo {t.version} yet.</strong> You can prepare your code on a Development branch and create the rehearsal Staging now; sending data to Odoo and the Production upgrade open when Odoo supports {t.version}.</p>}
   <ol className="upgrade-steps">
    <li>{t.branches.length?<>Code ready on a Development branch set to Odoo {t.version}: {t.branches.map(b=><span key={b.branch}><code>{b.branch}</code> {b.checksPassed?'checks passed on Odoo '+t.version+' on its latest commit':'checks have not passed on Odoo '+t.version+' on its latest commit (Rebuild it after changing its version)'}; </span>)}{t.branches.filter(b=>b.checksPassed).slice(0,1).map(b=><Rehearsal key={b.branch} project={project} branch={b.branch} version={t.version} demo={demo} onChanged={onChanged}/>)}</>:<>No Development branch uses Odoo {t.version} yet. Set one in its Branch Settings (Odoo version), update your modules for {t.version} and let its checks pass; the Create rehearsal Staging form then appears here. Odoo cannot upgrade a database whose custom modules do not exist for the target version.</>}</li>
    <li>{data.backup?<>Latest completed Production backup: {date(data.backup.createdAt)} ({data.backup.ageHours} hours ago, type: {data.backup.type||'backup'}). Create a fresh one in Backups just before you send the database.</>:<>No completed Production backup yet. Create one in Backups.</>}</li>
    <li>Test upgrade: submit a dump of that backup to Odoo with your own Odoo account (<code>{upgradeCommand('test',t.version)}</code>, or the form at upgrade.odoo.com). Odoo emails the link to the upgraded database. Test it on the rehearsal Staging first.{ready&&!data.transfer.unsupported.includes(t.version)&&<SendTest project={project} version={t.version} transfer={data.transfer} demo={demo} onSent={()=>void remote.refresh()}/>}{needsCode&&<p className="settings-hint">Enter this project's Odoo subscription code above to let the platform send it.</p>}</li>
    <li>Production upgrade: Odoo expects it within 3 days of a successful test, and Production is unavailable while it runs.{data.transfer.unsupported.includes(t.version)?<> Not available until Odoo supports {t.version}.</>:ready?<ProductionUpgrade project={project} version={t.version} demo={demo} onStarted={()=>void remote.refresh()}/>:needsCode?<> Enter this project's Odoo subscription code above first.</>:<> On this project the platform administrator runs it.</>}</li>
   </ol>
  </section>)}
  <Transfers project={project} transfer={data.transfer} demo={demo}/>
 </div>;
}
