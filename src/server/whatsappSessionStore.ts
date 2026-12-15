import {createCipheriv,createDecipheriv,createHash,randomBytes} from 'node:crypto';
import {BufferJSON,initAuthCreds,proto,type AuthenticationState} from '@whiskeysockets/baileys';
import {AgentError} from '../lib/requestAgent.js';
import {decodeFields,encodeFields} from './requestAgent.js';
import type {PilotConfig} from './whatsappPilotCore.js';
import {deflateRawSync,inflateRawSync} from 'node:zlib';
import {dailyQuotaMessage} from '../lib/whatsappQuota.js';
import {writeCheckpoint} from './firestoreCheckpoint.js';

export type TabSession={id:string;key:string;resumeId:string};
export type InboxItem={phone:string;senderKey?:string;quotedId?:string;jid:string;text:string;messageId:string;receivedAt?:number;sourceSentAt?:number;outgoingId?:string;unsupportedReply?:string;result?:{reply:string;requestId?:string;requestIds?:string[]}};
export type SessionState={requests?:import('./whatsappRequestDelivery.js').RequestDeliveryState;version:1;senderPhones?:Record<string,string>;receiptsVersion?:1;startedAt:number;resumeId?:string;creds:AuthenticationState['creds'];keys:Record<string,unknown>;conversations:Record<string,string>;inbox:InboxItem[];handled:string[];testMessageId?:string;testReplyId?:string;testSentAt?:number};
export function validateTabSession(value:unknown):TabSession{
 const v=value as TabSession;
 if(!v||!/^\w{32}$/.test(v.id)||! /^[a-f0-9]{64}$/.test(v.key)||! /^[a-f0-9]{32}$/.test(v.resumeId))throw new AgentError('Actualice la plataforma para iniciar la conexión de WhatsApp.');
 return {id:v.id,key:v.key,resumeId:v.resumeId};
}
export function sealSession(state:SessionState,key:string,aad:string){
 const plain=Buffer.from(JSON.stringify(state,BufferJSON.replacer));
 if(plain.length>650000)throw new AgentError('La sesión alcanzó su capacidad. Detenga la recepción e inicie una nueva vinculación.',422);
 // Prefix compressed payloads inside the authenticated envelope. Older JSON snapshots still open.
 const zipped=plain.length>=1024?deflateRawSync(plain,{level:3}):undefined;
 const payload=zipped&&zipped.length+1<plain.length?Buffer.concat([Buffer.of(0),zipped]):plain;
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(key,'hex'),iv);
 cipher.setAAD(Buffer.from(aad));
 return Buffer.concat([iv,cipher.update(payload),cipher.final(),cipher.getAuthTag()]).toString('base64');
}
export function openSession(ciphertext:string,key:string,aad:string):SessionState{
 try{
  const data=Buffer.from(ciphertext,'base64');
  const decipher=createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),data.subarray(0,12));
  decipher.setAAD(Buffer.from(aad));decipher.setAuthTag(data.subarray(-16));
  const payload=Buffer.concat([decipher.update(data.subarray(12,-16)),decipher.final()]);
  const plain=payload[0]===0?inflateRawSync(payload.subarray(1),{maxOutputLength:650000}):payload;
  const state=JSON.parse(plain.toString(),BufferJSON.reviver);
  if(state.version!==1||!state.creds||!state.keys||!state.conversations||!Array.isArray(state.inbox)||!Array.isArray(state.handled)||!Number.isFinite(state.startedAt))throw Error('Invalid state');
  return state;
 }catch{throw new AgentError('No se pudo recuperar esta vinculación. Inicie una nueva desde el panel.',422);}
}

// Firestore stores ciphertext only. The client keeps the random key in memory or
// its consented encrypted device vault; never in URLs or logs. AAD binds its scope.
export async function loadWhatsappSession(options:{base:string;token:string;uid:string;config:PilotConfig;session:TabSession;fetcher?:typeof fetch}){
 const request=options.fetcher||fetch;
 const binding=createHash('sha256').update(JSON.stringify([options.uid,options.session.id,options.config])).digest('hex');
 const path=`usuarios/${options.uid}/whatsapp_sessions/${options.session.id}`;
 const url=`${options.base}/${path}`;
 const headers={Authorization:`Bearer ${options.token}`,'Content-Type':'application/json'};
 const got=await request(url,{headers,signal:AbortSignal.timeout(12000)});
 if(got.status===429)throw new AgentError('Firestore limitó la consulta de la sesión. Se reintentará.',429);
 if(!got.ok&&got.status!==404)throw new AgentError('No se pudo recuperar la sesión de Firestore.',503);
 const record=got.ok?await got.json():null;
 const fields=record?decodeFields(record.fields):null;
 if(fields&&(!Number.isFinite(Date.parse(fields.expiresAt))||Date.parse(fields.expiresAt)<=Date.now()))throw new AgentError('La vinculación temporal caducó. Inicie una nueva desde el panel.',410);
 if(fields&&fields.binding!==binding)throw new AgentError('Esta vinculación pertenece a otro ámbito.',403);
 const state:SessionState=fields?openSession(fields.ciphertext,options.session.key,binding):{version:1,receiptsVersion:1,startedAt:Date.now(),creds:initAuthCreds(),keys:{},conversations:{},inbox:[],handled:[]};
 let revision=record?.updateTime||'';
 // Coalesce queued snapshots, but keep each caller's failure observable.
 // A failed promise must not permanently poison every later save.
 let writes=Promise.resolve(),requested=0,persisted=0,failedThrough=0;
 let lastFailure:unknown;
 const failure=(status:number)=>new AgentError(
  status===401||status===403?`No se pudo conservar la vinculación: Firestore rechazó el acceso (HTTP ${status}). Revise la sesión de administrador antes de reanudar.`:
  status===409?`No se pudo conservar la vinculación: otra conexión modificó la sesión. Detenga la otra recepción antes de reanudar.`:
  `No se pudo conservar la vinculación (${status?'Firestore HTTP '+status:'conexión interrumpida o tiempo de espera'}). Los guardados anteriores se conservan; puede reanudar la recepción.`,
  status===401||status===403||status===409||status===429?status:503);
 async function persistSnapshot(){
  // Reuse the exact ciphertext on a retry: it identifies this attempted commit.
  const ciphertext=sealSession(state,options.session.key,binding);
  const checkpoint=encodeFields({binding,ciphertext,updatedAt:new Date().toISOString(),expiresAt:new Date(Date.now()+7*86400000)});
  for(let attempt=0;attempt<4;attempt++){
   let status=0;
   try{
    const saved=await writeCheckpoint({base:options.base,path,headers,request,revision,fields:checkpoint,timeout:7000});
    status=saved.status;
    if(saved.dailyLimit)throw new AgentError(dailyQuotaMessage,507);
    if(saved.ok&&saved.updateTime){revision=saved.updateTime;return;}
   }catch(error){if(error instanceof AgentError)throw error;/* A response may have been lost after commit. */}
   if(status===401||status===403)throw failure(status);
   // Never adopt a different writer's revision. Only an exact, authorized
   // read-back of this ciphertext can reconcile an uncertain successful write.
   try{
    const check=await request(url,{headers,signal:AbortSignal.timeout(5000)});
    if(check.status===401||check.status===403)throw failure(check.status);
    if(check.ok){
     const document=await check.json(),latest=decodeFields(document.fields);
     if(latest.binding!==binding)throw new AgentError('Esta vinculación pertenece a otro ámbito.',403);
     if(!document.updateTime)throw failure(503);
     if(latest.ciphertext===ciphertext){revision=document.updateTime;return;}
     if(document.updateTime!==revision)throw failure(409);
    }else if(check.status===404&&revision)throw failure(409);
   }catch(error){if(error instanceof AgentError)throw error;}
   const transient=status===0||status===200||[408,429,500,502,503,504].includes(status);
   if(!transient||attempt>=(status===429?3:1))throw failure(status);
   await new Promise(resolve=>setTimeout(resolve,status===429?900*2**attempt+Math.floor(Math.random()*300):250));
  }
 }
 const save=()=>{
  const ticket=++requested;
  const pending=writes.then(async()=>{
   if(ticket<=persisted)return;
   if(ticket<=failedThrough)throw lastFailure;
   // Group bursts of credential changes without resolving a save before its commit.
   if(revision&&state.creds.me)await new Promise(resolve=>setTimeout(resolve,65));
   const snapshotGeneration=requested;
   try{await persistSnapshot();persisted=snapshotGeneration;lastFailure=undefined;}
   catch(error){lastFailure=error;failedThrough=requested;throw error;}
  });
  writes=pending.catch(()=>{});
  return pending;
 };
 const flush=async()=>{
  // Include saves enqueued while an earlier write was finishing.
  for(;;){const pending=writes;await pending;if(pending===writes)break;}
  if(lastFailure)throw lastFailure;
 };
 const auth:AuthenticationState={creds:state.creds,keys:{
  get:async(type,ids)=>Object.fromEntries(ids.map(id=>{
   let value=state.keys[`${type}:${id}`];
   if(type==='app-state-sync-key'&&value)value=proto.Message.AppStateSyncKeyData.fromObject(value as any);
   return [id,value];
  })) as any,
  set:async(data)=>{for(const [type,values] of Object.entries(data))for(const [id,value] of Object.entries(values||{})){if(value==null)delete state.keys[`${type}:${id}`];else state.keys[`${type}:${id}`]=value;}await save();}
 }};
 // Automatic rotation keeps resumeId; an explicit Start/Resume changes it.
 // Move the cutoff forward before connecting so offline messages from a manual
 // pause are excluded, without discarding previously accepted pending work.
 if(!record||state.resumeId!==options.session.resumeId){state.resumeId=options.session.resumeId;state.startedAt=Date.now();}
 // An active but quiet receiver renews retention without moving its message cutoff.
 await save();
 // Durable receipts allow an unbounded number of processed messages without
 // growing the encrypted session document or losing replay protection.
 const receiptPath=(id:string)=>`${path}/handled/${createHash('sha256').update(id).digest('hex')}`;
 const wasHandled=async(id:string)=>{
  if(state.handled.includes(id))return true;
  const result=await request(`${options.base}/${receiptPath(id)}`,{headers,signal:AbortSignal.timeout(12000)});
  if(result.status===404)return false;
  if(!result.ok)throw new AgentError('No se pudo comprobar el recibo del mensaje en Firestore.',503);
  if(decodeFields((await result.json()).fields).binding!==binding)throw new AgentError('El recibo pertenece a otra sesión.',403);
  return true;
 };
 const markHandled=async(id:string)=>{
  const saved=await writeCheckpoint({base:options.base,path:receiptPath(id),headers,request,revision:'',fields:encodeFields({binding,handledAt:new Date().toISOString(),expiresAt:new Date(Date.now()+7*86400000)})});
  if(saved.dailyLimit)throw new AgentError(dailyQuotaMessage,507);
  if(!saved.ok){
   // A replay after a lost response is safe only with a verified durable receipt.
   const check=await request(`${options.base}/${receiptPath(id)}`,{headers,signal:AbortSignal.timeout(12000)});
   if(!check.ok||decodeFields((await check.json()).fields).binding!==binding)throw new AgentError('No se pudo confirmar el recibo del mensaje.',503);
  }
  state.handled=[...state.handled.filter(value=>value!==id),id].slice(-500);
 };
 // Upgrade earlier sessions before their in-document receipt cache is trimmed.
 if(!state.receiptsVersion){
  const legacy=[...state.handled];
  for(let index=0;index<legacy.length;index+=20)await Promise.all(legacy.slice(index,index+20).map(markHandled));
  state.receiptsVersion=1;await save();
 }
 return {state,auth,save,wasHandled,markHandled,flush};
}
