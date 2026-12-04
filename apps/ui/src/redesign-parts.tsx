import type {ReactNode} from 'react';
import {idleDate,projectGroups,type Project} from './projects';
import {environmentStage,stagingStage,type Stage} from './pb/pipeline';
import {Icon} from './console/ui';

// Shared by the redesign homes: the project facts the classic Projects page shows that the first
// redesign builds left out (who created a project, Trial, a disconnected GitHub creator) and the
// split between the signed-in user's projects and projects created by other GitHub users.
export function ProjectOwner({project,compact=false}:{project:Project;compact?:boolean}){
 if(!project.createdBy&&!project.trial)return null;
 return <span className={'rd-owner'+(compact?' rd-compact':'')}>{project.createdBy&&<>{compact?'':'Created by '}<a href={'https://github.com/'+project.createdBy} target="_blank" rel="noopener noreferrer">{project.createdBy}</a></>}{project.trial&&<span className="rd-trial">Trial</span>}</span>;
}
export function GithubWarning({project}:{project:Project}){
 if(!project.githubDisconnected)return null;
 return <p className="rd-github-warning" role="note"><Icon name="alert"/>{project.githubReconnect
  ?<><span>GitHub disconnected. Pushes won't deploy until you reconnect.</span><a className="rd-github-reconnect" href="/github/connect-repositories">Reconnect GitHub</a></>
  :<span>GitHub disconnected. {project.createdBy?project.createdBy+' must':'Its creator must'} reconnect GitHub from Projects.</span>}</p>;
}
// Renders the user's own projects, then "Projects by GitHub users" when the administrator sees any.
export function ProjectSections({projects,render,title=(label,count)=><h2 className="rd-group-title">{label} <small>({count})</small></h2>}:{projects:Project[];render:(list:Project[],group:'own'|'users')=>ReactNode;title?:(label:string,count:number)=>ReactNode}){
 const {own,users}=projectGroups(projects);
 return <>{render(own,'own')}{users.length>0&&<>{title('Projects by GitHub users',users.length)}{render(users,'users')}</>}</>;
}

function SummaryItem({label,stage,value}:{label:string;stage?:Stage|null;value?:ReactNode}){
 return <div className="rd-summary-item"><dt>{label}</dt><dd>{stage?<><span aria-hidden="true" className={'pb-dot pb-'+stage.tone+(stage.busy?' pb-busy':'')}/>{stage.label}</>:value}</dd></div>;
}
// Split Detail and Launchpad project pages: the project's state at a glance, above its tabs.
export function ProjectSummary({project}:{project:Project}){
 const staging=stagingStage(project);
 return <dl className="rd-summary" aria-label="Project summary">
  <SummaryItem label="Production" stage={environmentStage(project)}/>
  <SummaryItem label="Staging" stage={staging} value={staging?undefined:'Not created'}/>
  <SummaryItem label="Odoo" value={project.odooVersion+' '+project.odooEdition}/>
  {project.host&&<SummaryItem label="Address" value={<a href={'https://'+project.host} target="_blank" rel="noopener noreferrer">{project.host}</a>}/>}
  {project.expiresAt&&<SummaryItem label={project.trial?'Trial ends':'Subscription ends'} value={idleDate(project.expiresAt)}/>}
  {(project.createdBy||project.trial)&&<SummaryItem label={project.createdBy?'Created by':'Plan'} value={<ProjectOwner project={project} compact/>}/>}
 </dl>;
}
