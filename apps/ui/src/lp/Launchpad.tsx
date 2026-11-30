import {useMemo,useState} from 'react';
import type {Catalog,Project} from '../projects';
import {creatorNote,projectGroups} from '../projects';
import {Icon} from '../console/ui';
import {previewHref} from '../branch-history';
import {projectsPath} from '../ui-location';
import {infrastructureHref} from '../infrastructure-data';
import {localClick,type Navigate} from '../Workspace';
import {GithubWarning,ProjectOwner} from '../redesign-parts';
import {jumpOptions} from '../cc/jump';
import {environmentStage,healthCounts,initial,repositoryPath,stagingStage,type Stage} from '../pb/pipeline';

// Launchpad (ui-lp): a search-first Projects home. A large centred search box filters projects and
// offers Staging branches (Enter opens the first match); quick actions sit below it, then wide
// project rows with environment pills. The page header is a slim, translucent bar.
function Pill({name,stage}:{name:string;stage:Stage|null}){
 if(!stage)return <span className="lp-pill lp-pill-none">{name} <em>none</em></span>;
 return <span className={'lp-pill lp-'+stage.tone}><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>{name}<span className="lp-pill-label">{stage.label}</span></span>;
}
function ProjectRow({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),message=project.message?project.message.split('\n')[0]:'';
 return <li className="lp-row">
  <span className="lp-mark" aria-hidden="true">{initial(project.displayName)}</span>
  <div className="lp-row-main"><h3><a href={open} onClick={event=>localClick(event,()=>navigate(project.name))}>{project.displayName}</a></h3>
   <p>{repositoryPath(project.repository)}<span aria-hidden="true"> · </span>Odoo {project.odooVersion} {project.odooEdition}</p><ProjectOwner project={project}/></div>
  <div className="lp-pills"><Pill name="PRD" stage={environmentStage(project)}/><Pill name={project.staging.length>1?'STG ×'+project.staging.length:'STG'} stage={stagingStage(project)}/></div>
  <p className="lp-last" title={message||undefined}>{message||'No deployment yet'}</p>
  <div className="lp-row-actions">{project.repository&&<a className="pb-button" href={project.repository} target="_blank" rel="noopener noreferrer" aria-label={project.displayName+' on GitHub'}>GitHub ↗</a>}<a className="lp-go" href={open} onClick={event=>localClick(event,()=>navigate(project.name))} aria-label={'Open '+project.displayName}><Icon name="arrow"/></a></div>
  <GithubWarning project={project}/>
 </li>;
}
function greeting(date=new Date()){const hour=date.getHours();return hour<12?'Good morning':hour<18?'Good afternoon':'Good evening';}
export function Launchpad({catalog,projects,query,setQuery,refreshing,onRefresh,onCreate,demo,navigate,onInfrastructure}:{catalog:Catalog;projects:Project[];query:string;setQuery:(value:string)=>void;refreshing:boolean;onRefresh:()=>void;onCreate:(()=>void)|null;demo:boolean;navigate:Navigate;onInfrastructure:()=>void}){
 const [focus,setFocus]=useState(false);
 const counts=healthCounts(projects),groups=projectGroups(projects);
 const branches=useMemo(()=>query.trim()?jumpOptions(projects.filter(p=>p.repository&&!p.saasManaged),query,12).filter(o=>o.branch).slice(0,4):[],[projects,query]);
 const admin=(path:string)=>projectsPath()+'?screen='+path+(demo?'&demo=1':'');
 const first=projects[0];
 return <section aria-label="Projects" className="lp-home">
  <div className="lp-hero">
   <p className="pb-eyebrow">{greeting()}{catalog.user?', '+catalog.user:''}</p>
   <h1>Where to today?</h1>
   <form className={'lp-search'+(focus?' is-focus':'')} role="search" onSubmit={event=>{event.preventDefault();if(first)navigate(first.name);}}>
    <Icon name="search"/><input type="search" placeholder="Search projects or Staging branches" aria-label="Search projects or Staging branches" value={query} onChange={e=>setQuery(e.target.value)} onFocus={()=>setFocus(true)} onBlur={()=>setFocus(false)}/>
    <kbd aria-hidden="true">↵</kbd>
   </form>
   {branches.length>0&&<ul className="lp-branches" aria-label="Matching Staging branches">{branches.map(o=><li key={o.project+'/'+o.branch}><a href={previewHref(o.project,o.branch,1,demo)} onClick={event=>localClick(event,()=>navigate(o.project,o.branch))}><Icon name="merge"/>{o.label}</a></li>)}</ul>}
   <p className="lp-summary"><span><span aria-hidden="true" className="pb-dot pb-ok"/>{counts.healthy} ready</span><span><span aria-hidden="true" className="pb-dot pb-info"/>{counts.deploying} deploying</span><span><span aria-hidden="true" className="pb-dot pb-warn"/>{counts.attention} need attention</span><button type="button" className="link" onClick={onRefresh} disabled={refreshing}>{refreshing?'Refreshing…':'Refresh'}</button></p>
  </div>
  <nav className="lp-actions" aria-label="Quick actions">
   {onCreate&&<button type="button" className="lp-action lp-action-primary" onClick={onCreate}><Icon name="plus"/><strong>New project</strong><small>{catalog.creator?.trial&&catalog.creator.trial.used<catalog.creator.trial.maxProjects?'Free trial or subscription code':'Subscription code required'}</small></button>}
   {catalog.saasSubscriptions&&<a className="lp-action" href={admin('saas-subscriptions')}><Icon name="layers"/><strong>SaaS Subscriptions</strong><small>Customer tenants</small></a>}
   {catalog.administrator&&<><a className="lp-action" href={infrastructureHref(demo)} onClick={event=>localClick(event,onInfrastructure)}><Icon name="activity"/><strong>Infrastructure</strong><small>Cluster health and backups</small></a>
    <a className="lp-action" href={admin('subscriptions')}><Icon name="file"/><strong>Subscriptions</strong><small>Codes and plans</small></a>
    <a className="lp-action" href={admin('trials')}><Icon name="users"/><strong>Trials &amp; creators</strong><small>Who can create projects</small></a></>}
  </nav>
  <div className="lp-list">
   <h2 className="lp-list-title">Your projects <small>({groups.own.length})</small></h2>
   {groups.own.length>0?<ul className="lp-rows">{groups.own.map(p=><ProjectRow key={p.name} project={p} demo={demo} navigate={navigate}/>)}</ul>:<p className="empty">{query?<>No projects match “{query}”. <button className="link" onClick={()=>setQuery('')}>Clear search</button></>:'No projects yet.'}</p>}
   {groups.users.length>0&&<><h2 className="lp-list-title">Projects by GitHub users <small>({groups.users.length})</small></h2><ul className="lp-rows">{groups.users.map(p=><ProjectRow key={p.name} project={p} demo={demo} navigate={navigate}/>)}</ul></>}
  </div>
  {catalog.creator&&<p className="cc-allowance lp-allowance"><Icon name="users"/><span><strong>Project creator:</strong> {catalog.creator.used} of {catalog.creator.maxProjects} projects used. {creatorNote(catalog.creator)}</span></p>}
  <p className="refresh-note">Updates every 15 seconds.</p>
 </section>;
}
