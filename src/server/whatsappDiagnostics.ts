import {decodeFields,encodeFields} from './requestAgent.js';
import {AgentError} from '../lib/requestAgent.js';
import {dailyQuotaMessage} from '../lib/whatsappQuota.js';
import {writeCheckpoint} from './firestoreCheckpoint.js';
import type {VerificationStep} from '../lib/whatsappVerification.js';

export type DiagnosticStage='starting'|'pairing'|'paired'|'connected'|'heartbeat'|'received'|'ignored'|'prepared'|'replied'|'saved'|'duplicate'|'pending_reply'|'stopped';
export type DiagnosticDetails={requests?:import('../lib/whatsappRequests.js').TrialProgress;detail?:string;senderHint?:string;text?:string;reply?:string;requestId?:string;queued?:number;recoveredHandled?:number;conversationHint?:string;responseMs?:number;processingMs?:number;testStep?:VerificationStep;testMessageId?:string;testComplete?:boolean};
/** An operator-visible trace, scoped to the authenticated owner and organization.
 * It never stores credentials, encryption keys, full phone numbers or history sync. */
export function createWhatsappDiagnostics(options:{base:string;token:string;uid:string;config:{tenantId:string;eventId:string;phone:string};session:{id:string};fetcher?:typeof fetch}){
 const request=options.fetcher||fetch,path=`usuarios/${options.uid}/whatsapp_activity/${options.config.tenantId}`;
 const headers={Authorization:`Bearer ${options.token}`,'Content-Type':'application/json'};
 let revision='',record:Record<string,any>|undefined,work=Promise.resolve();
 const clean=(s:string|undefined,max:number)=>(s||'').replace(/[\u0000-\u001f]/g,' ').slice(0,max);
 async function save(entries:{stage:DiagnosticStage;details:DiagnosticDetails}[]){
  if(!record){
   const got=await request(`${options.base}/${path}`,{headers,signal:AbortSignal.timeout(10000)});
   if(!got.ok&&got.status!==404)throw Error('Diagnostic read failed');
   const doc=got.ok?await got.json():null;revision=doc?.updateTime||'';
   const previous=doc?decodeFields(doc.fields):undefined;
   record=previous?.sessionId===options.session.id?previous:{tenantId:options.config.tenantId,eventId:options.config.eventId,sessionId:options.session.id,receiverHint:options.config.phone.slice(-4),received:0,replied:0,saved:0,ignored:0,history:[],createdAt:new Date().toISOString()};
  }
  delete record.lastText;delete record.lastReply;
  for(const {stage,details} of entries){
  if(details.requests){
   record.requests=structuredClone(details.requests);
   if(details.requests.phase==='saved')record.saved=new Set(details.requests.requests.map(r=>r.id)).size;
  }
  // Only the digest used as the Firestore receipt ID. No chat address, test phrase or session key.
  if(details.testStep&&details.testMessageId&&/^[a-f0-9]{64}$/.test(details.testMessageId)){
   record.testStep=details.testStep;
   record.testMessageId=details.testMessageId;
  }
  if(stage==='stopped'&&details.testComplete&&record.testMessageId)record.testComplete=true;
  record.history=(record.history||[]).map(({text,reply,...entry}:Record<string,unknown>)=>entry);
  const at=new Date().toISOString();
  if(stage==='heartbeat'){record.lastHeartbeatAt=at;}else{
   record.stage=stage;record.detail=clean(details.detail,300);
   if(['received','replied','saved','ignored'].includes(stage)&&(stage!=='saved'||details.requestId!==record.lastRequestId))record[stage]=(Number(record[stage])||0)+1;
   if(stage==='connected')record.lastHeartbeatAt=at;
   if(stage==='received'){record.lastReceivedAt=at;record.lastTextLength=details.text?.length||0;record.lastSenderHint=clean(details.senderHint,20).replace(/\D/g,'').slice(-4);record.lastConversationHint=clean(details.conversationHint,12);}
   if(stage==='replied'){record.lastRepliedAt=at;record.lastReplyLength=details.reply?.length||0;if(Number.isFinite(details.responseMs))record.lastResponseMs=Math.max(0,details.responseMs!);if(Number.isFinite(details.processingMs))record.lastProcessingMs=Math.max(0,details.processingMs!);}
   if(stage==='saved')record.lastRequestId=clean(details.requestId,160);
   if(details.queued!==undefined)record.queued=details.queued;
   if(details.recoveredHandled!==undefined)record.recoveredHandled=details.recoveredHandled;
   record.history=[...(record.history||[]),{at,stage,detail:clean(details.detail,300),senderHint:clean(details.senderHint,20).replace(/\D/g,'').slice(-4),conversationHint:clean(details.conversationHint,12),...(Number.isFinite(details.responseMs)?{responseMs:Math.max(0,details.responseMs!)}:{}),...(details.text?{textLength:details.text.length}:{}),...(details.reply?{replyLength:details.reply.length}:{})}].slice(-30);
  }
  record.updatedAt=at;
  }
  record.expiresAt=new Date(Date.now()+30*86400000);
  const saved=await writeCheckpoint({base:options.base,path,headers,request,revision,fields:encodeFields(record),timeout:10000});
  if(saved.dailyLimit){record=undefined;throw new AgentError(dailyQuotaMessage,507);}
  if(!saved.ok||!saved.updateTime){record=undefined;throw Error('Diagnostic write failed');}
  revision=saved.updateTime;
 }
 // Preserve the stage order but persist bursts as one versioned document.
 const queue:{stage:DiagnosticStage;details:DiagnosticDetails}[]=[];
 let scheduled:Promise<void>|undefined;
 return {
  record(stage:DiagnosticStage,details:DiagnosticDetails={}){
   queue.push({stage,details:{...details,...(details.requests?{requests:structuredClone(details.requests)}:{})}});
   if(!scheduled){
    scheduled=work.then(async()=>{
     scheduled=undefined;
     await save(queue.splice(0));
    });
    work=scheduled.catch(()=>{});
   }
   return scheduled;
  },
  flush:()=>work,
 };
}
