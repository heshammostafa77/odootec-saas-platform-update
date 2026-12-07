import type {Catalog} from './projects';

export interface RepositoryOption {id?:string;name:string;host:string;branch:string;project?:string;projectName?:string;reason:string}
// accounts/connect: the creator's own GitHub account and organizations (customer repositories).
export interface RepositoryCatalog {repositories:RepositoryOption[];baseDomain:string;installationUrl:string|null;accounts?:string[];connect?:boolean}
export interface ProjectDraft {mode:'existing'|'new';newName:string;repository:RepositoryOption|null;code:string;releaseId:string;account?:string;projectName?:string}
export type Fetcher=(input:string,init?:RequestInit)=>Promise<Response>;
const record=(x:unknown):Record<string,unknown>=>{if(!x||typeof x!=='object'||Array.isArray(x))throw Error('The portal returned an unexpected response. Please refresh.');return x as Record<string,unknown>;};
const string=(x:unknown)=>typeof x==='string'?x:'';
export const validProjectName=(name:string)=>/^[a-z0-9](?:[a-z0-9-]{0,28}[a-z0-9])?$/.test(name);
// Subscription codes are SUB- and 24 hex digits; case and surrounding spaces are forgiven.
export const validSubscriptionCode=(code:string)=>/^SUB-[A-F0-9]{24}$/.test(code.trim().toUpperCase());
export const validHost=(host:string)=>host.length<=253&&host.includes('.')&&host.split('.').every(label=>/^[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?$/.test(label));
export function installationLink(value:unknown):string|null{
 try{const u=new URL(string(value));return u.protocol==='https:'&&u.hostname==='github.com'&&!u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&/^\/(?:settings|organizations\/[\w.-]+\/settings)\/installations\/\d+$/.test(u.pathname)?u.href:null;}catch{return null;}
}
export function parseRepositories(value:unknown):RepositoryCatalog{
 const data=record(value),baseDomain=string(data.baseDomain);
 if(!Array.isArray(data.repositories)||!validHost(baseDomain))throw Error('The repository list is unavailable. Please refresh.');
 const accounts=Array.isArray(data.accounts)?data.accounts.filter((a):a is string=>typeof a==='string'&&/^[a-zA-Z\d](?:[a-zA-Z\d-]{0,37}[a-zA-Z\d])?$/.test(a)):[];
 return {baseDomain,accounts,connect:data.connect===true,installationUrl:installationLink(data.installationUrl),repositories:data.repositories.map(value=>{
  const r=record(value),id=string(r.id),name=string(r.name),host=string(r.host),branch=string(r.branch),reason=string(r.reason);
  if(!/^\d+$/.test(id)||!/^[a-zA-Z0-9][\w.-]*\/[\w.-]+$/.test(name)||['.','..'].includes(name.split('/')[1])||(!reason&&!validHost(host))||!branch)throw Error('The repository list contains an invalid entry. Please refresh.');
  const projectName=string(r.projectName);
  return {id,name,host,branch,reason,...(validProjectName(projectName)&&{projectName})};
 })};
}
export function pilotRepositories(catalog:Catalog):RepositoryOption[]{return catalog.projects.filter(p=>!p.repository).map(p=>({name:catalog.user+'/'+p.name,host:p.host,branch:p.branch,project:p.name,reason:''}));}
export function mergeRepositories(pilots:RepositoryOption[],remote:RepositoryOption[]):RepositoryOption[]{const names=new Set(pilots.map(p=>p.name.toLowerCase()));return [...pilots,...remote.filter(r=>!names.has(r.name.toLowerCase()))];}
// Every new project needs a subscription code, from a new or an existing repository. Only a
// pilot that is already configured on the platform connects without one.
export const requiresSubscription=(draft:ProjectDraft)=>draft.mode==='new'||!draft.repository?.project;
// Self-service: a project creator with a free trial left may create a new repository without a code.
export const trialAvailable=(draft:ProjectDraft,catalog:Catalog)=>{const t=!catalog.createEnabled?catalog.creator?.trial:null;return Boolean(t&&(draft.mode==='new'||catalog.creator?.github)&&t.used<t.maxProjects);};
export const isTrial=(draft:ProjectDraft,catalog:Catalog)=>trialAvailable(draft,catalog)&&!draft.code.trim();
// A creator whose projects live in their own GitHub account (Odoo.sh model).
export const customerGithub=(catalog:Catalog)=>!catalog.createEnabled&&catalog.creator?.github?catalog.creator.github:null;
// The owner's repositories on one of the accounts it works in (github.packageAccounts); all when no account is chosen.
// A release with accounts is offered only when the project's repository is on one of them.
export const releaseForAccount=(release:{accounts?:string[]},account:string)=>!release.accounts||release.accounts.some(a=>a.toLowerCase()===account.toLowerCase());
export function repositoriesOnAccount(list:RepositoryOption[],account:string){
 return account?list.filter(repo=>repo.name.toLowerCase().startsWith(account.toLowerCase()+'/')):list;
}
export function deploymentRequest(draft:ProjectDraft,catalog:Catalog):{url:string;init:RequestInit;expectedProject:string}{
 if(!catalog.user)throw Error('Sign in with GitHub before creating a project.');
 const isNew=draft.mode==='new',repo=draft.repository;
 const creator=!catalog.createEnabled&&catalog.creator;
 const customer=customerGithub(catalog);
 if(customer&&!customer.connected)throw Error('Connect your GitHub account first.');
 if(creator&&!customer&&!isNew)throw Error('Project creators can create new repositories only.');
 if(customer&&isNew&&!/^[a-zA-Z\d](?:[a-zA-Z\d-]{0,37}[a-zA-Z\d])?$/.test(draft.account||''))throw Error('Choose the GitHub account for the new repository.');
 if(isNew&&(!(catalog.createEnabled||creator)||!validProjectName(draft.newName)))throw Error('Use up to 30 lowercase letters, numbers or hyphens. Start and end with a letter or number.');
 if(!isNew&&(!repo||repo.reason))throw Error('Choose an eligible repository.');
 if(!isNew&&!repo?.project&&(!(catalog.createEnabled||customer)||!/^\d+$/.test(repo?.id||'')))throw Error('Project creation is unavailable for this account.');
 // A customer repository keeps its GitHub name (underscores, capitals); its project name is derived and editable.
 const customerName=customer&&!isNew&&!repo!.project&&repo!.projectName?(draft.projectName??repo!.projectName):'';
 if(customerName&&!validProjectName(customerName))throw Error('Use a project name of up to 30 lowercase letters, numbers or hyphens. Start and end with a letter or number.');
 const expectedProject=isNew?draft.newName:customerName||repo!.project||repo!.name.split('/').pop()!.toLowerCase();
 if(!validProjectName(expectedProject))throw Error('Choose a supported project name.');
 const trial=isTrial(draft,catalog),needsCode=requiresSubscription(draft)&&!trial,code=draft.code.trim().toUpperCase();
 if(needsCode&&!validSubscriptionCode(code))throw Error('Enter a valid subscription code: SUB- followed by 24 characters, 0–9 or A–F.');
 if(trial&&!catalog.creator?.trial?.releases.includes(draft.releaseId))throw Error('Free trials offer the listed Odoo editions only. Enter a subscription code for others.');
 if(needsCode&&!catalog.odooReleases.some(r=>r.id===draft.releaseId))throw Error('Choose an available Odoo version and edition.');
 const query=new URLSearchParams(isNew?{newRepository:draft.newName,...((customer||draft.account)&&{account:draft.account!})}:repo!.project?{project:repo!.project}:{repository:repo!.id!,name:repo!.name,...(customerName&&{projectName:customerName})});
 return {expectedProject,url:'/api/projects?'+query,init:{method:'POST',credentials:'same-origin',headers:{'X-HMLAB-Project':'1','Content-Type':'application/json',Accept:'application/json'},...(trial?{body:JSON.stringify({releaseId:draft.releaseId})}:needsCode?{body:JSON.stringify({code,releaseId:draft.releaseId})}:{})}};
}
export async function readJson(response:Response):Promise<unknown>{
 if(!response.headers.get('content-type')?.includes('application/json'))throw Error('The portal returned an unexpected response. Please refresh.');
 let result:unknown;try{result=await response.json();}catch{throw Error('The portal returned an unexpected response. Please refresh.');}
 if(!response.ok){const data=record(result);throw Error(string(data.error)||'The portal could not complete the request.');}return result;
}
const uncertain='The portal could not confirm deployment. Check Projects for progress before retrying with the same repository name and subscription code.';
export async function submitProject(draft:ProjectDraft,catalog:Catalog,fetcher:Fetcher=fetch):Promise<string>{
 const request=deploymentRequest(draft,catalog);
 let response:Response;
 try{response=await fetcher(request.url,request.init);}catch{return reconcile();}
 let result:unknown;try{result=await response.json();}catch{return reconcile();}
 let data:Record<string,unknown>;try{data=record(result);}catch{return reconcile();}
 if(!response.ok)throw Error(string(data.error)||'Project deployment could not be confirmed.');
 if(data.project===request.expectedProject||draft.repository?.project===request.expectedProject&&typeof data.repository==='string')return request.expectedProject;
 return reconcile();
 async function reconcile(){
  // A lost response may follow a successful reservation. Never retry POST automatically.
  try{const r=await fetcher('/api/projects',{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'}});const data=record(await readJson(r));if(Array.isArray(data.projects)&&data.projects.some(value=>{const p=record(value);return p.name===request.expectedProject&&typeof p.repository==='string'&&!p.provisioning;}))return request.expectedProject;}catch{/* Leave uncertain operations for explicit review. */}
  throw Error(uncertain);
 }
}
