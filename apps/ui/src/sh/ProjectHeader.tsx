import type {ReactNode} from 'react';
import {idleDate,type Project} from '../projects';
import {environmentStage,initial,repositoryPath,stagingStage,type Stage} from '../pb/pipeline';
import {ProjectOwner} from '../redesign-parts';
import {Avatar,ButtonLink,Card,StatusDot,cn} from './ui';

export type HeaderTab={label:string;current:boolean;label2?:string;href:string;onClick:(event:React.MouseEvent<HTMLAnchorElement>)=>void};

function Tile({label,stage,value}:{label:string;stage?:Stage|null;value?:ReactNode}){
 return <div className="tw:min-w-0 tw:rounded-lg tw:bg-muted tw:px-3 tw:py-2"><dt className="tw:text-[11px] tw:font-medium tw:uppercase tw:tracking-widest tw:text-muted-foreground">{label}</dt>
  <dd className="tw:m-0 tw:mt-0.5 tw:flex tw:items-center tw:gap-1.5 tw:truncate tw:text-sm tw:font-semibold">{stage?<><StatusDot tone={stage.tone} busy={stage.busy}/>{stage.label}</>:value}</dd></div>;
}

// Project page header in the shadcn/ui design: back link, identity, summary tiles and the tab row.
export function ProjectHeader({project,backHref,onBack,tabs}:{project:Project;backHref:string;onBack?:(event:React.MouseEvent<HTMLAnchorElement>)=>void;tabs:HeaderTab[]}){
 const staging=stagingStage(project);
 return <Card className="tw:p-5">
  <a className="tw:text-xs tw:text-muted-foreground" href={backHref} onClick={onBack}>‹ {project.saasManaged?'SaaS Subscriptions':'Projects'}</a>
  <div className="tw:mt-3 tw:flex tw:flex-wrap tw:items-center tw:justify-between tw:gap-3">
   <div className="tw:flex tw:min-w-0 tw:items-center tw:gap-4"><Avatar>{initial(project.displayName)}</Avatar>
    <div className="tw:min-w-0"><h1 className="tw:m-0 tw:truncate tw:text-2xl tw:font-semibold tw:tracking-tight">{project.displayName}</h1>
     <p className="tw:m-0 tw:text-sm tw:text-muted-foreground">{repositoryPath(project.repository)} · Odoo {project.odooVersion} {project.odooEdition} · OdooTec Cloud</p></div></div>
   {project.repository&&<ButtonLink variant="outline" href={project.repository} target="_blank" rel="noopener noreferrer">GitHub ↗</ButtonLink>}
  </div>
  <dl aria-label="Project summary" className="tw:my-5 tw:grid tw:grid-cols-2 tw:gap-3 tw:md:grid-cols-3 tw:lg:grid-cols-5">
   <Tile label="Production" stage={environmentStage(project)}/>
   <Tile label="Staging" stage={staging} value={staging?undefined:'Not created'}/>
   <Tile label="Odoo" value={project.odooVersion+' '+project.odooEdition}/>
   {project.host&&<Tile label="Address" value={<a className="tw:truncate tw:font-mono tw:text-xs" href={'https://'+project.host} target="_blank" rel="noopener noreferrer">{project.host}</a>}/>}
   {project.expiresAt&&<Tile label={project.trial?'Trial ends':'Subscription ends'} value={idleDate(project.expiresAt)}/>}
   {(project.createdBy||project.trial)&&<Tile label={project.createdBy?'Created by':'Plan'} value={<ProjectOwner project={project} compact/>}/>}
  </dl>
  <nav aria-label="Project navigation" className="tw:flex tw:gap-1 tw:overflow-x-auto tw:border-b tw:border-border">
   {tabs.map(t=><a key={t.label} href={t.href} onClick={t.onClick} aria-label={t.label2} aria-current={t.current?'page':undefined}
    className={cn('tw:-mb-px tw:whitespace-nowrap tw:border-b-2 tw:px-3 tw:py-2 tw:text-sm tw:no-underline',t.current?'tw:border-primary tw:font-semibold tw:text-primary':'tw:border-transparent tw:text-muted-foreground hover:tw:text-foreground')}>{t.label}</a>)}
  </nav>
 </Card>;
}
