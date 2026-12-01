import type {Build} from './branch-history';
import {terminalPhases} from './branch-history.ts';
import type {Fetcher} from './create-project';
export type BuildEnvironment='production'|'staging'|'development';
export function buildEnvironment(build:Build,project:string):BuildEnvironment{return ['production','staging','development'].includes(build.environmentType)?build.environmentType as BuildEnvironment:build.development?'development':build.environment===project?'production':'staging';}
export function filterBuilds(builds:Build[],project:string,environment:'all'|BuildEnvironment,query:string){const term=query.trim().toLocaleLowerCase();return builds.filter(b=>(environment==='all'||buildEnvironment(b,project)===environment)&&[b.branch,b.sha,b.commitMessage,b.message,b.author].some(value=>value.toLocaleLowerCase().includes(term)));}
export function buildElapsed(build:Build,now=Date.now()){const start=Date.parse(build.createdAt),end=terminalPhases.has(build.phase)?Date.parse(build.updatedAt):now;if(!Number.isFinite(start)||!Number.isFinite(end))return '—';const seconds=Math.max(0,Math.floor((end-start)/1000));return Math.floor(seconds/60)+'m '+seconds%60+'s';}
export class RetryUncertain extends Error{}
export async function retryChecks(build:Build,fetcher:Fetcher=fetch):Promise<string>{
 if((build.phase!=='failed'&&!(build.development&&build.phase==='skipped'))||!/^build-[a-f0-9]{32}$/.test(build.id))throw Error('Only failed checks can be retried; wait for an active rollout or recovery.');
 let response:Response,data:unknown;
 try{response=await fetcher('/api/project-builds?'+new URLSearchParams({retry:build.id}),{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json'}});data=await response.json();}catch{throw new RetryUncertain('Retry could not be confirmed. Check the newest builds before retrying.');}
 if(!response.ok)throw Error(data&&typeof data==='object'&&'error' in data&&typeof data.error==='string'?data.error:'Could not retry checks.');
 if(!data||typeof data!=='object'||!('build' in data)||typeof data.build!=='string'||!/^build-[a-f0-9]{32}$/.test(data.build))throw new RetryUncertain('Retry could not be confirmed. Check the newest builds before retrying.');
 return data.build;
}
// Odoo.sh "Rebuild": only the newest Development or Staging build of a branch, once nothing runs for it.
export function rebuildable(build:Build,builds:Build[],project:string){
 const type=buildEnvironment(build,project);
 if(type==='production'||!terminalPhases.has(build.phase)||!/^build-[a-f0-9]{32}$/.test(build.id))return false;
 const same=builds.filter(b=>b.environment===build.environment&&b.branch===build.branch&&Boolean(b.development)===Boolean(build.development));
 return !same.some(b=>!terminalPhases.has(b.phase))&&same.every(b=>b.id===build.id||b.createdAt<build.createdAt);
}
export async function rebuildBuild(build:Build,fetcher:Fetcher=fetch):Promise<string>{
 if(!/^build-[a-f0-9]{32}$/.test(build.id))throw Error('This build cannot be rebuilt.');
 let response:Response,data:unknown;
 try{response=await fetcher('/api/project-builds?'+new URLSearchParams({rebuild:build.id}),{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json'}});data=await response.json();}catch{throw new RetryUncertain('Rebuild could not be confirmed. Check the newest builds before trying again.');}
 if(!response.ok)throw Error(data&&typeof data==='object'&&'error' in data&&typeof data.error==='string'?data.error:'Could not rebuild.');
 if(!data||typeof data!=='object'||!('build' in data)||typeof data.build!=='string'||!/^build-[a-f0-9]{32}$/.test(data.build))throw new RetryUncertain('Rebuild could not be confirmed. Check the newest builds before trying again.');
 return data.build;
}

// Cancel: only before a build changes its environment (queued, copying Production for Staging, or isolated checks).
export const cancellable=(build:Build)=>['queued','copying','checking'].includes(build.phase)&&/^build-[a-f0-9]{32}$/.test(build.id);
export async function cancelBuild(build:Build,fetcher:Fetcher=fetch):Promise<void>{
 if(!cancellable(build))throw Error('This build can no longer be cancelled.');
 let response:Response,data:unknown;
 try{response=await fetcher('/api/project-builds?'+new URLSearchParams({cancel:build.id}),{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1',Accept:'application/json'}});data=await response.json();}catch{throw new RetryUncertain('Cancel could not be confirmed. Refresh the builds to see whether it stopped.');}
 if(!response.ok)throw Error(data&&typeof data==='object'&&'error' in data&&typeof data.error==='string'?data.error:'Could not cancel the build.');
 if(!data||typeof data!=='object'||!('build' in data)||(data as {build:unknown}).build!==build.id)throw new RetryUncertain('Cancel could not be confirmed. Refresh the builds to see whether it stopped.');
}

// Rebuild with fresh data replaces a Staging database: the confirmation says exactly what happens.
export function freshDataWarning(staging:string,production:string){
  return {title:'Rebuild '+staging+' with fresh data?',
    body:'This replaces the current database of Staging '+staging+' with a fresh, neutralized copy of Production ('+production+
      '), then rebuilds this commit on it. Records, attachments and settings changed in '+staging+' since its last copy are lost. '+
      'A rollback snapshot of the current Staging database is kept, and Production is not changed.',
    confirm:'Replace '+staging+' data and rebuild'};
}
