import {whatsappLeader} from './whatsappLeader.js';
import {whatsappCreated,whatsappRequestIds} from '../lib/whatsappIntake.js';
import {astreaReplies,guidance,multipleRequests} from '../lib/astreaWhatsappPrompt.js';
import {requestReference} from '../lib/requestReference.js';
import {createHash,randomUUID} from 'node:crypto';
import {AgentError,requestCreatedReply,requestClosedReply,type AgentDraft} from '../lib/requestAgent.js';
import {canonicalSender} from '../../integrations/claude-kit/astrea-adapter.js';
import {createAgentBackend,decodeFields,encodeFields} from './requestAgent.js';
import {dailyQuotaMessage} from '../lib/whatsappQuota.js';
import {writeCheckpoint} from './firestoreCheckpoint.js';

export const PILOT_SECONDS=240;
export type PilotConfig={phone:string;tenantId:string;leaderId:string;eventId:string;municipality:string;verificationId?:string;requestTestId?:string;resumeTrialIds?:string[]};
export function validatePilotConfig(body:Record<string,unknown>):PilotConfig{
 const phone=String(body.phone||'').replace(/[+\s()-]/g,'');
 if(!/^\d{8,15}$/.test(phone))throw new AgentError('Incluya el indicativo del país y el número de WhatsApp.');
 const result:PilotConfig={phone,tenantId:String(body.tenantId||''),leaderId:String(body.leaderId||''),eventId:String(body.eventId||''),municipality:String(body.municipality||'').trim()};
 if(body.requestTestId!==undefined){
  if(body.verificationId!==undefined||typeof body.requestTestId!=='string'||!/^wa-test-[a-f0-9]{32}$/.test(body.requestTestId))throw new AgentError('La prueba de solicitudes no es válida.');
  result.requestTestId=body.requestTestId;
 }
 if(body.resumeTrialIds!==undefined){
  const ids=body.resumeTrialIds;
  if(!result.requestTestId||!Array.isArray(ids)||ids.length!==3||new Set(ids).size!==3||
    ids.some(id=>typeof id!=='string'||!/^agent-[\w-]{1,128}-[a-f0-9]{64}$/.test(id)))throw new AgentError('Seleccione las tres solicitudes aprobadas de la misma prueba.');
  result.resumeTrialIds=ids.slice();
 }
 if(body.verificationId!==undefined){
  if(typeof body.verificationId!=='string'||!/^wa-test-[a-f0-9]{32}$/.test(body.verificationId))throw new AgentError('La prueba no tiene un identificador válido.');
  result.verificationId=body.verificationId;
 }
 for(const k of ['tenantId','leaderId','eventId'] as const)if(!/^[\w-]{1,120}$/.test(result[k]))throw new AgentError('Seleccione organización, responsable y jornada de recepción.');
 if(!result.municipality||result.municipality.length>120)throw new AgentError('Revise el municipio de recepción.');
 return result;
}
export type PilotContent={conversation?:string|null;extendedTextMessage?:{text?:string|null;contextInfo?:{stanzaId?:string|null}|null}|null;ephemeralMessage?:{message?:PilotContent|null}|null;audioMessage?:unknown;imageMessage?:unknown;videoMessage?:unknown;documentMessage?:unknown;stickerMessage?:unknown;locationMessage?:unknown;contactMessage?:unknown;contactsArrayMessage?:unknown};
export type PilotMessage={key:{id?:string|null;fromMe?:boolean|null;remoteJid?:string|null;remoteJidAlt?:string|null;senderPn?:string|null};messageTimestamp?:unknown;message?:PilotContent|null};
export type IncomingReason='own_or_missing_id'|'not_private'|'before_session'|'invalid_timestamp'|'unsupported_content'|'unresolved_sender';
export function inspectPilotText(message:PilotMessage,startedAt:number,strictCutoff=false,allowPrivateId=false){
 if(message.key.fromMe||!message.key.id)return {incoming:null,reason:'own_or_missing_id' as IncomingReason};
 const jid=message.key.remoteJid||'';
 if(!jid.endsWith('@s.whatsapp.net')&&!jid.endsWith('@lid'))return {incoming:null,reason:'not_private' as IncomingReason};
 const timestamp=Number(message.messageTimestamp),cutoff=strictCutoff?Math.ceil(startedAt/1000)*1000:startedAt-2000;
 if(!Number.isFinite(timestamp)||timestamp*1000>Date.now()+60000)return {incoming:null,reason:'invalid_timestamp' as IncomingReason};
 if(timestamp*1000<cutoff)return {incoming:null,reason:'before_session' as IncomingReason};
 let content=message.message;for(let i=0;i<5&&content?.ephemeralMessage;i++)content=content.ephemeralMessage.message;
 const originalText=(content?.conversation||content?.extendedTextMessage?.text||'').trim();
 const media=!!content&&['audioMessage','imageMessage','videoMessage','documentMessage','stickerMessage','locationMessage','contactMessage','contactsArrayMessage'].some(key=>(content as any)[key]);
 if(!originalText&&!media)return {incoming:null,reason:'unsupported_content' as IncomingReason};
 const unsupportedReply=originalText.length>1500?'El mensaje supera 1500 caracteres. Envíe una versión más corta o divídalo en mensajes. Escriba «ayuda» para ver las opciones.':!originalText?'Por ahora atiendo mensajes de texto. Escriba qué necesita, por ejemplo «Transporte para 3 personas» o «Necesito 5 almuerzos». No he registrado el archivo como una solicitud.':'';
 const text=unsupportedReply?'[Contenido que requiere respuesta en texto]':originalText;
 const phone=canonicalSender(jid,message.key.senderPn)||canonicalSender(jid,message.key.remoteJidAlt)||'';
 const lid=/^(\d{1,30})(?::\d{1,5})?@lid$/.exec(jid);
 if(!phone&&(!allowPrivateId||!lid))return {incoming:null,reason:'unresolved_sender' as IncomingReason};
 // The channel identity is not a phone number and never grants an Astrea role.
 const senderKey=lid?`lid:${createHash('sha256').update(`${lid[1]}@lid`).digest('hex')}`:phone;
 const quoted=content?.extendedTextMessage?.contextInfo?.stanzaId;
 const quotedId=quoted&&quoted.length<=180?createHash('sha256').update(jid+':'+quoted).digest('hex'):undefined;
 return {incoming:{phone,senderKey,jid,text,...(quotedId?{quotedId}:{}),sourceSentAt:timestamp*1000,...(unsupportedReply?{unsupportedReply}:{}),messageId:createHash('sha256').update(`${jid}:${message.key.id}`).digest('hex')},reason:null};
}
export function incomingPilotText(message:PilotMessage,startedAt:number,strictCutoff=false){
 return inspectPilotText(message,startedAt,strictCutoff).incoming;
}
/** A private authenticated LID is sufficient to reply to its conversation.
 * The optional mapping enriches the sender, but must never block reception or
 * reinterpret LID digits, display names or text as a verified phone number. */
export async function resolvePilotText(message:PilotMessage,startedAt:number,lookup?:(jid:string)=>Promise<string|null|undefined>){
 const inspected=inspectPilotText(message,startedAt,true,true);
 if(!inspected.incoming||inspected.incoming.phone||!lookup)return inspected;
 try{
  const pn=await lookup(message.key.remoteJid!);
  if(pn&&canonicalSender(message.key.remoteJid!,pn))return inspectPilotText({...message,key:{...message.key,remoteJidAlt:pn}},startedAt,true,true);
 }catch{/* The authenticated chat remains replyable without a phone mapping. */}
 return inspected;
}
// A compare-and-set lease prevents two serverless instances pairing the same number.
// This collection is accessible only through the existing platform-admin rule.
export function pilotLease(options:{base:string;token:string;phone:string;fetcher?:typeof fetch;now?:()=>number}){
 const request=options.fetcher||fetch,now=options.now||Date.now;
 const documentPath=`whatsapp_pilot_locks/${createHash('sha256').update(options.phone).digest('hex')}`;
 const path=`${options.base}/${documentPath}`;
 let updateTime='';const owner=randomUUID();
 const headers={Authorization:`Bearer ${options.token}`,'Content-Type':'application/json'};
 return {
  owner,
  async acquire(){
   const got=await request(path,{headers,signal:AbortSignal.timeout(15000)});
   if(got.status===429)throw new AgentError('Firestore limitó temporalmente las consultas. Se reintentará sin duplicar la sesión.',429);
   if(!got.ok&&got.status!==404)throw new AgentError('No se pudo comprobar la sesión en Firestore.',503);
   const previous=got.ok?await got.json():null;
   if(previous&&Number(decodeFields(previous.fields).expiresAt)>now())throw new AgentError('Ya hay una recepción activa con este número. Deténgala o espere cinco minutos.',409);
   const saved=await writeCheckpoint({base:options.base,path:documentPath,headers,request,revision:previous?.updateTime||'',fields:encodeFields({owner,expiresAt:now()+300000,purgeAt:new Date(now()+86400000)})});
   if(saved.dailyLimit)throw new AgentError(dailyQuotaMessage,507);
   if(saved.status===429)throw new AgentError('Firestore limitó temporalmente los guardados. Se reintentará sin crear solicitudes.',429);
   if(!saved.ok||!saved.updateTime)throw new AgentError('Otra sesión inició primero o Firestore rechazó el bloqueo. No se abrió WhatsApp.',409);
   updateTime=saved.updateTime;
  },
  async release(){
   if(!updateTime)return;
   // A stale invocation cannot release a newer owner's lease.
   await writeCheckpoint({base:options.base,path:documentPath,headers,request,revision:updateTime,fields:encodeFields({owner,expiresAt:0,purgeAt:new Date(now()+86400000)}),timeout:5000});
  }
 };
}
export const WHATSAPP_HELP=astreaReplies.ayuda;
const normalizeCommand=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim().replace(/[!¡?¿.,]+$/g,'');
export function pilotIntake(options:{projectId:string;databaseId:string;token:string;uid:string;config:PilotConfig;runId:string;origin?:string;fetcher?:typeof fetch;checkActive:()=>Promise<void>;conversations?:Record<string,string>;senderPhones?:Record<string,string>;saveCursor?:()=>Promise<void>}){
 const {config}=options;const conversations=options.conversations||{};
 const identify=whatsappLeader({...options,tenantId:config.tenantId});
 return async(senderKey:string,messageId:string,text:string,verifiedPhone?:string):Promise<{reply:string;requestId:string;requestIds?:string[]}>=>{
  await options.checkActive();
  if(!/^\d{8,15}$/.test(senderKey)&&!/^lid:[a-f0-9]{64}$/.test(senderKey))throw new AgentError('Identificador de conversación no válido.');
  const suppliedPhone=/^\d{8,15}$/.test(verifiedPhone||'')?verifiedPhone!:/^\d{8,15}$/.test(senderKey)?senderKey:'';
  if(suppliedPhone&&options.senderPhones&&options.senderPhones[senderKey]!==suppliedPhone){options.senderPhones[senderKey]=suppliedPhone;await options.saveCursor?.();}
  const phone=suppliedPhone||options.senderPhones?.[senderKey]||'';
  const verifiedNumber=phone;
  const identity=await identify(verifiedNumber,messageId,text);
  if(!identity.leader)return {reply:identity.reply!,requestId:''};
  const senderLeader=identity.leader;text=identity.text||text;
  const command=normalizeCommand(text);
  const answer=guidance(command);
  if(answer)return {reply:answer,requestId:''};
  const statusQuery=/^(?:estado|mi estado|ver estado|estado de mi solicitud|como va mi solicitud|esta aprobada|ya fue aprobada|esta aprobado)$/.test(command);
  const help=/^(hola|buenas|buenos dias|buenas tardes|buenas noches|ayuda|menu|opciones|formulario)$/.test(command);
  if(help&&!conversations[senderKey]&&!(phone&&conversations[phone]))return {reply:WHATSAPP_HELP,requestId:''};
  if(/^(?:quiero (?:llenar|responder|hacer) (?:una? )?)?(encuesta|cuestionario)$/.test(command))return {reply:'Este canal dispone del formulario de solicitudes de recursos por chat. Las encuestas independientes todavía no están habilitadas aquí.\n'+WHATSAPP_HELP,requestId:''};
  const initial=createHash('sha256').update(`${options.runId}:${senderKey}`).digest('hex');
  // Keep an existing LID draft when the mapping arrives, and recover legacy
  // phone-keyed drafts when first seeing an authenticated LID/PN association.
  let conversationId=conversations[senderKey]||(phone?conversations[phone]:'')||createHash('sha256').update(`${options.runId}:${phone||senderKey}`).digest('hex');
  const saveConversation=async()=>{conversations[senderKey]=conversationId;if(phone)conversations[phone]=conversationId;await options.saveCursor?.();};
  if(conversations[senderKey]!==conversationId||(phone&&conversations[phone]!==conversationId))await saveConversation();
  const senderNote=phone?`Remitente +${phone}`:`Remitente con identificador privado de WhatsApp; teléfono no compartido. Referencia ${senderKey.slice(-12)}`;
  const backend=createAgentBackend({...options,notifyWhatsapp:true,whatsappIntake:true,senderPhone:verifiedNumber,tenantId:config.tenantId,leaderIds:[senderLeader.id],eventIds:[config.eventId],requestNotes:`WHATSAPP · ${senderNote}. Registro recibido durante una sesión autorizada por ${options.uid}. Pendiente de revisión por coordinación.`});
  const turn={conversationId,messageId,revision:0,action:'resume' as const};
  let current=await backend.turn(turn);
  if(current.conversation.revision&&current.conversation.draft.leaderId!==senderLeader.id){
   conversationId=createHash('sha256').update(initial+':leader:'+senderLeader.id).digest('hex');await saveConversation();current=await backend.turn({...turn,conversationId});
  }
  if(current.conversation.status==='submitted'&&statusQuery){
   const ids=whatsappRequestIds(current.conversation);
   const statuses=await Promise.all(ids.map((id,index)=>backend.requestStatus(id,conversationId,index)));
   return {reply:ids.map((id,index)=>statuses[index]?requestReference(id)+' · '+statuses[index]+'\n'+astreaReplies[statuses[index]!]:astreaReplies.consulta).join('\n\n'),requestId:''};
  }
  if(current.conversation.status==='submitted'&&command!=='nueva solicitud')return {reply:whatsappCreated(current.conversation,true),requestId:''};
  if(help)return {reply:WHATSAPP_HELP,requestId:''};
  if(current.conversation.status==='human'&&command!=='cancelar')return {reply:'Esta conversación está pausada para atención manual. Para reiniciar el formulario escriba «cancelar» y después «nueva solicitud». Aún no se ha enviado aviso a un coordinador.',requestId:''};
  if(statusQuery||command==='continuar')return {reply:current.reply||WHATSAPP_HELP,requestId:''};
  if(['submitted','cancelled'].includes(current.conversation.status)){
   if(command!=='nueva solicitud')return {reply:'Borrador cancelado. Escriba «nueva solicitud».',requestId:''};
   conversationId=createHash('sha256').update(`${initial}:${messageId}`).digest('hex');
   await saveConversation();
   current=await backend.turn({...turn,conversationId});
   text='hola';
  }
  if(!current.conversation.revision){
   const patch:AgentDraft={leaderId:senderLeader.id,eventId:config.eventId,municipality:config.municipality,unitCost:0,direction:'Ida'};
   current=await backend.turn({...turn,conversationId,messageId:`init-${messageId}`,action:'edit',patch});
  }
  const result=await backend.turn({...turn,conversationId,revision:current.conversation.revision,action:command==='cancelar'?'cancel':'message',text});
  return {reply:result.reply,requestId:result.conversation.requestId,...(result.conversation.status==='submitted'?{requestIds:whatsappRequestIds(result.conversation)}:{})};
 };
}

