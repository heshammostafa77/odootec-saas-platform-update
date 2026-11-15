import {object} from './branch-history.ts';
export interface Availability {percent:number|null;coverage:number}
export interface ServiceStatus {group:string;name:string;detail:string;online:boolean|null;history:Availability[]}
export interface StatusData {project:string;operational:boolean;services:ServiceStatus[];averages:Availability[];updatedAt:string;method:string}
const text=(value:unknown)=>typeof value==='string'?value:'';
function window(value:unknown):Availability{const v=object(value),coverage=typeof v.coverage==='number'&&Number.isFinite(v.coverage)&&v.coverage>=0&&v.coverage<=1?v.coverage:0;return {coverage,percent:coverage>=0.95&&typeof v.percent==='number'&&Number.isFinite(v.percent)&&v.percent>=0&&v.percent<=100?v.percent:null};}
function windows(value:unknown){if(!Array.isArray(value)||value.length!==3)throw Error('Availability history is unavailable.');return value.map(window);}
export function parseStatus(value:unknown):StatusData{const data=object(value);if(!Array.isArray(data.services)||!data.services.length)throw Error('Service status is unavailable.');const services=data.services.map(value=>{const s=object(value);return {group:text(s.group),name:text(s.name),detail:text(s.detail),online:typeof s.online==='boolean'?s.online:null,history:windows(s.history)};});const updatedAt=text(data.updatedAt);return {project:text(data.project),services,operational:data.operational===true&&services.every(s=>s.online===true),averages:windows(data.averages),updatedAt:Number.isFinite(Date.parse(updatedAt))?updatedAt:'',method:text(data.method)};}
export const percent=(value:Availability)=>value.percent===null?'—':value.percent.toFixed(value.percent===100?0:2)+'%';
export const serviceState=(online:boolean|null)=>online===true?'Online':online===false?'Offline':'Unknown';
