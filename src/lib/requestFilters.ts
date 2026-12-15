import type {ResourceRequest,OperationalEvent} from './operations.js';
import {requestReference} from './requestReference.js';
export type RequestFilters={resource?:string;municipality?:string;leaderId?:string;status?:string;eventId?:string;place?:string;from?:string;to?:string;search?:string};
const normalized=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'');
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});
export function colombiaRequestDay(value:string){const date=new Date(value);if(!Number.isFinite(date.getTime()))return '';const p=Object.fromEntries(formatter.formatToParts(date).map(v=>[v.type,v.value]));return `${p.year}-${p.month}-${p.day}`;}
export function filterRequests(rows:ResourceRequest[],tenantId:string,f:RequestFilters,leaders:{id:string;fullName:string;tenantId:string}[]=[],events:OperationalEvent[]=[]){
 const names=new Map(leaders.filter(l=>l.tenantId===tenantId).map(l=>[l.id,l.fullName]));
 const eventMap=new Map(events.filter(e=>e.tenantId===tenantId).map(e=>[e.id,e]));
 return rows.filter(r=>{
  if(r.tenantId!==tenantId||f.resource&&r.resource!==f.resource||f.municipality&&r.municipality!==f.municipality||f.leaderId&&r.leaderId!==f.leaderId||f.status&&r.status!==f.status||f.eventId&&r.eventId!==f.eventId)return false;
  const day=colombiaRequestDay(r.createdAt);if((f.from||f.to)&&(!day||f.from&&day<f.from||f.to&&day>f.to))return false;
  const location=[r.municipality,r.description,r.notes,eventMap.get(r.eventId)?.destination||''].join(' ');
  if(f.place&&!normalized(location).includes(normalized(f.place)))return false;
  return !f.search||normalized([r.id,requestReference(r.id),r.description,r.notes,r.resource,r.municipality,names.get(r.leaderId)||'',eventMap.get(r.eventId)?.name||''].join(' ')).includes(normalized(f.search));
 }).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
}
