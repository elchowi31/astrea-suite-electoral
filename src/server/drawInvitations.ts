import {createCipheriv,createDecipheriv,createHmac,randomBytes} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import {isDrawEntry,type Entry} from '../lib/rewardMap.js';
import type {NativeDraw} from '../lib/communityDraws.js';
import type {DrawStorage} from './communityStore.js';

export function invitationKey(){
  const value=process.env.DRAW_INVITATION_KEY;
  if(!value||!/^[a-f0-9]{64}$/.test(value))throw new AgentError('No se pudo habilitar la invitación. Inténtalo más tarde.',503);
  return Buffer.from(value,'hex');
}
const scope=(d:NativeDraw)=>d.tenantId+'/'+d.id+'/';
export const proofHash=(d:NativeDraw,purpose:string,value:string)=>createHmac('sha256',invitationKey())
  .update(scope(d)+purpose+'/'+value).digest('hex');
const invalid=()=>new AgentError('Invitación no válida. Revisa el enlace o continúa sin invitación.',422);
const isId=(id:unknown):id is string=>typeof id==='string'&&/^[a-zA-Z0-9_-]{1,220}$/.test(id);

export async function leaderOf(db:DrawStorage,draw:NativeDraw,id:unknown){
  if(!isId(id))return '';
  const data=(await db.get('lideres/'+id))?.data;
  return data?.tenantId===draw.tenantId&&data.id===id?id:'';
}
// El enlace permite invitar sin publicar nombres ni identificadores de campaña.
export function leaderToken(draw:NativeDraw,leaderId:string){
  const iv=randomBytes(12);
  const cipher=createCipheriv('aes-256-gcm',invitationKey(),iv);
  cipher.setAAD(Buffer.from('lider/'+scope(draw)));
  return 'l'+Buffer.concat([iv,cipher.update(leaderId,'utf8'),cipher.final(),cipher.getAuthTag()]).toString('base64url');
}
export function decodeLeader(draw:NativeDraw,token:string){
  const key=invitationKey();
  try{
    if(!/^l[\w-]{39,340}$/.test(token))throw invalid();
    const bytes=Buffer.from(token.slice(1),'base64url');
    const cipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
    cipher.setAAD(Buffer.from('lider/'+scope(draw)));
    cipher.setAuthTag(bytes.subarray(-16));
    const id=Buffer.concat([cipher.update(bytes.subarray(12,-16)),cipher.final()]).toString();
    if(!isId(id))throw invalid();
    return id;
  }catch{throw invalid();}
}
export function personalToken(draw:NativeDraw,id:string){
  const ticket=draw.ticketNumbers?.[id];
  if(!ticket)throw invalid();
  return 'p'+String(ticket).padStart(4,'0')+proofHash(draw,'invitar',id+'/'+ticket).slice(0,32);
}
export async function invitationFor(db:DrawStorage,draw:NativeDraw,token:unknown,entryId:string){
  if(!token)return {};
  if(typeof token!=='string')throw invalid();
  if(token.startsWith('l')){
    decodeLeader(draw,token);
    // Solo el participante conserva el enlace original dentro de su comprobante.
    return {originProof:proofHash(draw,'origen',entryId+'/'+token)};
  }
  if(!/^p\d{4}[a-f0-9]{32}$/.test(token))throw invalid();
  const ticket=Number(token.slice(1,5));
  const inviter=Object.keys(draw.ticketNumbers||{}).find(k=>draw.ticketNumbers![k]===ticket);
  if(!inviter||inviter===entryId||personalToken(draw,inviter)!==token)throw invalid();
  const entry=(await db.get('sorteos_bienestar/'+draw.id+'/participantes/'+inviter))?.data as Entry|undefined;
  if(!entry||!isDrawEntry(entry,draw))throw invalid();
  return {ticket};
}

export async function intakeLeader(db:DrawStorage,draw:NativeDraw,profile:Record<string,any>){
  const auditId=profile.intakeAuditId;
  if(!isId(auditId))return '';
  const log=(await db.get('auditoria/'+auditId))?.data;
  if(!log||log.tenantId!==draw.tenantId||log.entityId!==profile.uid||log.entity!=='usuarios'||
    log.action!=='create'||log.createdAt!==profile.createdAt)return '';
  return leaderOf(db,draw,log.intakeLeaderId);
}
