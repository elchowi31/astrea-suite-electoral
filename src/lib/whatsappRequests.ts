import type {ResourceRequest} from './operations.js';
import {testPhrase} from './whatsappVerification.js';
export const trialResources=['Transporte de pasajeros','Alimentación','Publicidad y medios'] as const;
export const trialWords=['transporte','comida','publicidad'] as const;
export type RequestStatus=ResourceRequest['status'];
export type RequestProgress={id:string;resource:string;sent:RequestStatus[];delivered:RequestStatus[]};
export type TrialProgress={phase:'waiting'|'review'|'saved';requests:RequestProgress[]};
export const trialPhrase=(id:string)=>testPhrase(id)+' transporte comida publicidad';
export function trialCommand(text:string,id:string,phase:TrialProgress['phase'],sameChat:boolean){
 const value=text.trim().replace(/\s+/g,' ').toLowerCase();
 if(!/^wa-test-[a-f0-9]{32}$/.test(id))return;
 if(phase==='waiting'&&(value===trialPhrase(id).toLowerCase()||value===testPhrase(id).toLowerCase()))return 'review';
 if(!sameChat)return;
 if(phase==='review'&&/^(confirmar|confirmo|sí, confirmo|si, confirmo)$/.test(value))return 'confirm';
 if(phase==='review'&&value==='cancelar')return 'cancel';
}
export function validTrialRequest(r:ResourceRequest,uid:string,tenantId:string,eventId:string,trialId:string){
 return r.whatsappTestId===trialId&&/^wa-test-[a-f0-9]{32}$/.test(trialId)&&r.tenantId===tenantId&&r.createdBy===uid&&r.eventId===eventId&&
  r.id.startsWith('agent-'+uid+'-')&&/^[a-f0-9]{64}$/.test(r.id.slice(('agent-'+uid+'-').length))&&
  trialResources.some(v=>v===r.resource)&&r.quantity===1&&r.unitCost===0&&r.amount===0&&!r.reservedPassengers&&!r.arrivedPassengers&&!r.expenseId&&r.description.startsWith('PRUEBA · ');
}
export function verifiedTrialProgress(value:any,uid:string):TrialProgress|undefined{
 if(!value||!['waiting','review','saved'].includes(value.phase)||!Array.isArray(value.requests)||value.requests.length>3)return;
 const ids=new Set<string>();
 for(const r of value.requests){
  if(typeof r?.id!=='string'||!r.id.startsWith('agent-'+uid+'-')||!/^[a-f0-9]{64}$/.test(r.id.slice(('agent-'+uid+'-').length))||ids.has(r.id)||!trialResources.includes(r.resource))return;
  if(![r.sent,r.delivered].every(s=>Array.isArray(s)&&s.length<=4&&s.every(v=>['Pendiente','Aprobada','Rechazada','Entregada'].includes(v))))return;
  ids.add(r.id);
 }
 return value;
}
