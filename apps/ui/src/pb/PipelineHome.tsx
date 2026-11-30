import {useState} from 'react';
import type {Catalog,Project} from '../projects';
import {creatorNote} from '../projects';
import {Icon} from '../console/ui';
import {previewHref} from '../branch-history';
import {localClick,type Navigate} from '../Workspace';
import {GithubWarning,ProjectOwner,ProjectSections} from '../redesign-parts';
import {environmentStage,healthCounts,initial,projectHealth,repositoryPath,stagingStage,type Health,type Stage} from './pipeline';

export function StageValue({stage}:{stage:Stage|null}){
 if(!stage)return <b className="pb-stage-value"><span className="pb-none">Not created</span></b>;
 return <b className="pb-stage-value"><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>{stage.label}</b>;
}
function PipelineCard({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),go=(event:React.MouseEvent<HTMLAnchorElement>)=>localClick(event,()=>navigate(project.name));
 return <article className="pb-card">
  <header><span className="pb-avatar" aria-hidden="true">{initial(project.displayName)}</span>
   <div className="pb-card-title"><h2><a href={open} onClick={go}>{project.displayName}</a></h2><p className="pb-repo">{repositoryPath(project.repository)}</p><ProjectOwner project={project}/></div>
   <span className="pb-version">Odoo {project.odooVersion}<small>{project.odooEdition}</small></span></header>
  <ol className="pb-pipe" aria-label={'Environments of '+project.displayName}>
   <li><span>Development</span><b className="pb-stage-value"><span aria-hidden="true" className="pb-dot pb-mute"/>On push</b></li>
   <li><span>Staging</span><StageValue stage={stagingStage(project)}/></li>
   <li className="pb-prd"><span>Production</span><StageValue stage={environmentStage(project)}/></li>
  </ol>
  <GithubWarning project={project}/>
  <footer><span className="pb-last" title={project.message||undefined}>{project.message?project.message.split('\n')[0]:'No deployment yet'}</span>
   {project.repository&&<a href={project.repository} target="_blank" rel="noopener noreferrer" aria-label={project.displayName+' on GitHub'}>GitHub ↗</a>}
   <a className="pb-open" href={open} onClick={go} aria-label={'Open '+project.displayName}>Open ›</a></footer>
 </article>;
}
export function PipelineHome({catalog,projects,query,setQuery,refreshing,onRefresh,onCreate,demo,navigate}:{catalog:Catalog;projects:Project[];query:string;setQuery:(value:string)=>void;refreshing:boolean;onRefresh:()=>void;onCreate:(()=>void)|null;demo:boolean;navigate:Navigate}){
 const [filter,setFilter]=useState<Health|''>('');
 const counts=healthCounts(projects),shown=filter?projects.filter(p=>projectHealth(p)===filter):projects;
 const chips:[Health|'',string,number][]=[['','All',projects.length],['healthy','Healthy',counts.healthy],['deploying','Deploying',counts.deploying],['attention','Needs attention',counts.attention]];
 return <section aria-label="Projects" className="pb-home">
  <div className="pb-home-head"><div><p className="pb-eyebrow">OdooTec Platform</p><h1>Projects</h1></div>
   <div className="pb-home-actions"><input className="search" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/>
    <button className="refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh projects"><Icon name="refresh"/><span className="pb-hide-sm">{refreshing?'Refreshing…':'Refresh'}</span></button>
    {onCreate&&<button type="button" className="primary" onClick={onCreate}><Icon name="plus"/>New project</button>}</div></div>
  <div className="pb-summary"><div role="group" aria-label="Filter projects by health" className="pb-chips">{chips.map(([key,label,count])=><button type="button" key={label} aria-pressed={filter===key} className={'pb-chip'+(key?' pb-chip-'+key:'')} onClick={()=>setFilter(key)}>{key&&<span aria-hidden="true" className="pb-dot"/>}{label}<span className="pb-count">{count}</span></button>)}</div>
   {catalog.creator&&<p className="pb-allowance"><Icon name="users"/>Project creator: {catalog.creator.used} of {catalog.creator.maxProjects} projects used. {creatorNote(catalog.creator)}</p>}</div>
  <ProjectSections projects={shown} render={(list,group)=>(list.length>0||group==='own'&&onCreate&&!filter)&&<div className="pb-grid">{list.map(p=><PipelineCard key={p.name} project={p} demo={demo} navigate={navigate}/>)}
   {group==='own'&&onCreate&&!filter&&<button className="pb-new" type="button" onClick={onCreate}><span aria-hidden="true">+</span>New project<small>Subscription code required</small></button>}</div>}/>
  {!shown.length&&<p className="empty">{query?'No projects match your search.':filter?'No projects in this group.':'No projects yet.'}{(query||filter)&&<> <button className="link" onClick={()=>{setQuery('');setFilter('');}}>Show all projects</button></>}</p>}
  <p className="refresh-note">Updates every 15 seconds.</p>
 </section>;
}
