import {Collaborators} from './Collaborators';
import {UpgradePanel} from './UpgradePanel';
import {commandConsole} from './design';
import {WorkerSettings} from './WorkerSettings';
import {ProductionSize} from './ProductionSize';
import {useEffect,useRef,useState,type ReactNode} from 'react';
import type {Project} from './projects';
import {activityText,blockingActivity,idleStoppedLabel,idleStopsLabel} from './projects';
import type {Kind} from './branch-history';
import {useSlow,waitingMessage} from './waiting';
import {useRemote} from './useRemote';
import {metricValue} from './monitor-data';
import {SettingsUncertain,parseStorage,renameProject,removeProject,removeStaging,resumeStaging,setDevelopment,setBranchDevelopment,setBranchRelease,type DevelopmentOptions,parseRuntime,runtimeUrl,applyMail,parseSftpAccess,saveSftpAccess,sftpAccessUrl,applySubscriptionCode,validSubscriptionCode,type SftpAccess} from './settings-data';
import {DevelopmentOptionsFields} from './DevelopmentOptionsForm';
const sectionId=(title:string)=>'settings-'+title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
function Section({title,description,children}:{title:string;description:string;children:ReactNode}){return <section className="settings-section" id={sectionId(title)} aria-labelledby={sectionId(title)+'-title'}><h2 id={sectionId(title)+'-title'} tabIndex={-1}>{title}</h2><p>{description}</p><div className="settings-content">{children}</div></section>;}
// Command Console: a section list beside the Settings cards. It follows the sections that are actually
// rendered (some load later or depend on permissions) and scrolls without changing the URL.
function SettingsNav(){
 const nav=useRef<HTMLElement>(null),[items,setItems]=useState<{id:string;title:string}[]>([]);
 useEffect(()=>{const page=nav.current?.parentElement;if(!page)return;const scan=()=>setItems([...page.querySelectorAll<HTMLElement>(':scope > .settings-section')].map(section=>({id:section.id,title:section.querySelector('h2')?.textContent||''})).filter(item=>item.id&&item.title));scan();const observer=new MutationObserver(scan);observer.observe(page,{childList:true});return()=>observer.disconnect();},[]);
 return <nav className="cc-settings-nav" aria-label="Settings sections" ref={nav}>{items.map(item=><button type="button" key={item.id} onClick={()=>{const target=document.getElementById(item.id);target?.scrollIntoView({behavior:'smooth',block:'start'});target?.querySelector<HTMLElement>('h2')?.focus({preventScroll:true});}}>{item.title}</button>)}</nav>;
}
const date=(value:string)=>Number.isFinite(Date.parse(value))?new Date(value).toLocaleString():'Not available';
function useChange(demo:boolean,onChanged:()=>void,waitingFor=''){const [busy,setBusy]=useState(false),[uncertain,setUncertain]=useState(false),[message,setMessage]=useState(''),lock=useRef(false),alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);async function run(change:()=>Promise<unknown>,success:string,done?:()=>void){if(lock.current||uncertain)return;if(import.meta.env.DEV&&demo){setMessage('Sample preview only. No settings, DNS, workers or data were changed.');return;}lock.current=true;setBusy(true);setMessage('Applying change…');try{const result=await change();if(alive.current){setMessage(success+(result&&typeof result==='object'&&'warning' in result&&typeof result.warning==='string'?' '+result.warning:''));onChanged();done?.();}}catch(error){if(alive.current){setMessage(error instanceof Error?error.message:'Could not apply this change.');if(error instanceof SettingsUncertain)setUncertain(true);}}finally{lock.current=false;if(alive.current)setBusy(false);}}const slow=useSlow(busy);return {busy,uncertain,message:waitingMessage(busy&&slow,waitingFor,message),run,clear:()=>setMessage('')};}
function Storage({project,demo}:{project:Project;demo:boolean}){const data=useRemote('/api/project-storage?'+new URLSearchParams({project:project.name}),parseStorage,60000,demo,'',true,15000);return <Section title="Production Database Size" description="Production PostgreSQL usage and provisioned storage per database instance.">{data.error&&<p role="alert">{data.error} <button className="link" onClick={()=>void data.refresh()}>Retry storage</button></p>}{!data.data&&data.loading&&<p role="status">Loading production storage…</p>}{data.data&&<><p>The Production PostgreSQL database uses <strong>{metricValue(data.data.database?.bytes,'bytes')}</strong>. This includes <strong>{metricValue(data.data.attachments?.bytes,'bytes')}</strong> of attachment payloads stored in PostgreSQL.</p><p className="settings-note">Filestore bytes are included in the database total. Measurements refresh every minute and may lag recent changes. Unknown measurements are shown as —.</p><details><summary>Show details</summary><dl><dt>PostgreSQL database</dt><dd>{metricValue(data.data.database?.bytes,'bytes')}</dd><dt>Filestore in PostgreSQL</dt><dd>{metricValue(data.data.attachments?.bytes,'bytes')}</dd><dt>PostgreSQL instances</dt><dd>{data.data.instances??'Unavailable'}</dd><dt>Database sample time</dt><dd>{data.data.database?date(new Date(data.data.database.sampledAt*1000).toString()):'Unavailable'}</dd></dl></details><div className="storage-allocation"><strong>Provisioned storage per instance</strong><span>{data.data.provisioned}</span></div></>}</Section>;}
function DeleteDialog({expected,projectLabel,staging,busy,locked,message,onClose,onSubmit}:{expected:string;projectLabel:string;staging:boolean;busy:boolean;locked:boolean;message:string;onClose:()=>void;onSubmit:(confirmation:string)=>void}){const ref=useRef<HTMLDialogElement>(null),[confirmation,setConfirmation]=useState('');useEffect(()=>{ref.current?.showModal();},[]);return <dialog className="backup-dialog" ref={ref} aria-labelledby="settings-delete-title" onCancel={e=>{e.preventDefault();if(!busy)onClose();}}><form onSubmit={e=>{e.preventDefault();if(confirmation===expected&&!busy&&!locked)onSubmit(confirmation);}}><h2 id="settings-delete-title">{staging?'Delete Staging environment':'Delete Project'}</h2><p className="import-warning">Permanently delete {projectLabel}{staging?' and its database, services and volumes. Production and the GitHub branch are kept.':' and all its Production and Staging environments, databases, services and volumes. The GitHub repository is kept.'} This action cannot be undone.</p><p>Type <strong>{expected}</strong> to confirm:</p><input aria-label="Deletion confirmation" value={confirmation} disabled={busy||locked} onChange={e=>setConfirmation(e.target.value)}/>{message&&<p role="status">{message}</p>}<div className="backup-dialog-actions"><button type="button" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="danger" disabled={busy||locked||confirmation!==expected}>{busy?'Deleting…':staging?'Delete Staging':'Delete Project'}</button></div></form></dialog>;}
function SftpAccessForm({project,policy,demo,onSaved}:{project:string;policy:SftpAccess;demo:boolean;onSaved:()=>void}) {
  const [ips,setIPs]=useState(policy.clientIPs.join('\n'));
  const [environments,setEnvironments]=useState(policy.environments);
  const change=useChange(demo,()=>{});
  const disabled=change.busy||change.uncertain;
  const hasProduction = policy.branches.some(branch=>branch.production);
  return <form className="sftp-access-form" onSubmit={event=>{
    event.preventDefault();
    void change.run(()=>saveSftpAccess(project,policy.revision,ips,environments),'SSH access saved.',onSaved);
  }}>
    <div className="sftp-access-field">
      <label htmlFor="sftp-source-ips">Allowed source IPv4 addresses</label>
      <textarea id="sftp-source-ips" aria-describedby="sftp-source-help"
        value={ips} onChange={event=>setIPs(event.target.value)} maxLength={300} rows={3}
        spellCheck={false} disabled={disabled}/>
      <p id="sftp-source-help">Enter one IPv4 address per line. Uploaders also need a registered SSH public key.</p>
    </div>
    <fieldset disabled={disabled}>
      <legend>Backup upload access</legend>
      {policy.branches.length===0&&<p>No branches are eligible for SSH backup uploads.</p>}
      {policy.branches.map(branch=><label className="sftp-access-branch" key={branch.id}>
        <input type="checkbox" checked={environments.includes(branch.id)}
          onChange={event=>setEnvironments(current=>event.target.checked
            ? [...current,branch.id] : current.filter(id=>id!==branch.id))}/>
        <span className="sftp-access-branch-name">{branch.branch}</span>
        <span className="sftp-access-branch-kind">{branch.production?'Production':'Staging'}</span>
      </label>)}
      {!hasProduction&&<p>Production is unavailable for SSH backup uploads on this project.</p>}
    </fieldset>
    <div className="sftp-access-actions">
      {change.message&&<p role="status">{change.message}</p>}
      <button type="submit" disabled={disabled}>Save SSH access</button>
    </div>
  </form>;
}
function ProjectSftpAccess({project,demo}:{project:string;demo:boolean}) {
  const access=useRemote(sftpAccessUrl(project),parseSftpAccess,0,demo,'',true,15000);
  return <Section title="SSH Access" description="Choose which branches accept SFTP backup uploads and which source IPs can connect.">
    {access.error&&<p role="alert">{access.error} <button onClick={()=>void access.refresh()}>Reload settings</button></p>}
    {!access.data&&access.loading&&<p role="status">Loading SSH access…</p>}
    {access.data&&<SftpAccessForm key={access.data.revision} project={project} policy={access.data} demo={demo}
      onSaved={()=>void access.refresh()}/>}
  </Section>;
}
function OutgoingMail({project,demo}:{project:string;demo:boolean}){
 const current=useRemote(runtimeUrl(project),parseRuntime,0,demo,'',true,20000);
 const [smtp,setSmtp]=useState<boolean|null>(null),[sendQueued,setSendQueued]=useState(false),change=useChange(demo,()=>{setSmtp(null);void current.refresh();});
 const now=current.data?.current,target=now?smtp??now.smtpEgress:null,changed=Boolean(now&&target!==now.smtpEgress);
 const preview=useRemote(runtimeUrl(project,changed&&target!==null?{smtpEgress:target}:undefined),parseRuntime,0,demo,'',changed,20000);
 const view=changed?preview.data:current.data,disabled=change.busy||change.uncertain;
 const refusals=view?.refusals.filter(r=>!(sendQueued&&/queued outgoing/.test(r)))??[];
 return <Section title="Outgoing Mail" description="Whether Production Odoo can send e-mail. Staging and Development never send mail. Cron workers are set under Odoo Workers.">
  {current.error&&<p role="alert">{current.error} <button className="link" onClick={()=>void current.refresh()}>Retry</button></p>}
  {!current.data&&current.loading&&<p role="status">Reading Production outgoing mail…</p>}
  {now&&target!==null&&<form onSubmit={e=>{e.preventDefault();void change.run(()=>applyMail(project,target,sendQueued),'Outgoing mail setting saved.');}}>
   <p>Now: outgoing mail <strong>{now.smtpEgress?'allowed':'blocked'}</strong> · cron workers <strong>{now.cronThreads||'off'}</strong> · {current.data!.database.mailServers} active outgoing mail server{current.data!.database.mailServers===1?'':'s'} in Odoo · {current.data!.database.queuedMail} queued e-mail{current.data!.database.queuedMail===1?'':'s'}</p>
   <div className="settings-form-controls">
    <select aria-label="Outgoing mail" value={target?'on':'off'} disabled={disabled} onChange={e=>setSmtp(e.target.value==='on')}><option value="off">Outgoing mail blocked</option><option value="on">Outgoing mail allowed</option></select>
    {changed&&view&&view.database.queuedMail>0&&now.cronThreads>0&&target&&<label className="settings-checkbox"><input type="checkbox" checked={sendQueued} disabled={disabled} onChange={e=>setSendQueued(e.target.checked)}/> Send the {view.database.queuedMail} queued e-mails</label>}
    <button disabled={disabled||!changed||!preview.data||refusals.length>0}>Apply</button>
   </div>
   {changed&&preview.error&&<p role="alert">{preview.error}</p>}
   {view?.warnings.map(w=><p key={w} className="build-warning-line"><strong>Warning</strong> {w}</p>)}
   {refusals.map(r=><p key={r} role="alert">{r}</p>)}
   {change.message&&<p role="status" className="settings-feedback">{change.message}</p>}
   <p>Outgoing mail goes only to public SMTP servers (ports 25, 465, 587, 2525). Configure the project's own server in Odoo: Settings → Technical → Outgoing Mail Servers.</p>
  </form>}
 </Section>;
}
function TrialUpgrade({project,disabled,run}:{project:Project;disabled:boolean;run:(change:()=>Promise<unknown>,success:string,done?:()=>void)=>Promise<void>}){
 const [code,setCode]=useState('');
 return <Section title="Subscription" description="This project is a free trial. Enter a subscription code from OdooTec to keep it running with the code's period and limits.">
  <p>{project.expired?'The free trial has ended and the project is paused.'+(project.trialRemovesAt?' It will be removed on '+new Date(project.trialRemovesAt).toLocaleDateString()+' unless you apply a subscription code; your GitHub repository is always kept.':''):'Free trial'+(project.expiresAt?' · ends '+date(project.expiresAt):'')+'. Your code, repository and data are kept.'}</p>
  <form className="project-address-form" onSubmit={e=>{e.preventDefault();if(validSubscriptionCode(code))void run(()=>applySubscriptionCode(project.name,code),'Subscription code applied. The project is no longer a trial.',()=>setCode(''));}}>
   <label>Subscription code<input aria-label="Subscription code" className="project-input" value={code} onChange={e=>setCode(e.target.value)} maxLength={28} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="SUB-…" disabled={disabled}/></label>
   <button type="submit" className="primary" disabled={disabled||!validSubscriptionCode(code)}>Apply code</button>
  </form>
 </Section>;
}
export function ProjectSettings({project,canManage,demo,onChanged,onDeleted}:{project:Project;canManage:boolean;demo:boolean;onChanged:()=>void;onDeleted:()=>void}){
 const [name,setName]=useState(project.displayName),[development,setDevelopmentOptions]=useState<DevelopmentOptions>(projectDevelopment(project)),[demoData,setDemoData]=useState(project.developmentDemoData),[deleting,setDeleting]=useState(false),change=useChange(demo,onChanged,blockingActivity(project,null).map(activityText)[0]);
 const disabled=change.busy||change.uncertain||project.deleting||project.building,editable=canManage&&project.canDelete;
 return <div className="settings-surface"><section className="settings-page" aria-label="Project Settings">{commandConsole&&<SettingsNav/>}<h2>Project Settings</h2><p className="settings-scope">Project-wide configuration for {project.displayName}. Production address and worker changes apply to Production only. Use the branch Settings tab for the selected environment.</p>{change.message&&<p role="status" className="settings-feedback">{change.message}</p>}
 {canManage&&project.trial&&<TrialUpgrade project={project} disabled={change.busy||change.uncertain||project.deleting} run={change.run}/>}
 <Section title="Project Overview" description="Identity and configuration shared by this project."><dl><dt>Project identifier</dt><dd>{project.name}</dd><dt>Repository</dt><dd>{project.repository?<a href={project.repository} target="_blank" rel="noopener noreferrer">{project.repository} ↗</a>:'Unavailable'}</dd><dt>Production branch</dt><dd>{project.branch}</dd><dt>Odoo edition</dt><dd>{project.odooVersion} {project.odooEdition}</dd></dl></Section>
 {editable&&<Section title="Project Name" description="Changes the Production HTTPS address. Odoo restarts to apply the new address; Staging URLs and the GitHub repository stay unchanged."><form className="project-address-form" onSubmit={e=>{e.preventDefault();void change.run(()=>renameProject(project.name,name),'Name saved. Check Status for Production rollout progress.');}}><div className="project-address-control"><span className="project-address-prefix">https://</span><input aria-label="Project name" aria-describedby="project-address-note" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={name} maxLength={30} required disabled={disabled} onChange={e=>setName(e.target.value)}/><span className="project-address-suffix" title={project.host.includes('.')?project.host.slice(project.host.indexOf('.')):''}>{project.host.includes('.')?project.host.slice(project.host.indexOf('.')):''}</span></div><p id="project-address-note" className="project-address-note">This changes the Production HTTPS address. DNS, routing and certificate coverage are checked before saving.</p><div className="project-address-actions"><button disabled={disabled||!project.ready||project.expired||name===project.displayName}>Save name</button></div></form></Section>}
 {editable&&<Collaborators project={project.name} demo={demo}/>}
 {editable&&project.sftpAccessSettings&&<ProjectSftpAccess key={project.name} project={project.name} demo={demo}/>}
 <Section title="GitHub Repository & Webhook" description="Project source and push-triggered builds use the existing GitHub App installation."><p>Repository access is managed on GitHub. Pushes use the existing validation and deployment pipeline. Promotion merges code; Staging data is never copied into Production.</p>{project.repository&&<a href={project.repository} target="_blank" rel="noopener noreferrer">Open repository ↗</a>}</Section>
 {project.canMonitor&&canManage&&<Storage project={project} demo={demo}/>}
 {canManage&&project.canMonitor&&<Section title="Production Size" description="CPU and memory for Production Odoo, and its database and rollback disks. A size change restarts Production Odoo; growing a disk does not."><ProductionSize key={project.name} project={project} demo={demo} disabled={disabled} run={change.run}/></Section>}
 {canManage&&project.httpWorkers!==null&&<Section title="Odoo Workers" description={"HTTP workers serve web requests; cron workers run scheduled actions. Both share the per-worker limits. These are Odoo application workers, not PostgreSQL workers. Applying changes restarts Production Odoo."+(project.saasManaged?" The limits must fit this subscription's plan memory; change the plan size in the Store.":"")}><WorkerSettings key={project.name} project={project} demo={demo} disabled={disabled} run={change.run}/></Section>}{editable&&project.httpWorkers!==null&&<OutgoingMail project={project.name} demo={demo}/>}
 <Section title="Staging Branches" description="Staging environments test code against a copy of Production data."><p>{project.staging.length} configured Staging environment{project.staging.length===1?'':'s'}. Existing platform capacity and branch limits still apply. Create or remove individual environments from the branch workspace.</p></Section>
 {editable&&<Section title="Development Branches" description="Defaults for every Development branch's builds (Odoo.sh style). A branch can keep its own copy in its Settings tab. These never activate new modules in Production or Staging."><form onSubmit={e=>{e.preventDefault();void change.run(()=>setDevelopment(project.name,development,demoData),'Development defaults saved. They apply to the next build of every branch that uses them.');}}><DevelopmentOptionsFields value={development} onChange={setDevelopmentOptions} disabled={disabled}/><label className="settings-checkbox"><input type="checkbox" checked={demoData} disabled={disabled} onChange={e=>setDemoData(e.target.checked)}/> Load demo data</label><div className="settings-form-controls"><button disabled={disabled}>Save Development settings</button></div><p>Production and Staging require manual activation of new modules in Odoo Apps. Installed modules upgrade when their manifest version increases. Dependencies and auto-install modules follow Odoo rules.</p><p>Demo data, as on Odoo.sh, is loaded only into each Development build's new database. It is never added to Production or Staging.</p></form></Section>}
 <Section title="Activation" description="Platform subscription status for this project. Enterprise licensing is separate."><p><strong>{project.expired?'Subscription expired':'Subscription active'}</strong></p><dl><dt>Subscription expires</dt><dd>{date(project.expiresAt)}</dd></dl></Section>
 {editable&&<Section title="Delete Project" description="Permanently removes this project and its Production and Staging data. The GitHub repository is retained."><button className="danger" disabled={change.busy||change.uncertain||project.building} onClick={()=>{change.clear();setDeleting(true);}}>{project.deleting?'Resume deletion':'Delete Project'}</button></Section>}
 {deleting&&<DeleteDialog expected={project.name} projectLabel={project.displayName} staging={false} busy={change.busy} locked={change.uncertain} message={change.message} onClose={()=>setDeleting(false)} onSubmit={confirmation=>void change.run(()=>removeProject(project.name,confirmation),'Deletion started. The project disappears from Projects when it is removed.',onDeleted)}/>}
 </section></div>;
}
export function BranchSettings({project,environment,branch,kind,found,canManage,demo,onChanged,onRemoved}:{project:Project;environment:Project;branch:string;kind:Kind;found:boolean;canManage:boolean;demo:boolean;onChanged:()=>void;onRemoved:()=>void}){const [deleting,setDeleting]=useState(false),change=useChange(demo,onChanged,blockingActivity(project,branch).map(activityText)[0]);if(!found)return <p className="project-data" role="status">This branch is unavailable.</p>;return <div className="settings-surface"><section className="settings-page" aria-label="Branch Settings">{commandConsole&&<SettingsNav/>}<h2>Branch Settings</h2><p className="settings-scope">Selected branch: <strong>{branch}</strong> · {kind}. These details apply to this environment. Project name, Production workers, Development policy and project deletion are in the top-level Project Settings.</p>{change.message&&<p role="status" className="settings-feedback">{change.message}</p>}<Section title="Odoo Version" description="The Odoo release and deployed addon revision for this environment."><dl><dt>Branch</dt><dd>{branch}</dd><dt>Version</dt><dd>{environment.odooVersion||project.odooVersion} {environment.odooEdition||project.odooEdition}</dd><dt>Deployed addon revision</dt><dd><code>{kind==='Development'?(environment.name!==project.name&&environment.revision)||'No running instance':environment.revision||'Not deployed'}</code></dd></dl>{kind==='Development'&&canManage&&<BranchVersion key={branch} project={project} branch={branch} busy={change.busy||change.uncertain} run={change.run}/>}{kind==='Production'&&<p className="settings-hint">Production keeps the Odoo version of its database. Staging copies Production, so it runs the same version. Only Development branches can use another version.</p>}</Section><Section title="Environment Address" description="The HTTPS address associated with this deployed environment.">{kind==='Development'?<p>{environment.name!==project.name&&environment.host?'https://'+environment.host+' (removed 3 days after its last build).':'No Development instance is running. A push or Rebuild starts one on a new database.'}</p>:<><p>{environment.host?'https://'+environment.host:'No address available'}</p><p>{kind==='Production'?'Change the Production platform hostname in Project Settings.':'This Staging address is managed separately from the Production hostname.'}</p></>}</Section>{kind==='Development'&&canManage&&<BranchDevelopmentSettings key={branch} project={project} branch={branch} busy={change.busy||change.uncertain} run={change.run}/>}{kind==='Production'&&project.canChangeProduction&&<Section title="Upgrade Odoo Version" description="Move Production to a newer Odoo version with Odoo's own upgrade service."><UpgradePanel project={project} demo={demo} onChanged={onChanged}/></Section>}{kind==='Production'&&project.canChangeProduction&&<Section title="Production Branch" description="The GitHub branch that feeds Production. Production keeps its database and address when it changes."><p><strong>{branch}</strong> is the Production branch.{project.productionChange?.phase==='building'?' A change to '+project.productionChange.to+' is running.':''}</p><p>To change it, open a Development branch and choose <strong>Make Production</strong>, or drag it onto Production. A Staging branch first needs its Staging environment deleted. After the change, set the new branch as the default branch on GitHub.</p></Section>}{kind==='Staging'&&<Section title="Inactivity Stop" description={'Staging stops automatically after '+environment.idleDays+' days without a new build. Its database and files are kept.'}>{environment.idleStopped?<><p>{idleStoppedLabel(environment)}</p><button disabled={change.busy||change.uncertain} onClick={()=>void change.run(()=>resumeStaging(project.name,branch),'Starting Staging…')}>Resume</button></>:environment.idleResuming&&!environment.ready?<p>Starting Staging…</p>:<p>{idleStopsLabel(environment)||'Running.'} Pushing to the branch restarts the count.</p>}</Section>}{kind==='Staging'&&canManage&&project.canDelete&&project.canMonitor&&<Section title="Disks" description="This Staging environment's database and rollback disks. They grow while Staging keeps running; Staging keeps its fixed CPU and memory."><ProductionSize key={environment.name} project={project} environment={environment.name} demo={demo} disabled={change.busy||change.uncertain||Boolean(environment.building)} run={change.run}/></Section>}{kind==='Staging'&&canManage&&(project.canDelete||Boolean(project.canDeleteBranches))&&<Section title="Delete Staging Environment" description="Deletes only this Staging database, services and volumes. Production data and the GitHub branch are retained."><button className="danger" disabled={change.busy||change.uncertain||environment.building} onClick={()=>{change.clear();setDeleting(true);}}>Delete Staging</button></Section>}{deleting&&<DeleteDialog expected={branch} projectLabel={branch} staging busy={change.busy} locked={change.uncertain} message={change.message} onClose={()=>setDeleting(false)} onSubmit={confirmation=>void change.run(()=>removeStaging(project.name,branch,project.branch,confirmation),'Staging deleted.',onRemoved)}/>}</section></div>;}

const projectDevelopment=(project:Project):DevelopmentOptions=>({onCommit:project.developmentOnCommit,modulePolicy:project.developmentModulePolicy,modules:project.developmentModules.join(', '),tests:project.developmentTests,testTags:project.developmentTestTags});
// A Development branch's Odoo version (Odoo.sh: branch Settings, Odoo version). Production and Staging keep the version of their database.
function BranchVersion({project,branch,busy,run}:{project:Project;branch:string;busy:boolean;run:(action:()=>Promise<unknown>,success:string)=>Promise<unknown>}){
 const chosen=project.branchReleases?.[branch]?.id||'inherit',[value,setValue]=useState(chosen),choices=(project.releaseChoices||[]).filter(c=>c.version!==project.odooVersion);
 if(!choices.length&&chosen==='inherit')return <p className="settings-hint">This project offers only Odoo {project.odooVersion} {project.odooEdition}. The platform administrator adds other versions.</p>;
 return <form onSubmit={e=>{e.preventDefault();if(value===chosen)return;void run(()=>setBranchRelease(project.name,branch,value),'Odoo version saved. A running instance of this branch was removed; push a commit or Rebuild to build it on the new version.');}}>
  <label>Odoo version<select value={value} disabled={busy} onChange={e=>setValue(e.target.value)}><option value="inherit">Same as Production ({project.odooVersion})</option>{choices.map(c=><option key={c.id} value={c.id}>{c.version} {project.odooEdition}</option>)}</select></label>
  <p className="settings-hint">Applies from the next build. A running Development instance of this branch is removed, because its database belongs to the old version. Merging into Staging or Production needs the same version as Production.</p>
  <div className="settings-form-controls"><button disabled={busy||value===chosen}>Save Odoo version</button></div>
 </form>;
}
// A Development branch's Settings tab (Odoo.sh): follow the project defaults, or keep its own copy.
function BranchDevelopmentSettings({project,branch,busy,run}:{project:Project;branch:string;busy:boolean;run:(action:()=>Promise<unknown>,success:string)=>Promise<unknown>}){
 const own=project.developmentBranchSettings[branch];
 const [useDefaults,setUseDefaults]=useState(!own),[options,setOptions]=useState<DevelopmentOptions>(own?{...own,modules:own.modules.join(', ')}:projectDevelopment(project));
 const shown=useDefaults?projectDevelopment(project):options;
 return <Section title="New Build Options" description="What builds of this branch do. Demo data follows the project setting."><form onSubmit={e=>{e.preventDefault();void run(()=>setBranchDevelopment(project.name,branch,useDefaults?null:options),useDefaults?'This branch now uses the project defaults.':'Branch settings saved. They apply to the next build of this branch.');}}>
  <label className="settings-checkbox"><input type="checkbox" checked={useDefaults} disabled={busy} onChange={e=>{setUseDefaults(e.target.checked);if(!e.target.checked)setOptions(projectDevelopment(project));}}/> Use default development branch settings</label>
  <p className="settings-hint">Default settings are defined in Project Settings and applied to Development branches that use them.</p>
  <DevelopmentOptionsFields value={shown} onChange={setOptions} disabled={busy||useDefaults}/>
  <div className="settings-form-controls"><button disabled={busy}>Save branch settings</button></div>
 </form></Section>;
}
