import {createHash} from 'node:crypto';
import {AgentError,parseMessage} from '../lib/requestAgent.js';
import type {ResourceRequest} from '../lib/operations.js';
import {requestReference} from '../lib/requestReference.js';
import {trialCommand,trialResources,trialWords,validTrialRequest,type RequestProgress,type RequestStatus,type TrialProgress} from '../lib/whatsappRequests.js';
import {createAgentBackend,decodeFields} from './requestAgent.js';
import type {PilotConfig} from './whatsappPilotCore.js';
import type {InboxItem} from './whatsappSessionStore.js';

type Track=RequestProgress&{jid:string;ids:Partial<Record<RequestStatus,string>>;done?:boolean};
export type RequestDeliveryState={chat?:string;phase:TrialProgress['phase'];tracks:Track[];cursor?:number;reviewMessage?:string;confirmation?:string};
export const newDeliveryState=():RequestDeliveryState=>({phase:'waiting',tracks:[]});
const digest=(s:string)=>createHash('sha256').update(s).digest('hex');
export function snapshotRequests(state:RequestDeliveryState):TrialProgress{
 return {phase:state.phase,requests:state.tracks.map(({id,resource,sent,delivered})=>({id,resource,sent:[...sent],delivered:[...delivered]}))};
}
export function acceptsTest(state:RequestDeliveryState,item:Pick<InboxItem,'jid'|'text'>,test:string){
 return trialCommand(item.text,test,state.phase,state.chat===item.jid);
}
export function registerRequest(state:RequestDeliveryState,id:string,resource:string,jid:string){
 const existing=state.tracks.find(r=>r.id===id);
 if(existing&&existing.jid!==jid)throw new AgentError('El chat de la solicitud cambió.',409);
 if(!existing)state.tracks.push({id,resource,jid,sent:[],delivered:[],ids:{}});
}
export function recordAcknowledgement(state:RequestDeliveryState,id:string){
 let updated=false;
 for(const track of state.tracks){
  for(const status of Object.keys(track.ids) as RequestStatus[]){
   if(track.ids[status]!==id||track.delivered.includes(status))continue;
   track.delivered.push(status);updated=true;
  }
 }
 return updated;
}
export function nextStatus(record:ResourceRequest,track:Track):RequestStatus|undefined{
 const history=record.whatsappUpdates;
 if(!Array.isArray(history)||history[0]!=='Pendiente'||history.length>3||history.at(-1)!==record.status)return;
 if(history[1]&&!['Aprobada','Rechazada'].includes(history[1]))return;
 if(history.length===3&&(history[1]!=='Aprobada'||!['Entregada','Rechazada'].includes(history[2])))return;
 if(track.sent.some((v,i)=>v!==history[i]))return;
 return history[track.sent.length];
}
type Options={projectId:string;databaseId:string;token:string;uid:string;config:PilotConfig;base:string;fetcher?:typeof fetch;origin?:string};
export async function readTrackedRequest(opts:Options,id:string){
 if(!id.startsWith('agent-'+opts.uid+'-')||!/^[a-f0-9]{64}$/.test(id.slice(('agent-'+opts.uid+'-').length)))return;
 const res=await (opts.fetcher||fetch)(opts.base+'/solicitudes_recursos/'+encodeURIComponent(id),{
  headers:{Authorization:'Bearer '+opts.token},redirect:'error',signal:AbortSignal.timeout(8500)
 });
 if(res.status===404)return;
 if(!res.ok)throw new AgentError('No se pudo consultar el estado de la solicitud.',res.status);
 const record=decodeFields((await res.json()).fields) as ResourceRequest;
 const {config:c,uid}=opts;
 if(record.id!==id||record.createdBy!==uid||record.tenantId!==c.tenantId||record.leaderId!==c.leaderId||record.eventId!==c.eventId||record.whatsappTestId!==c.requestTestId)return;
 if(c.requestTestId&&!validTrialRequest(record,uid,c.tenantId,c.eventId,c.requestTestId))return;
 return record;
}

// Only the verified incoming private chat is used as the destination, never a number from a form.
export async function requestTrial(opts:Options,state:RequestDeliveryState,item:InboxItem){
 const {config:c,uid}=opts;
 const run=c.requestTestId!;
 const action=acceptsTest(state,item,run);
 if(action==='review'){
  state.chat=item.jid;state.phase='review';state.reviewMessage=item.messageId;
  return {reply:'PRUEBA de Astrea · Revise las tres solicitudes para '+c.municipality+'.\n1 transporte de pasajero\n1 ración de comida\n1 servicio de publicidad\nValor total $0. Sin viajes, compras ni entregas.\nPara guardarlas en Firestore y recibir avisos de estado, responda CONFIRMAR. Para salir, responda CANCELAR.'};
 }
 if(action==='cancel'){state.phase='waiting';delete state.chat;delete state.reviewMessage;return {reply:'Prueba cancelada. No se registraron solicitudes.'};}
 if(action!=='confirm'||!state.reviewMessage||(state.confirmation&&state.confirmation!==item.messageId))throw new AgentError('Esta confirmación no corresponde a la prueba activa.',409);
 state.confirmation=item.messageId;
 const backend=createAgentBackend({...opts,tenantId:c.tenantId,leaderIds:[c.leaderId],eventIds:[c.eventId],whatsappTestId:run,notifyWhatsapp:true,requestNotes:'PRUEBA · WhatsApp · Sin desembolso, reserva ni entrega. Validación de cambios de estado.'});
 const rows=await Promise.all(trialResources.map(async (resource,index)=>{
  const conversationId=digest([run,state.reviewMessage,index].join(':'));
  const turn={conversationId,action:'message' as const,revision:0,messageId:digest(state.reviewMessage+':'+index)};
  const name=trialWords[index];
  const draft=parseMessage('1 '+name,{},{uid,tenantId:c.tenantId,events:[],leaders:[]});
  if(draft.resource!==resource||draft.quantity!==1)throw new AgentError('El catálogo de recursos cambió.');
  const prepared=await backend.turn({...turn,action:'edit',patch:{...draft,description:'PRUEBA · '+name+' · Sin gasto',leaderId:c.leaderId,eventId:c.eventId,municipality:c.municipality,unitCost:0,direction:'Ida'}});
  if(!prepared.verified||!['review','submitted'].includes(prepared.conversation.status))throw new AgentError('No se pudo verificar el resumen de la solicitud.');
  const saved=await backend.turn({...turn,revision:1,messageId:digest(item.messageId+':'+index),text:item.text});
  const id='agent-'+uid+'-'+conversationId;
  if(!saved.verified||saved.conversation.status!=='submitted'||saved.conversation.requestId!==id)throw new AgentError('No se confirmó el registro de la prueba.',503);
  const request=await readTrackedRequest(opts,id);
  if(!request||request.resource!==resource)throw new AgentError('No se comprobó la solicitud en Firestore.',503);
  return {id,resource};
 }));
 for(const row of rows)registerRequest(state,row.id,row.resource,item.jid);
 state.phase='saved';
 return {reply:'PRUEBA · Astrea guardó las tres solicitudes en Firestore.\nEstado Pendiente · $0\n'+rows.map(r=>r.resource+' · '+requestReference(r.id)).join('\n')+'\nRecibirá los cambios en este chat. Sin asignaciones ni gastos.'};
}
export function notificationText(list:Track[],status:RequestStatus,test:boolean){
 return (test?'PRUEBA · ':'')+'Astrea · '+(list.length===1?'Cambio de estado':'Cambios de estado')+'\n'+list.map(row=>row.resource+' · '+requestReference(row.id)+' · '+status).join('\n')+(test?'\n'+(status==='Rechazada'?'Cierre de prueba. ':'')+'Sin asignación ni gasto.':'');
}
export function createStatusPoller(opts:Options,state:RequestDeliveryState,io:{
 active:()=>boolean;check:()=>Promise<void>;save:()=>Promise<void>;publish:()=>void;
 send:(jid:string,text:string,id:string)=>Promise<void>;newId:()=>string;
}){
 let last=0;
 return async()=>{
  if(!io.active()||Date.now()-last<7000)return;
  last=Date.now();
  const active=state.tracks.filter(r=>r.sent.length&&!r.done);
  if(!active.length)return;
  const cursor=(state.cursor||0)%active.length;
  const selected=active.slice(cursor).concat(active.slice(0,cursor)).slice(0,12);
  state.cursor=(cursor+selected.length)%active.length;
  const pending=new Map<string,{status:RequestStatus;list:Track[]}>();
  const rows=await Promise.all(selected.map(row=>readTrackedRequest(opts,row.id)));
  for(const [i,row] of selected.entries()){
   const record=rows[i];
   if(!record||record.resource!==row.resource)continue;
   const status=nextStatus(record,row);
   if(!status)continue;
   const key=JSON.stringify([row.jid,status,row.ids[status]||'',opts.config.requestTestId?'trial':row.id]);
   const batch=pending.get(key)||{status,list:[]};batch.list.push(row);pending.set(key,batch);
  }
  for(const {status,list} of pending.values()){
   if(!io.active())return;
   await io.check();
   const id=list[0].ids[status]||io.newId();
   for(const row of list)row.ids[status]=id;
   await io.save();
   if(!io.active())return;
   if(!list.every(row=>row.delivered.includes(status)))await io.send(list[0].jid,notificationText(list,status,!!opts.config.requestTestId),id);
   for(const row of list){row.sent.push(status);if(status==='Rechazada'||status==='Entregada')row.done=true;}
   await io.save();io.publish();
  }
 };
}
