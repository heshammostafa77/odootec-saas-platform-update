import {useCallback,useEffect,useRef,useState,type FormEvent} from 'react';
import type {Catalog} from './projects';
import {projectHref} from './projects';
import {pipeline} from './design';
import {deploymentRequest,mergeRepositories,parseRepositories,pilotRepositories,readJson,requiresSubscription,submitProject,validHost,validProjectName,type RepositoryCatalog,type ProjectDraft} from './create-project';

export function CreateProject({catalog,demo,onClose,onCreated}:{catalog:Catalog;demo:boolean;onClose:()=>void;onCreated?:(name:string)=>void}){
 const dialog=useRef<HTMLDialogElement>(null),request=useRef<AbortController|null>(null),submitting=useRef(false);
 const [repositories,setRepositories]=useState<RepositoryCatalog>({repositories:pilotRepositories(catalog),baseDomain:'',installationUrl:null});
 // A project creator (not the owner) may only create new repositories.
 const creator=!catalog.createEnabled&&catalog.creator?catalog.creator:null;
 const [mode,setMode]=useState<'existing'|'new'>(creator?'new':'existing'),[newName,setNewName]=useState(''),[selected,setSelected]=useState(''),[code,setCode]=useState(''),[releaseId,setReleaseId]=useState(catalog.odooReleases[0]?.id||'');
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
 const draft:ProjectDraft={mode,newName,repository,code,releaseId},needsCode=requiresSubscription(draft);
 const target=mode==='new'?(validProjectName(newName)&&repositories.baseDomain?'https://'+newName+'.'+repositories.baseDomain:'Use up to 30 lowercase letters, numbers or hyphens. Start and end with a letter or number.'):(repository&&validHost(repository.host)?'https://'+repository.host+' · Production: PRD':'');
 let valid=false;try{deploymentRequest(draft,catalog);valid=mode!=='new'||Boolean(repositories.baseDomain);}catch{/* Field validation is shown on submit or by native form controls. */}
 const changeMode=(next:'existing'|'new')=>{setMode(next);setError('');};
 // Pipeline Board wizard: 1 repository, 2 subscription and Odoo, 3 review. Same draft and request as the classic form.
 const sourceReady=mode==='existing'?Boolean(repository&&!repository.reason):validProjectName(newName)&&Boolean(repositories.baseDomain);
 const optionsReady=(!needsCode||Boolean(code.trim()))&&(Boolean(releaseId)||!needsCode);
 const stepReady=step===1?sourceReady:step===2?optionsReady:valid;
 const release=catalog.odooReleases.find(item=>item.id===releaseId);
 async function submit(event:FormEvent){
  event.preventDefault();if(submitting.current)return;
  // Enter on an earlier step advances instead of submitting; hidden later fields are not validated yet.
  if(pipeline&&step<3){if(stepReady)setStep(step+1);return;}
  submitting.current=true;setBusy(true);setError('');
  try{
   if(import.meta.env.DEV&&demo)throw Error('This sample preview does not create repositories or projects. Use the signed-in HMLAB preview for deployment.');
   const project=await submitProject(draft,catalog);setCode('');if(onCreated)onCreated(project);else window.location.assign(projectHref(project));
  }catch(e){setError(e instanceof Error?e.message:'Project deployment could not be confirmed.');submitting.current=false;setBusy(false);}
 }
 return <dialog className="create-project" ref={dialog} aria-labelledby="create-title" onCancel={event=>{if(submitting.current)event.preventDefault();else onClose();}}>
  <form onSubmit={submit} aria-busy={busy}>
   {pipeline?<header className="pb-wizard-head"><span>New project · Step {step} of 3</span><h2 id="create-title">{step===1?'Where does your code live?':step===2?'Subscription and Odoo version':'Review and deploy'}</h2><div className="pb-progress" aria-hidden="true">{[1,2,3].map(n=><i key={n} className={n<=step?'on':undefined}/>)}</div></header>:<h2 id="create-title">Deploy Your Platform</h2>}
   <p className="info" hidden={pipeline&&step!==1}>Production deploys from PRD, created from main when needed. Main stays under Development. HMLAB installs its platform modules automatically. Your repository holds any custom addons.</p>
   <fieldset disabled={busy}><legend className="sr-only">Project configuration</legend>
    <div className="pb-step" hidden={pipeline&&step!==1}><div className="repository-tabs" role="group" aria-label="Repository source">{creator?<><button type="button" aria-pressed="true">New repository</button><button type="button" disabled title="Only the platform owner can deploy an existing repository">Use existing repository · owner only</button></>:<><button type="button" aria-pressed={mode==='existing'} onClick={()=>changeMode('existing')}>Use existing repository</button>{catalog.createEnabled&&<button type="button" aria-pressed={mode==='new'} onClick={()=>changeMode('new')}>New repository</button>}</>}</div>
    {mode==='existing'?<label>GitHub repository<select aria-label="GitHub repository" value={selected} onChange={event=>{setSelected(event.target.value);setError('');}} required disabled={loading}>
     <option value="">{loading?'Loading repositories…':'Choose a repository'}</option>{repositories.repositories.map(repo=><option key={repo.name} value={repo.name} disabled={Boolean(repo.reason)}>{repo.name}{repo.reason?' · '+repo.reason:''}</option>)}
    </select></label>:<label>New private repository name<input aria-label="New private repository name" className="project-input" value={newName} onChange={event=>{setNewName(event.target.value);setError('');}} maxLength={30} required pattern="[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?" autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="my-odoo-project"/></label>}
    {creator&&<p className="status creator-allowance">{creator.used<creator.maxProjects?'You have used '+creator.used+' of '+creator.maxProjects+' projects. This one makes '+(creator.used+1)+'.':'You have used all '+creator.maxProjects+' of your projects. Ask the platform owner for more.'}</p>}
    {catalog.createEnabled&&<p className="repository-access status">{repositories.installationUrl&&<><a href={repositories.installationUrl} target="_blank" rel="noopener noreferrer">Manage repository access on GitHub ↗</a><span> · </span></>}<button type="button" className="link" onClick={()=>void loadRepositories()} disabled={loading}>{loading?'Loading repositories…':'Refresh list'}</button></p>}
    {listError&&<p className="status error" role="alert">{listError}</p>}
    {!loading&&!listError&&mode==='existing'&&!repositories.repositories.some(r=>!r.reason)&&<p className="status">Select an eligible private repository in GitHub, then refresh this list.</p>}
    </div><div className="pb-step" hidden={pipeline&&step!==2}>
    {needsCode&&<label>Subscription code<input aria-label="Subscription code" className="project-input" value={code} onChange={event=>setCode(event.target.value)} required maxLength={28} autoComplete="off" autoCapitalize="characters" spellCheck={false} placeholder="SUB-…" aria-describedby="subscription-help"/><small id="subscription-help" className="field-help">Single use. The one-month period starts when the project is activated.</small></label>}
    <label>Odoo version<select aria-label="Odoo version" value={releaseId} onChange={event=>setReleaseId(event.target.value)} required={needsCode}>{!catalog.odooReleases.length&&<option value="">No Odoo releases available</option>}{catalog.odooReleases.map(item=><option key={item.id} value={item.id}>{item.version} {item.edition}</option>)}</select></label>
    <p className="status license-note">Enterprise editions require your Odoo Enterprise license. The platform subscription code is separate.</p>
    <label>Hosting location<select aria-label="Hosting location" value="hmlab" onChange={()=>{}}><option value="hmlab">HMLAB · Kubernetes</option></select></label></div>
    <p className="status project-target" aria-live="polite" hidden={pipeline&&step!==1}>{target}</p>
    {pipeline&&step===3&&<dl className="pb-review"><div><dt>Repository</dt><dd>{mode==='new'?'New private repository '+newName:repository?.name}</dd></div><div><dt>Address</dt><dd>{target}</dd></div><div><dt>Subscription code</dt><dd>{needsCode?'Entered (single use)':'Not required'}</dd></div><div><dt>Odoo</dt><dd>{release?release.version+' '+release.edition:'—'}</dd></div><div><dt>Hosting</dt><dd>HMLAB · Kubernetes</dd></div></dl>}
   </fieldset>
   <div className="deploy-feedback" aria-live="polite">{busy&&<p className="status">Provisioning the project… Its workspace will open automatically when the deployment is ready.</p>}{error&&<p className="status error" role="alert">{error} <a href="/projects" target="_blank" rel="noopener noreferrer">Check Projects ↗</a></p>}</div>
   {pipeline?<footer><button type="button" className="cancel" disabled={busy} onClick={onClose}>Cancel</button><span className="pb-spacer"/>{step>1&&<button type="button" className="cancel" disabled={busy} onClick={()=>setStep(step-1)}>Back</button>}{step<3?<button type="button" className="primary" disabled={loading||!stepReady} onClick={()=>{if(stepReady)setStep(step+1);}}>Next</button>:<button type="submit" className="primary" disabled={busy||loading||!valid}>{busy?'Provisioning…':'Deploy'}</button>}</footer>
   :<footer><button type="button" className="cancel" disabled={busy} onClick={onClose}>Cancel</button><button type="submit" className="primary" disabled={busy||loading||!valid}>{busy?'Provisioning…':'Deploy'}</button></footer>}
  </form>
 </dialog>;
}
