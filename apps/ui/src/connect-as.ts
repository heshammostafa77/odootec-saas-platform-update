import {object} from './branch-history.ts';
// Connect as (Odoo.sh style): open Odoo signed in as one of the environment's users.
export interface ConnectUser {id:number;login:string;name:string;share:boolean;admin:boolean}
export interface ConnectUsers {supported:boolean;users:ConnectUser[];limited:boolean}
export const connectUsersUrl=(project:string,branch:string)=>'/api/project-connect-users?'+new URLSearchParams({project,branch});
export function parseConnectUsers(value:unknown):ConnectUsers{
  const d=object(value);
  if(typeof d.supported!=='boolean'||!Array.isArray(d.users))throw Error('Odoo users are unavailable.');
  return {supported:d.supported,limited:d.limited===true,users:d.users.flatMap(item=>{
    const u=item as Record<string,unknown>;
    if(!u||!Number.isSafeInteger(u.id)||Number(u.id)<1||typeof u.login!=='string'||!u.login)return [];
    return [{id:Number(u.id),login:u.login,name:typeof u.name==='string'&&u.name?u.name:u.login,share:u.share===true,admin:u.admin===true}];
  })};
}
// Only the portal's own Connect page signs tickets; any other link (an old direct host) gets no menu.
export const canConnectAs=(href:string|null)=>Boolean(href&&href.startsWith('/github/connect?'));
export const connectAsHref=(href:string,user:ConnectUser)=>href+'&'+new URLSearchParams({as:String(user.id)});
export function filterConnectUsers(users:ConnectUser[],query:string){
  const q=query.trim().toLocaleLowerCase();
  return q?users.filter(u=>u.name.toLocaleLowerCase().includes(q)||u.login.toLocaleLowerCase().includes(q)):users;
}
