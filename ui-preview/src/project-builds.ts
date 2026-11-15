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
