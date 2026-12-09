import {useEffect,useState} from 'react';
import type {Catalog,Project} from '../projects';
import {creatorNote,idleDate,projectGroups} from '../projects';
import {Icon} from '../console/ui';
import {previewHref} from '../branch-history';
import {localClick,type Navigate} from '../Workspace';
import {GithubWarning,ProjectOwner} from '../redesign-parts';
import {environmentStage,healthCounts,initial,projectHealth,repositoryPath,type Health,type Stage} from '../pb/pipeline';

// Split Detail (ui-sd): a mail-client style Projects home. The left pane lists every project as a
// compact row (own projects first, then Projects by GitHub users); the right pane shows the selected
// project's environments, last deployment and facts, with Open and GitHub. Phones stack the panes.
// Phones (Design C): a tap on a project opens it straight away and the detail pane is not shown.
const phoneQuery='(max-width: 640px)';
function usePhone(){
 const [phone,setPhone]=useState(()=>typeof matchMedia==='function'&&matchMedia(phoneQuery).matches);
 useEffect(()=>{if(typeof matchMedia!=='function')return;const m=matchMedia(phoneQuery),on=()=>setPhone(m.matches);on();m.addEventListener('change',on);return()=>m.removeEventListener('change',on);},[]);
 return phone;
}
function Dot({stage}:{stage:Stage}){return <span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>;}
function Row({project,selected,onSelect}:{project:Project;selected:boolean;onSelect:()=>void}){
 const stage=environmentStage(project);
 return <li><button type="button" className="sd-row" aria-pressed={selected} onClick={onSelect}>
  <span className="pb-avatar" aria-hidden="true">{initial(project.displayName)}</span>
  <span className="sd-row-text"><strong>{project.displayName}</strong><small>Odoo {project.odooVersion} {project.odooEdition}{project.createdBy?' · '+project.createdBy:''}</small></span>
  <span className="sd-row-state"><Dot stage={stage}/><span>{stage.label}</span></span>
  <span className="sd-row-chips" aria-hidden="true"><i>PRD</i>{project.staging.length>0&&<i>STG {project.staging.length}</i>}<i>DEV</i></span>
 </button></li>;
}
function Environment({kind,name,stage,detail}:{kind:string;name:string;stage:Stage;detail?:string}){
 return <li className={'sd-env sd-env-'+kind.toLowerCase()}><span className="sd-env-kind">{kind}</span><strong>{name}</strong><span className="sd-env-state"><Dot stage={stage}/>{stage.label}</span>{detail&&<small>{detail}</small>}</li>;
}
function Detail({project,demo,navigate}:{project:Project;demo:boolean;navigate:Navigate}){
 const open=previewHref(project.name,'',1,demo),production=environmentStage(project),message=project.message?project.message.split('\n')[0]:'';
 return <article className="sd-detail" aria-label={project.displayName}>
  <header className="sd-detail-head"><span className="pb-avatar sd-big" aria-hidden="true">{initial(project.displayName)}</span>
   <div><p className="pb-eyebrow">Project</p><h2>{project.displayName}</h2><p className="sd-repo">{repositoryPath(project.repository)||'No repository yet'}</p><ProjectOwner project={project}/></div>
   <span className="pb-spacer"/>
   <div className="sd-detail-actions">{project.repository&&<a className="pb-button" href={project.repository} target="_blank" rel="noopener noreferrer">GitHub ↗</a>}<a className="primary sd-open" href={open} onClick={event=>localClick(event,()=>navigate(project.name))}>Open project <Icon name="arrow"/></a></div></header>
  <GithubWarning project={project}/>
  <section aria-labelledby="sd-env-title"><h3 id="sd-env-title">Environments</h3><ul className="sd-envs">
   <Environment kind="Production" name={project.branch} stage={production} detail={project.host||undefined}/>
   {project.staging.map(s=><Environment key={s.name} kind="Staging" name={s.branch} stage={environmentStage(s)} detail={s.host||undefined}/>)}
   {!project.staging.length&&<li className="sd-env sd-env-empty"><span className="sd-env-kind">Staging</span><strong>Not created</strong><small>Fork Production from the project to test changes.</small></li>}
   <Environment kind="Development" name="Every other branch" stage={{label:'Checked on push',tone:'mute',busy:false}}/>
  </ul></section>
  <section aria-labelledby="sd-last-title"><h3 id="sd-last-title">Last deployment</h3>{message?<p className="sd-last"><code>{project.revision.slice(0,8)}</code>{message}</p>:<p className="sd-last sd-muted">No deployment yet.</p>}</section>
  <dl className="sd-facts">
   <div><dt>Odoo</dt><dd>{project.odooVersion} {project.odooEdition}</dd></div>
   <div><dt>Location</dt><dd>OdooTec Cloud</dd></div>
   <div><dt>Staging</dt><dd>{project.staging.length||'None'}</dd></div>
   {project.expiresAt&&<div><dt>{project.trial?'Trial ends':'Subscription ends'}</dt><dd>{idleDate(project.expiresAt)}</dd></div>}
  </dl>
 </article>;
}
export function SplitHome({catalog,projects,query,setQuery,refreshing,onRefresh,onCreate,demo,navigate}:{catalog:Catalog;projects:Project[];query:string;setQuery:(value:string)=>void;refreshing:boolean;onRefresh:()=>void;onCreate:(()=>void)|null;demo:boolean;navigate:Navigate}){
 const [filter,setFilter]=useState<Health|''>(''),[picked,setPicked]=useState(''),phone=usePhone();
 const counts=healthCounts(projects),shown=filter?projects.filter(p=>projectHealth(p)===filter):projects,groups=projectGroups(shown);
 const ordered=[...groups.own,...groups.users],selected=ordered.find(p=>p.name===picked)||ordered[0];
 const tabs:[Health|'',string,number][]=[['','All',projects.length],['healthy','Ready',counts.healthy],['deploying','Deploying',counts.deploying],['attention','Attention',counts.attention]];
 return <section aria-label="Projects" className="sd-home">
  <div className="sd-list">
   <div className="sd-list-head"><h1>Projects</h1><button className="refresh icon-only" onClick={onRefresh} disabled={refreshing} aria-label={refreshing?'Refreshing projects':'Refresh projects'} title="Refresh"><Icon name="refresh"/></button>{onCreate&&<button type="button" className="primary" onClick={onCreate}><Icon name="plus"/>New</button>}</div>
   <input className="search" type="search" placeholder="Search projects" aria-label="Search projects" value={query} onChange={e=>setQuery(e.target.value)}/>
   <div role="group" aria-label="Filter projects by health" className="sd-tabs">{tabs.map(([key,label,count])=><button type="button" key={label} aria-pressed={filter===key} onClick={()=>setFilter(key)}>{label} <span>{count}</span></button>)}</div>
   {groups.own.length>0&&<ul className="sd-rows" aria-label="Your projects">{groups.own.map(p=><Row key={p.name} project={p} selected={p===selected} onSelect={()=>phone?navigate(p.name):setPicked(p.name)}/>)}</ul>}
   {groups.users.length>0&&<><h2 className="sd-rows-title">Projects by GitHub users <small>({groups.users.length})</small></h2><ul className="sd-rows" aria-label="Projects by GitHub users">{groups.users.map(p=><Row key={p.name} project={p} selected={p===selected} onSelect={()=>phone?navigate(p.name):setPicked(p.name)}/>)}</ul></>}
   {!shown.length&&<p className="empty">{query?'No projects match your search.':filter?'No projects in this group.':'No projects yet.'}{(query||filter)&&<> <button className="link" onClick={()=>{setQuery('');setFilter('');}}>Show all projects</button></>}</p>}
   {catalog.creator&&<p className="sd-allowance"><Icon name="users"/><span><strong>{catalog.creator.used} of {catalog.creator.maxProjects}</strong> projects used. {creatorNote(catalog.creator)}</span></p>}
   <p className="refresh-note">Updates every 15 seconds.</p>
  </div>
  {phone?null:selected?<Detail key={selected.name} project={selected} demo={demo} navigate={navigate}/>:<div className="sd-detail sd-placeholder">{onCreate?<><p>Deploy your first Odoo project.</p><button type="button" className="primary" onClick={onCreate}><Icon name="plus"/>New project</button></>:<p>Select a project to see its environments.</p>}</div>}
 </section>;
}
