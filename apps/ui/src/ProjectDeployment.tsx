import {useEffect,useRef} from 'react';
import {buildStatus,environmentBuilds,parseBuilds} from './branch-history';
import type {Project} from './projects';
import {useRemote} from './useRemote';

interface Props {
 name:string;
 project?:Project;
 demo:boolean;
 onReady:()=>void;
 onReturn:()=>void;
 onBuilds:()=>void;
}

export function ProjectDeployment({name,project,demo,onReady,onReturn,onBuilds}:Props){
 const heading=useRef<HTMLHeadingElement>(null);
 const builds=useRemote('/api/project-builds?'+new URLSearchParams({project:name}),parseBuilds,5000,demo,'',Boolean(project),15000);
 const build=environmentBuilds(builds.data??[],project?.branch||'PRD','Production',name)[0];
 const status=build&&buildStatus(build);
 const stopped=Boolean(status?.failed||build?.phase==='superseded');
 const ready=Boolean(project?.ready&&!project.provisioning&&!project.building&&!status?.active&&!stopped);
 useEffect(()=>heading.current?.focus(),[]);
 useEffect(()=>{if(ready)onReady();},[ready,onReady]);

 const label=stopped?'Deployment needs attention'
  :status?.active?status.label
  :build?.phase==='succeeded'||ready?'Confirming deployment readiness…'
  :project&&!project.provisioning?'Waiting for the Production build…'
  :'Preparing the project…';

 return <section className="project-deployment" aria-labelledby="project-deployment-title">
  <h1 id="project-deployment-title" ref={heading} tabIndex={-1}>Deploying {project?.displayName||name}</h1>
  <div className="project-deployment-status" role="status">
   {!stopped&&<span className="history-loading-spinner" aria-hidden="true"/>}
   <strong>{label}</strong>
  </div>
  {build?.message&&<p className="status project-deployment-message">{build.message}</p>}
  {builds.error&&<p className="status">Build status is temporarily unavailable. Retrying automatically.</p>}
  {!stopped&&<p>The project will open automatically when Production is ready.</p>}
  <div className="project-deployment-actions">
   <button className="link" onClick={onReturn}>Return to Projects</button>
   {project&&<button className="link" onClick={onBuilds}>View builds</button>}
  </div>
 </section>;
}
