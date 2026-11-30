import {useEffect,useState,type ReactNode} from 'react';
import type {Catalog,Project} from '../projects';
import {creatorNote} from '../projects';
import {Avatar,Icon,SignOutForm,ThemeToggle,logoUrl} from '../console/ui';
import {Notifications} from '../Notifications';
import {previewHref} from '../branch-history';
import {projectsPath} from '../ui-location';
import {infrastructureHref} from '../infrastructure-data';
import {localClick,type Navigate} from '../Workspace';
import {JumpTo} from '../cc/JumpTo';
import {GithubWarning,ProjectOwner,ProjectSections} from '../redesign-parts';
import {environmentStage,healthCounts,initial,projectHealth,repositoryPath,stagingStage,type Health,type Stage} from '../pb/pipeline';

// Sidebar Studio (ui-ss): a persistent berry sidebar holds global navigation, administration and the
// user's projects; a slim top bar carries the page title, jump box, bell and theme. On phones the
// sidebar becomes a drawer opened from the top bar.
export type StudioScreen='projects'|'saas'|'infrastructure'|'subscriptions'|'production-sftp'|'saas-packages'|'project-creators'|'trials'|'pricing';
export function StudioSidebar({catalog,demo,navigate,screen,project,open,onClose,onInfrastructure}:{catalog:Catalog;demo:boolean;navigate:Navigate;screen:StudioScreen;project:string;open:boolean;onClose:()=>void;onInfrastructure:()=>void}){
 useEffect(()=>{if(!open)return;const key=(e:KeyboardEvent)=>{if(e.key==='Escape')onClose();};window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);},[open,onClose]);
 const admin=(path:string)=>projectsPath()+'?screen='+path+(demo?'&demo=1':'');
 const current=(name:StudioScreen)=>screen===name&&!project?'page':undefined;
 const projects=catalog.projects.filter(p=>p.repository&&!p.saasManaged).slice(0,8);
 const link=(name:StudioScreen,href:string,icon:string,label:string,click?:(event:React.MouseEvent<HTMLAnchorElement>)=>void)=><a href={href} aria-current={current(name)} onClick={event=>{click?.(event);onClose();}}><Icon name={icon}/>{label}</a>;
 return <>{open&&<button type="button" className="ss-scrim" aria-label="Close menu" onClick={onClose}/>}
  <aside className={'ss-side'+(open?' is-open':'')} aria-label="Portal">
   <a className="ss-logo" href={previewHref('','',1,demo)} onClick={event=>localClick(event,()=>{navigate();onClose();})}><img src={logoUrl} alt="OdooTec" width="69" height="32"/><span>Platform</span></a>
   <nav aria-label="Portal"><ul>
    <li>{link('projects',previewHref('','',1,demo),'grid','Projects',event=>localClick(event,()=>navigate()))}</li>
    {catalog.saasSubscriptions&&<li>{link('saas',admin('saas-subscriptions'),'layers','SaaS Subscriptions')}</li>}
    {catalog.administrator&&<><li>{link('infrastructure',infrastructureHref(demo),'activity','Infrastructure',event=>localClick(event,onInfrastructure))}</li><li><a href="/setup" onClick={onClose}><Icon name="cloud"/>Platform setup</a></li></>}
   </ul></nav>
   {catalog.administrator&&<nav aria-labelledby="ss-admin-title"><h2 id="ss-admin-title">Administration</h2><ul>
    <li>{link('subscriptions',admin('subscriptions'),'file','Subscriptions')}</li>
    <li>{link('production-sftp',admin('production-sftp'),'database','Production SFTP')}</li>
    <li>{link('saas-packages',admin('saas-packages'),'bag','SaaS Packages')}</li>
    <li>{link('project-creators',admin('project-creators'),'users','Project creators')}</li>
    <li>{link('trials',admin('trials'),'users','Trials')}</li>
    <li>{link('pricing',admin('pricing'),'bag','Pricing')}</li>
   </ul></nav>}
   {projects.length>0&&<nav aria-labelledby="ss-projects-title"><h2 id="ss-projects-title">Your projects</h2><ul>{projects.map(p=>{const stage=environmentStage(p);return <li key={p.name}><a href={previewHref(p.name,'',1,demo)} aria-current={project===p.name?'page':undefined} onClick={event=>localClick(event,()=>{navigate(p.name);onClose();})}><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/><span className="ss-name">{p.displayName}</span><span className="sr-only">, {stage.label}</span></a></li>;})}</ul></nav>}
   {catalog.user&&<div className="ss-me"><Avatar name={catalog.user} small/><span className="ss-who"><strong>{catalog.user}</strong><small>{catalog.administrator?'Administrator':catalog.creator?'Project creator':'Signed in with GitHub'}</small></span><SignOutForm compact/></div>}
  </aside></>;
}
export function StudioBar({title,catalog,demo,navigate,onMenu}:{title:ReactNode;catalog:Catalog;demo:boolean;navigate:Navigate;onMenu:()=>void}){
 return <header className="ss-bar"><button type="button" className="icon-button ss-menu" aria-label="Open menu" onClick={onMenu}><Icon name="menu"/></button>
  <div className="ss-title">{title}</div>
  {catalog.user&&<JumpTo projects={catalog.projects.filter(p=>p.repository&&!p.saasManaged)} demo={demo} navigate={navigate}/>}
  <span className="ss-bar-actions">{catalog.administrator&&!demo&&<Notifications/>}<ThemeToggle/></span>
 </header>;
}
function Lane({label,stage,empty='—'}:{label:string;stage:Stage|null;empty?:string}){
 return <li><span>{label}</span><b>{stage?<><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>{stage.label}</>:<span className="pb-none">{empty}</span>}</b></li>;
}
function StudioCard({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),go=(event:React.MouseEvent<HTMLAnchorElement>)=>localClick(event,()=>navigate(project.name)),production=environmentStage(project);
 return <article className="ss-card">
  <header><span className="ss-mark" aria-hidden="true">{initial(project.displayName)}</span><div className="ss-card-title"><h2><a href={open} onClick={go}>{project.displayName}</a></h2><p>{repositoryPath(project.repository)}</p><ProjectOwner project={project}/></div><span className={'cc-badge cc-'+production.tone}>{production.label}</span></header>
  <ul className="ss-lanes" aria-label={'Environments of '+project.displayName}><Lane label="Production" stage={production}/><Lane label="Staging" stage={stagingStage(project)} empty="Not created"/><Lane label="Development" stage={{label:'On push',tone:'mute',busy:false}}/></ul>
  <GithubWarning project={project}/>
  <footer><span className="ss-version">Odoo {project.odooVersion} {project.odooEdition}</span><span className="ss-last" title={project.message||undefined}>{project.message?project.message.split('\n')[0]:'No deployment yet'}</span><a href={open} onClick={go} aria-label={'Open '+project.displayName}>Open →</a></footer>
 </article>;
}
function greeting(date=new Date()){const hour=date.getHours();return hour<12?'Good morning':hour<18?'Good afternoon':'Good evening';}
export function StudioHome({catalog,projects,query,setQuery,refreshing,onRefresh,onCreate,demo,navigate}:{catalog:Catalog;projects:Project[];query:string;setQuery:(value:string)=>void;refreshing:boolean;onRefresh:()=>void;onCreate:(()=>void)|null;demo:boolean;navigate:Navigate}){
 const [filter,setFilter]=useState<Health|''>('');
 const counts=healthCounts(projects),shown=filter?projects.filter(p=>projectHealth(p)===filter):projects;
 const segments:[Health|'',string,number][]=[['','All',projects.length],['healthy','Ready',counts.healthy],['deploying','Deploying',counts.deploying],['attention','Attention',counts.attention]];
 return <section aria-label="Projects" className="ss-home">
  <div className="ss-hero"><div><p className="pb-eyebrow">{greeting()}{catalog.user?', '+catalog.user:''}</p><h1>Your Odoo projects</h1>
   <p>{counts.healthy} ready · {counts.deploying} deploying · {counts.attention} need attention{catalog.creator?<> · Project creator: {catalog.creator.used} of {catalog.creator.maxProjects} projects used</>:null}</p></div>
   {onCreate&&<button type="button" className="primary" onClick={onCreate}><Icon name="plus"/>New project</button>}</div>
  <div className="ss-filters"><div role="group" aria-label="Filter projects by health" className="ss-segment">{segments.map(([key,label,count])=><button type="button" key={label} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label}<span className="pb-count">{count}</span></button>)}</div>
   <span className="pb-spacer"/><input className="search" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/>
   <button className="refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh projects"><Icon name="refresh"/><span className="pb-hide-sm">{refreshing?'Refreshing…':'Refresh'}</span></button></div>
  <ProjectSections projects={shown} render={(list,group)=>(list.length>0||group==='own'&&onCreate&&!filter)&&<div className="ss-cards">{group==='own'&&onCreate&&!filter&&<button type="button" className="ss-new" onClick={onCreate}><span aria-hidden="true">+</span>Deploy a new project<small>Subscription code required</small></button>}
   {list.map(p=><StudioCard key={p.name} project={p} demo={demo} navigate={navigate}/>)}</div>}/>
  {!shown.length&&<p className="empty">{query?'No projects match your search.':filter?'No projects in this group.':'No projects yet.'}{(query||filter)&&<> <button className="link" onClick={()=>{setQuery('');setFilter('');}}>Show all projects</button></>}</p>}
  {catalog.creator&&<p className="cc-allowance"><Icon name="users"/><span>{creatorNote(catalog.creator)}</span></p>}
  <p className="refresh-note">Live · updates every 15 seconds.</p>
 </section>;
}
