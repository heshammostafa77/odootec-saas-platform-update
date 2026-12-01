import {useState} from 'react';
import type {Project} from './projects';
import {createUpgradeRehearsal} from './branch-actions';
import {useRemote} from './useRemote';
import {parseUpgrade,upgradeCommand} from './upgrade-data';

// Upgrade tab (Production Branch Settings): what is ready before Production moves to a newer Odoo version with Odoo's own
// upgrade service. Read-only: the portal does not send data to Odoo and changes nothing here.
function Rehearsal({project,branch,version,demo,onChanged}:{project:Project;branch:string;version:string;demo:boolean;onChanged:()=>void}){
 const [name,setName]=useState('upgrade-'+version.replace('.','-')),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const existing=project.staging.find(s=>s.odooVersion===version&&s.branch===name);
 if(existing)return <p className="settings-hint">Rehearsal Staging <code>{existing.branch}</code> runs Odoo {version}. Load Odoo's upgraded dump into it with Import Database.</p>;
 return <form onSubmit={e=>{e.preventDefault();if(busy)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only.');return;}setBusy(true);setMessage('Creating…');void createUpgradeRehearsal(project.name,branch,name.trim()).then(()=>{setMessage('Rehearsal Staging '+name.trim()+' is being created on an empty Odoo '+version+' database. When it is ready, load Odoo\'s upgraded dump with Import Database.');onChanged();},e=>setMessage(e instanceof Error?e.message:'Could not create the rehearsal.')).finally(()=>setBusy(false));}}>
  <label>Rehearsal Staging name<input maxLength={48} value={name} disabled={busy} onChange={e=>setName(e.target.value)}/></label> <button disabled={busy||!name.trim()}>Create rehearsal Staging</button>
  <p className="settings-hint">An empty Staging on Odoo {version} built from <code>{branch}</code>. No Production data is copied; you load the upgraded database from Odoo into it.</p>{message&&<p role="status">{message}</p>}
 </form>;
}
export function UpgradePanel({project,demo,onChanged=()=>{}}:{project:Project;demo:boolean;onChanged?:()=>void}){
 const remote=useRemote('/api/project-upgrade?'+new URLSearchParams({project:project.name}),parseUpgrade,60000,demo),data=remote.data;
 if(!data)return <p role="status">{remote.error||'Checking upgrade readiness…'}</p>;
 if(!data.eligible)return <p>{data.reason}</p>;
 const date=(iso:string)=>new Date(iso).toLocaleString();
 return <div className="upgrade-panel">
  <p>Production runs Odoo <strong>{data.current.version} {data.current.edition}</strong>. Moving it to a newer version uses Odoo's own upgrade service (upgrade.odoo.com). Production's database is not changed by this page.</p>
  {data.communityNote&&<p className="settings-hint">Odoo's documentation describes the upgrade service for Enterprise databases and does not mention Community. Check that your Odoo account can upgrade this database before relying on it.</p>}
  <p className="settings-hint">The database dump goes to Odoo's platform under their privacy policy. Only the person who submits the request can download the result, and a production upgrade cannot be reverted by Odoo.</p>
  {data.targets.map(t=><section key={t.id} aria-label={'Upgrade to Odoo '+t.version}>
   <h4>To Odoo {t.version}</h4>
   <ol className="upgrade-steps">
    <li>{t.branches.length?<>Code ready on a Development branch set to Odoo {t.version}: {t.branches.map(b=><span key={b.branch}><code>{b.branch}</code> {b.checksPassed?'checks passed on its latest commit':'checks have not passed on its latest commit'}; </span>)}{t.branches.filter(b=>b.checksPassed).slice(0,1).map(b=><Rehearsal key={b.branch} project={project} branch={b.branch} version={t.version} demo={demo} onChanged={onChanged}/>)}</>:<>No Development branch uses Odoo {t.version} yet. Set one in its Branch Settings (Odoo version), update your modules for {t.version} and let its checks pass; the Create rehearsal Staging form then appears here. Odoo cannot upgrade a database whose custom modules do not exist for the target version.</>}</li>
    <li>{data.backup?<>Latest completed Production backup: {date(data.backup.createdAt)} ({data.backup.ageHours} hours ago, type: {data.backup.type||'backup'}). Create a fresh one in Backups just before you send the database.</>:<>No completed Production backup yet. Create one in Backups.</>}</li>
    <li>Test upgrade: submit a dump of that backup to Odoo with your own Odoo account (<code>{upgradeCommand('test',t.version)}</code>, or the form at upgrade.odoo.com). Odoo emails the link to the upgraded database. Test it on the rehearsal Staging first.</li>
    <li>Production upgrade: Odoo expects it within 3 days of a successful test, and Production is unavailable while it runs. The cutover inside this portal is not built yet; ask the platform administrator.</li>
   </ol>
  </section>)}
 </div>;
}
