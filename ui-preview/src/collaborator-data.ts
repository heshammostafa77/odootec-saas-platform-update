export interface Collaborator {id:number;login:string;name:string;avatar:string|null;url:string;role:'admin'|'developer'}
export interface AccessList {owner:string;version:string;collaborators:Collaborator[]}
export function profile(value:unknown):Collaborator{
 const p=value as Record<string,unknown>;
 if(!p||!Number.isSafeInteger(p.id)||Number(p.id)<=0||typeof p.login!=='string'||!/^[a-z\d-]{1,39}$/i.test(p.login))throw Error('Invalid GitHub account response.');
 return {id:Number(p.id),login:p.login,name:typeof p.name==='string'?p.name:'',avatar:typeof p.avatar==='string'&&p.avatar.startsWith('https://avatars.githubusercontent.com/')?p.avatar:null,url:'https://github.com/'+p.login,role:p.role==='admin'?'admin':'developer'};
}
export function parseAccess(value:unknown):AccessList{const p=value as Record<string,unknown>;if(!p||typeof p.owner!=='string'||typeof p.version!=='string'||!Array.isArray(p.collaborators))throw Error('Invalid collaborator list.');return {owner:p.owner,version:p.version,collaborators:p.collaborators.map(profile)};}
export async function accessRequest(project:string,method:string,body?:unknown){
 let r;try{r=await fetch('/api/project-collaborators?'+new URLSearchParams({project}),{method,credentials:'same-origin',headers:{'Content-Type':'application/json','X-HMLAB-Project':'1'},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(15000)});}catch{throw Error('Could not confirm the change. Reload collaborators before trying again.');}
 const data=await r.json();if(!r.ok)throw Error(data.error||'Could not update collaborators.');return parseAccess(data);
}
