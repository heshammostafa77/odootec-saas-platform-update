import {useState} from 'react';
import type {Catalog,Project} from '../projects';
import {creatorNote} from '../projects';
import {Icon} from '../console/ui';
import {previewHref} from '../branch-history';
import {localClick,type Navigate} from '../Workspace';
import {projectGroups} from '../projects';
import {ProjectOwner} from '../redesign-parts';
import {environmentStage,healthCounts,initial,projectHealth,repositoryPath,stagingStage,type Health,type Stage} from '../pb/pipeline';

// Command Console (ui-cc) Projects home: health KPIs, filter chips and a scannable table (cards on phones).
function Badge({stage}:{stage:Stage}){return <span className={'cc-badge cc-'+stage.tone}>{stage.busy&&<span className="pb-dot pb-busy" aria-hidden="true"/>}{stage.label}</span>;}
function Env({name,stage}:{name:string;stage:Stage|null}){
 if(!stage)return null;
 return <span className="cc-env" title={name+': '+stage.label}><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>{name}<span className="sr-only"> {stage.label}</span></span>;
}
function Row({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),go=(event:React.MouseEvent<HTMLAnchorElement>)=>localClick(event,()=>navigate(project.name));
 const production=environmentStage(project),staging=stagingStage(project),message=project.message?project.message.split('\n')[0]:'';
 return <tr>
  <th scope="row"><div className="cc-project"><span className="pb-avatar" aria-hidden="true">{initial(project.displayName)}</span><div><a href={open} onClick={go}>{project.displayName}</a><small>{repositoryPath(project.repository)}</small><ProjectOwner project={project} compact/>{project.githubDisconnected&&<span className="cc-badge cc-warn rd-gh-badge">GitHub disconnected</span>}</div></div></th>
  <td><Badge stage={production}/></td>
  <td>{project.odooVersion} <span className="cc-muted">{project.odooEdition}</span></td>
  <td><div className="cc-envs"><Env name="PRD" stage={production}/><Env name={project.staging.length>1?'STG ×'+project.staging.length:'STG'} stage={staging}/></div></td>
  <td><span className="cc-last" title={message||undefined}>{message||<span className="cc-muted">No deployment yet</span>}</span></td>
  <td className="cc-row-actions">{project.repository&&<a className="pb-button cc-icon" href={project.repository} target="_blank" rel="noopener noreferrer" aria-label={project.displayName+' on GitHub'} title="GitHub">GitHub ↗</a>}<a className="pb-button" href={open} onClick={go} aria-label={'Open '+project.displayName}>Open ›</a></td>
 </tr>;
}
function Card({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),production=environmentStage(project);
 return <li><a className="cc-card" href={open} onClick={event=>localClick(event,()=>navigate(project.name))}>
  <span className="pb-avatar" aria-hidden="true">{initial(project.displayName)}</span>
  <span className="cc-card-text"><strong>{project.displayName}</strong><small>{repositoryPath(project.repository)} · Odoo {project.odooVersion}{project.createdBy?' · by '+project.createdBy:''}{project.trial?' · Trial':''}</small>{project.githubDisconnected&&<small className="rd-gh-text">GitHub disconnected</small>}</span>
  <Badge stage={production}/></a></li>;
}
export function ConsoleHome({catalog,projects,query,setQuery,refreshing,onRefresh,onCreate,demo,navigate}:{catalog:Catalog;projects:Project[];query:string;setQuery:(value:string)=>void;refreshing:boolean;onRefresh:()=>void;onCreate:(()=>void)|null;demo:boolean;navigate:Navigate}){
 const [filter,setFilter]=useState<Health|''>('');
 const counts=healthCounts(projects),shown=filter?projects.filter(p=>projectHealth(p)===filter):projects,groups=projectGroups(shown);
 const kpis:[Health|'',string,number,string][]=[['','Projects',projects.length,'On OdooTec Cloud'],['healthy','Healthy',counts.healthy,'Production ready'],['deploying','Deploying',counts.deploying,'Building or updating'],['attention','Needs attention',counts.attention,'Pending, suspended or stopped']];
 return <section aria-label="Projects" className="cc-home">
  <div className="cc-home-head"><div><p className="pb-eyebrow">OdooTec Platform</p><h1>Projects</h1></div>{onCreate&&<button type="button" className="primary" onClick={onCreate}><Icon name="plus"/>New project</button>}</div>
  <div className="cc-kpis">{kpis.map(([key,label,value,detail])=><div className={'cc-kpi'+(key?' cc-kpi-'+key:'')} key={label}><span>{label}</span><strong>{value}</strong><small>{detail}</small></div>)}</div>
  <div className="cc-filters"><div role="group" aria-label="Filter projects by health" className="pb-chips">{kpis.map(([key,label,count])=><button type="button" key={label} aria-pressed={filter===key} className={'pb-chip'+(key?' pb-chip-'+key:'')} onClick={()=>setFilter(key)}>{key&&<span aria-hidden="true" className="pb-dot"/>}{key?label:'All'}<span className="pb-count">{count}</span></button>)}</div>
   <span className="pb-spacer"/><input className="search" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/>
   <button className="refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh projects"><Icon name="refresh"/><span className="pb-hide-sm">{refreshing?'Refreshing…':'Refresh'}</span></button></div>
  {shown.length>0&&<><div className="cc-table-wrap"><table className="cc-table"><caption className="sr-only">Projects{filter?' filtered by '+filter:''}</caption><thead><tr><th scope="col">Project</th><th scope="col">Status</th><th scope="col">Odoo</th><th scope="col">Environments</th><th scope="col">Last deployment</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
   <tbody>{groups.own.map(p=><Row key={p.name} project={p} demo={demo} navigate={navigate}/>)}</tbody>
   {groups.users.length>0&&<tbody className="cc-group"><tr><th scope="rowgroup" colSpan={6}>Projects by GitHub users <small>({groups.users.length})</small></th></tr>{groups.users.map(p=><Row key={p.name} project={p} demo={demo} navigate={navigate}/>)}</tbody>}</table></div>
   <ul className="cc-cards" aria-label="Projects">{groups.own.map(p=><Card key={p.name} project={p} demo={demo} navigate={navigate}/>)}</ul>
   {groups.users.length>0&&<><h2 className="rd-group-title cc-cards-title">Projects by GitHub users <small>({groups.users.length})</small></h2><ul className="cc-cards" aria-label="Projects by GitHub users">{groups.users.map(p=><Card key={p.name} project={p} demo={demo} navigate={navigate}/>)}</ul></>}</>}
  {!shown.length&&<p className="empty">{query?'No projects match your search.':filter?'No projects in this group.':'No projects yet.'}{(query||filter)&&<> <button className="link" onClick={()=>{setQuery('');setFilter('');}}>Show all projects</button></>}</p>}
  {catalog.creator&&<p className="cc-allowance"><Icon name="users"/><span><strong>Project creator:</strong> {catalog.creator.used} of {catalog.creator.maxProjects} projects used. {creatorNote(catalog.creator)}</span></p>}
  <p className="refresh-note">Updates every 15 seconds.</p>
 </section>;
}
