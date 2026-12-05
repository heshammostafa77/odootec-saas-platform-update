// Project grants bind immutable GitHub user IDs, never a search string or OAuth token.
export function grants(data={}) {
  const list=JSON.parse(data.collaborators||'[]');
  if(!Array.isArray(list)||list.length>100||list.some(g=>!Number.isSafeInteger(g.id)||g.id<=0||!['admin','developer'].includes(g.role)||typeof g.login!=='string'))throw Error('Invalid project access configuration.');
  return list;
}
// owner: a predicate over the session (preferred: compares the immutable GitHub id), or a login string (legacy).
export function projectRole(session,owner,data){
  if(!session)return null;
  if(typeof owner==='function'?owner(session):session.login?.toLowerCase()===owner.toLowerCase())return 'admin';
  if(!Number.isSafeInteger(session.id))return null;
  return grants(data).find(g=>g.id===session.id)?.role||null;
}
export function stagingAccess(data,branch,stages){return Boolean(branch&&stages(data).some(s=>s.configured&&s.branch===branch));}
export function developerRequest(path,method,branch,data,stages){
  if(method!=='GET')return false;
  // Audit Logs: a Developer sees only their own entries (filtered by the route).
  if(path==='/api/project-audit')return true;
  if(['/api/project-builds','/api/project-branches'].includes(path))return !branch||stagingAccess(data,branch,stages);
  return ['/api/project-commits','/api/project-monitor','/api/project-logs','/api/project-status','/api/project-mails','/github/connect'].includes(path)&&stagingAccess(data,branch,stages);
}
export function publicProfile(user){
  if(user.type!=='User'||!Number.isSafeInteger(user.id)||user.id<=0||! /^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?$/i.test(user.login||''))throw Error('Choose a GitHub user account.');
  return {id:user.id,login:user.login,name:typeof user.name==='string'?user.name.slice(0,100):'',avatar:user.avatar_url?.startsWith('https://avatars.githubusercontent.com/')?user.avatar_url:null,url:'https://github.com/'+user.login};
}
export function developerCatalog(parent,staging){
  // Build this allowlist explicitly: future Production fields must not leak by default.
  return {name:parent.name,displayName:parent.displayName,repository:parent.repository,role:'developer',
    odooVersion:parent.odooVersion,odooEdition:parent.odooEdition,branch:staging[0]?.branch||'',staging,
    ready:staging.some(s=>s.ready),connect:false,canDelete:false,canDeleteBranches:false,canForkStaging:false,
    canShell:false,canMonitor:false,host:'',revision:'',message:'',httpWorkers:null};
}
