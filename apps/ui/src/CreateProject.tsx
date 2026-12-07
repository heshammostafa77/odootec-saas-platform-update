import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import type {Catalog} from './projects';
import {projectHref} from './projects';
import {pipeline,commandConsole,sidebarStudio,splitDetail,launchpad,wizard} from './design';

// Redesign wizards send the same draft and request as the classic form; only the layout is split into steps.
type StepKey='source'|'code'|'odoo'|'options'|'review';
const wizardSteps:[StepKey,string][]=commandConsole?[['source','Repository'],['code','Subscription'],['odoo','Odoo & hosting'],['review','Review & deploy']]:[['source','Where does your code live?'],['options','Subscription and Odoo version'],['review','Review and deploy']];
const stepOf=(group:'source'|'code'|'odoo'|'review')=>1+wizardSteps.findIndex(([key])=>key===group||(key==='options'&&(group==='code'||group==='odoo')));
import {validSubscriptionCode,customerGithub,releaseForAccount,deploymentRequest,isTrial,repositoriesOnAccount,trialAvailable,mergeRepositories,parseRepositories,pilotRepositories,readJson,requiresSubscription,submitProject,validHost,validProjectName,type RepositoryCatalog,type ProjectDraft} from './create-project';

export function CreateProject({catalog,demo,onClose,onCreated}:{catalog:Catalog;demo:boolean;onClose:()=>void;onCreated?:(name:string)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),request=useRef<AbortController|null>(null),submitting=useRef(false);
 const [repositories,setRepositories]=useState<RepositoryCatalog>({repositories:pilotRepositories(catalog),baseDomain:'',installationUrl:null});
 // A project creator (not the owner) may only create new repositories.
 const creator=!catalog.createEnabled&&catalog.creator?catalog.creator:null,customer=customerGithub(catalog);
 const [account,setAccount]=useState('');
 const [mode,setMode]=useState<'existing'|'new'>(creator&&!customer?'new':'existing'),[newName,setNewName]=useState(''),[projectName,setProjectName]=useState<string|null>(null),[selected,setSelected]=useState(''),[code,setCode]=useState(''),[releaseId,setReleaseId]=useState(catalog.odooReleases[0]?.id||'');
 const [step,setStep]=useState(1);
 const [loading,setLoading]=useState(false),[busy,setBusy]=useState(false),[listError,setListError]=useState(''),[error,setError]=useState('');
 const loadRepositories=useCallback(async()=>{
  request.current?.abort();const controller=new AbortController();request.current=controller;setLoading(true);setListError('');
  try{
   let next:RepositoryCatalog;
   if(!catalog.createEnabled&&!creator)next={repositories:pilotRepositories(catalog),baseDomain:'',installationUrl:null};
   else{
    const data=import.meta.env.DEV&&demo?(await import('./demo')).demoRepositories:await readJson(await fetch('/api/project-repositories',{credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:{Accept:'application/json'}}));
    const remote=parseRepositories(data);next={...remote,repositories:mergeRepositories(pilotRepositories(catalog),remote.repositories)};
   }
   if(!controller.signal.aborted)setRepositories(next);
  }catch(e){if(!controller.signal.aborted)setListError(e instanceof Error?e.message:'Could not load repositories.');}
  finally{if(!controller.signal.aborted)setLoading(false);}
 },[catalog,demo,creator]);
 useEffect(()=>{dialog.current?.showModal();void loadRepositories();return()=>{request.current?.abort();};},[loadRepositories]);
 const repository=repositories.repositories.find(r=>r.name===selected)||null;
 const accounts=repositories.accounts||[],chosenAccount=account||accounts[0]||'';
 // The owner picks the account (heshammostafa07, OdooTec, …) for both existing and new repositories.
 const ownerAccounts=!customer&&catalog.createEnabled&&accounts.length>0;
 const listed=ownerAccounts?repositoriesOnAccount(repositories.repositories,chosenAccount):repositories.repositories;
 const draft:ProjectDraft={mode,newName,repository,code,releaseId,account:chosenAccount,...(projectName!==null&&{projectName})},canTrial=trialAvailable(draft,catalog),trial=isTrial(draft,catalog),needsCode=requiresSubscription(draft)&&!trial;
 const repositoryAccount=mode==='existing'&&repository?repository.name.split('/')[0]:chosenAccount;
 const trialInfo=creator?.trial||null,releases=(trial&&trialInfo?catalog.odooReleases.filter(r=>trialInfo.releases.includes(r.id)):catalog.odooReleases).filter(r=>releaseForAccount(r,repositoryAccount));
 useEffect(()=>{if(releases.length&&!releases.some(r=>r.id===releaseId))setReleaseId(releases[0].id);},[releases,releaseId]);
 const target=mode==='new'?(validProjectName(newName)&&repositories.baseDomain?'https://'+newName+'.'+repositories.baseDomain:'Use up to 30 lowercase letters, numbers or hyphens. Start and end with a letter or number.'):(repository&&validHost(repository.host)?'https://'+(customer&&repository.projectName&&projectName!==null?projectName+'.'+repositories.baseDomain:repository.host)+' · Production: PRD':'');
 // Deploy stays disabled while the draft is invalid; the reason is shown on the Review step, never swallowed.
 let valid=false,invalidReason='';try{deploymentRequest(draft,catalog);valid=mode!=='new'||Boolean(repositories.baseDomain);if(!valid)invalidReason='The address domain is not loaded yet. Refresh the repository list.';}catch(e){invalidReason=e instanceof Error?e.message:'The project details are incomplete.';}
 const changeMode=(next:'existing'|'new')=>{setMode(next);setError('');};
 const sourceReady=mode==='existing'?Boolean(repository&&!repository.reason&&(projectName===null||validProjectName(projectName))):validProjectName(newName)&&Boolean(repositories.baseDomain);
 const codeFormatError=needsCode&&code.trim()!==''&&!validSubscriptionCode(code),codeReady=!needsCode||validSubscriptionCode(code),odooReady=Boolean(releaseId)||!needsCode&&!trial,last=wizardSteps.length,current=wizardSteps[step-1]?.[0]||'review';
 const stepReady=current==='source'?sourceReady:current==='code'?codeReady:current==='odoo'?odooReady:current==='options'?codeReady&&odooReady:valid;
 const show=(group:'source'|'code'|'odoo'|'review')=>!wizard||step===stepOf(group);
 const release=catalog.odooReleases.find(item=>item.id===releaseId);
 async function disconnect(){
  setError('');
  try{await readJson(await fetch('/github/disconnect-repositories',{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json'}}));window.location.reload();}
  catch(e){setError(e instanceof Error?e.message:'Could not disconnect GitHub.');}
 }
 async function submit(event:FormEvent){
  event.preventDefault();if(submitting.current)return;
  // Enter on an earlier step advances instead of submitting; hidden later fields are not validated yet.
  if(wizard&&step<last){if(stepReady)setStep(step+1);return;}
  submitting.current=true;setBusy(true);setError('');
  try{
   if(import.meta.env.DEV&&demo)throw Error('This sample preview does not create repositories or projects. Use the signed-in portal for deployment.');
   const project=await submitProject(draft,catalog);setCode('');if(onCreated)onCreated(project);else window.location.assign(projectHref(project));
  }catch(e){setError(e instanceof Error?e.message:'Project deployment could not be confirmed.');submitting.current=false;setBusy(false);}
 }
 return <dialog className="create-project" ref={dialog} aria-labelledby="create-title" onCancel={event=>{if(submitting.current)event.preventDefault();else onClose();}}>
  <form onSubmit={submit} aria-busy={busy}>
   {commandConsole&&<aside className="cc-steps" aria-label="Steps"><strong>New project</strong><ol>{wizardSteps.map(([key,label],index)=><li key={key} className={index+1<step?'done':index+1===step?'on':undefined} aria-current={index+1===step?'step':undefined}><i aria-hidden="true">{index+1<step?'✓':index+1}</i>{label}</li>)}</ol>
    {(repository||newName)&&<dl className="cc-summary"><dt>Repository</dt><dd>{mode==='new'?newName||'—':repository?.name}</dd>{target.startsWith('https://')&&<><dt>Address</dt><dd>{target}</dd></>}</dl>}</aside>}
   {pipeline||splitDetail||launchpad?<header className="pb-wizard-head"><span>New project · Step {step} of {last}</span><h2 id="create-title">{wizardSteps[step-1][1]}</h2><div className="pb-progress" aria-hidden="true">{wizardSteps.map((_,index)=><i key={index} className={index<step?'on':undefined}/>)}</div></header>
   :sidebarStudio?<header className="ss-sheet-head"><span className="pb-eyebrow">New project</span><h2 id="create-title">Deploy your platform</h2><button type="button" className="icon-button ss-close" aria-label="Close" disabled={busy} onClick={onClose}>×</button></header>
   :commandConsole?<header className="cc-wizard-head"><span>Step {step} of {last}</span><h2 id="create-title">{wizardSteps[step-1][1]}</h2></header>:<h2 id="create-title">Deploy Your Platform</h2>}
   <p className="info" hidden={!show('source')}>Production deploys from PRD, created from main when needed. Main stays under Development. OdooTec installs its platform modules automatically. Your repository holds any custom addons.</p>
   <fieldset disabled={busy}><legend className="sr-only">Project configuration</legend>
    <div className="pb-step" hidden={!show('source')}><div className="repository-tabs" role="group" aria-label="Repository source">{customer?<><button type="button" aria-pressed={mode==='existing'} onClick={()=>changeMode('existing')}>Existing repository</button><button type="button" aria-pressed={mode==='new'} onClick={()=>changeMode('new')}>New repository</button></>:creator?<><button type="button" aria-pressed="true">New repository</button><button type="button" disabled title="Only the platform owner can deploy an existing repository">Use existing repository · owner only</button></>:<><button type="button" aria-pressed={mode==='existing'} onClick={()=>changeMode('existing')}>Use existing repository</button>{catalog.createEnabled&&<button type="button" aria-pressed={mode==='new'} onClick={()=>changeMode('new')}>New repository</button>}</>}</div>
    {ownerAccounts&&<label>GitHub account<select aria-label="GitHub account" value={chosenAccount} onChange={event=>{setAccount(event.target.value);setSelected('');setError('');}}>{accounts.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}
    {mode==='existing'?<label>GitHub repository<select aria-label="GitHub repository" value={selected} onChange={event=>{setSelected(event.target.value);setProjectName(null);setError('');}} required disabled={loading}>
     <option value="">{loading?'Loading repositories…':'Choose a repository'}</option>{listed.map(repo=><option key={repo.name} value={repo.name} disabled={Boolean(repo.reason)}>{repo.name}{repo.reason?' · '+repo.reason:''}</option>)}
    </select></label>:<label>New private repository name<input aria-label="New private repository name" className="project-input" value={newName} onChange={event=>{setNewName(event.target.value);setError('');}} maxLength={30} required pattern="[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="my-odoo-project"/></label>}
    {customer&&mode==='existing'&&repository&&!repository.reason&&repository.projectName&&<label>Project name<input aria-label="Project name" className="project-input" value={projectName??repository.projectName} onChange={event=>{setProjectName(event.target.value.toLowerCase());setError('');}} maxLength={30} required pattern="[a-z0-9](?:[a-z0-9\-]{0,28}[a-z0-9])?" autoComplete="off" autoCapitalize="none" spellCheck={false}/><small className="field-help">Used for the project address. Your repository keeps its name on GitHub.</small></label>}
    {customer&&(customer.connected&&!repositories.connect?<p className="status github-connection">Projects use repositories in your own GitHub account. <button type="button" className="link" onClick={()=>void loadRepositories()} disabled={loading}>{loading?'Loading repositories…':'Refresh list'}</button> · <button type="button" className="link" disabled={busy} onClick={()=>void disconnect()}>Disconnect GitHub</button></p>
     :<div className="status github-connect"><p>Connect your GitHub account. OdooTec creates or links the repository in your account and adds a webhook so pushes deploy. Your code stays yours.</p><a className="primary button" href="/github/connect-repositories">Connect GitHub</a></div>)}
    {customer&&mode==='new'&&accounts.length>0&&<label>GitHub account<select aria-label="GitHub account" value={chosenAccount} onChange={event=>setAccount(event.target.value)}>{accounts.map(item=><option key={item} value={item}>{item}</option>)}</select></label>}
    {creator&&<p className="status creator-allowance">{creator.used<creator.maxProjects?'You have used '+creator.used+' of '+creator.maxProjects+' projects. This one makes '+(creator.used+1)+'.':'You have used all '+creator.maxProjects+' of your projects. Ask the platform owner for more.'}</p>}
    {catalog.createEnabled&&<p className="repository-access status">{repositories.installationUrl&&<><a href={repositories.installationUrl} target="_blank" rel="noopener noreferrer">Manage repository access on GitHub ↗</a><span> · </span></>}<button type="button" className="link" onClick={()=>void loadRepositories()} disabled={loading}>{loading?'Loading repositories…':'Refresh list'}</button></p>}
    {listError&&<p className="status error" role="alert">{listError}</p>}
    {!loading&&!listError&&mode==='existing'&&!listed.some(r=>!r.reason)&&<p className="status">{customer?'No repository you administer is available yet. Choose New repository, or create one on GitHub and refresh.':'Select an eligible private repository in GitHub, then refresh this list.'}</p>}
    </div><div className="pb-step" hidden={!show('code')}>
    {trialInfo&&mode==='new'&&<p className="status trial-allowance">{canTrial?'Free trial: leave the code empty for a '+trialInfo.days+'-day trial. Enter a subscription code for a full subscription.':'You have used your free trial. Enter a subscription code.'}</p>}
    {(needsCode||canTrial)&&<label>{canTrial?'Subscription code (optional)':'Subscription code'}<input aria-label="Subscription code" className="project-input" value={code} onChange={event=>setCode(event.target.value)} required={needsCode} maxLength={28} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="SUB-…" aria-describedby="subscription-help" aria-invalid={codeFormatError}/><small id="subscription-help" className="field-help">Single use. The one-month period starts when the project is activated.</small></label>}
    {codeFormatError&&<p className="status error" role="alert">Enter a valid subscription code: SUB- followed by 24 characters, 0–9 or A–F. Paste it exactly as it was issued.</p>}
    </div><div className="pb-step" hidden={!show('odoo')}>
    <label>Odoo version<select aria-label="Odoo version" value={releaseId} onChange={event=>setReleaseId(event.target.value)} required={needsCode||trial}>{!releases.length&&<option value="">No Odoo releases available</option>}{releases.map(item=><option key={item.id} value={item.id}>{item.version} {item.edition}</option>)}</select></label>
    <p className="status license-note">Enterprise editions require your Odoo Enterprise license. The platform subscription code is separate.</p>
    <label>Hosting location<select aria-label="Hosting location" value="hmlab" onChange={()=>{}}><option value="hmlab">OdooTec Cloud</option></select></label></div>
    <p className="status project-target" aria-live="polite" hidden={!show('source')}>{target}</p>
    {sidebarStudio&&<div className="ss-next"><strong>What happens next</strong><ol><li>Production (PRD) is created from main when needed.</li><li>The database and storage are provisioned on OdooTec Cloud.</li><li>The first build runs; the project opens when it is ready.</li></ol></div>}
    {wizard&&step===last&&<dl className="pb-review"><div><dt>Repository</dt><dd>{mode==='new'?'New private repository '+newName:repository?.name}</dd></div><div><dt>Address</dt><dd>{target}</dd></div><div><dt>Subscription code</dt><dd>{trial&&trialInfo?'Free trial · '+trialInfo.days+' days':needsCode?'Entered (single use)':'Not required'}</dd></div><div><dt>Odoo</dt><dd>{release?release.version+' '+release.edition:'—'}</dd></div><div><dt>Hosting</dt><dd>OdooTec Cloud</dd></div></dl>}
   </fieldset>
   <div className="deploy-feedback" aria-live="polite">{busy&&<p className="status">Provisioning the project… Its workspace will open automatically when the deployment is ready.</p>}{!busy&&!error&&!loading&&!valid&&invalidReason&&wizard&&step===last&&<p className="status error deploy-blocked" role="alert">{invalidReason}</p>}{error&&<p className="status error" role="alert">{error} <a href="/projects" target="_blank" rel="noopener noreferrer">Check Projects ↗</a></p>}</div>
   {wizard?<footer><button type="button" className="cancel" disabled={busy} onClick={onClose}>Cancel</button><span className="pb-spacer"/>{step>1&&<button type="button" className="cancel" disabled={busy} onClick={()=>setStep(step-1)}>Back</button>}{step<last?<button type="button" className="primary" disabled={loading||!stepReady} onClick={()=>{if(stepReady)setStep(step+1);}}>Next</button>:<button type="submit" className="primary" disabled={busy||loading||!valid}>{busy?'Provisioning…':'Deploy'}</button>}</footer>
   :<footer><button type="button" className="cancel" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={busy||loading||!valid}>{busy?'Provisioning…':'Deploy'}</button></footer>}
  </form>
 </dialog>;
}
