import {dailyWriteLimit} from '../lib/whatsappQuota.js';
import {Buffer} from 'node:buffer';
import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment,type GoogleFederationEnvironment} from './googleFederation.js';
import {decodeFields,encodeFields} from './requestAgent.js';
import {privateJournal} from './drawQueueBlob.js';
import {allocateTickets} from './drawTickets.js';
import {drawPhoneKey} from './drawPhone.js';
import {continuedDraw,type Draw} from '../lib/rewardMap.js';
import {drawPurposes,isDrawKind,type DrawKind,type DrawResults} from '../lib/sorteappContract.js';
import type {RewardDelivery} from '../lib/rewardDelivery.js';

type IntegrationEnvironment={enabled:true;secret:string;federation:GoogleFederationEnvironment;tenantIds:Set<string>};
type EntryCreatedEvent={schemaVersion:1;eventId:string;eventType:'draw.entry.created';occurredAt:string;draw:{id:string;tenantId:string;title:string;prize:string;kind:DrawKind;paid:false;entryPrice:0;currency:'COP';startsAt?:string;endsAt?:string};entry:{id:string;name:string;email?:string;phone?:string;registeredAt:string;delivery?:RewardDelivery};consent:{accepted:true;purpose:typeof drawPurposes[DrawKind];policyVersion:string;acceptedAt:string}};
type EntryDeletedEvent={schemaVersion:1;eventId:string;eventType:'draw.entry.deleted';occurredAt:string;draw:{id:string;tenantId:string};entry:{id:string}};
type ResultsEvent = {
 schemaVersion:2;eventId:string;eventType:'draw.results.published';occurredAt:string;
 draw:{id:string;tenantId:string};revision:number;status:'confirmed'|'cancelled';
 winners:{entryId:string;prizeId:string;prize:string;position:number}[];
};
export type SorteappRewardsEvent=EntryCreatedEvent|EntryDeletedEvent|ResultsEvent;
type FirestoreValue={stringValue?:string;booleanValue?:boolean;integerValue?:string;doubleValue?:number;mapValue?:{fields:Record<string,FirestoreValue>};arrayValue?:{values?:FirestoreValue[]};nullValue?:null};
type FirestoreDocument={name:string;updateTime?:string;fields?:Record<string,FirestoreValue>};
const idPattern=/^[A-Za-z0-9_-]{1,120}$/;
const emailPattern=/^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const allowedRoot=['schemaVersion','eventId','eventType','occurredAt','draw','entry','consent'];
export function readSorteappRewardsEnvironment(env:Record<string,string|undefined>):IntegrationEnvironment{
 if(env.SORTEAPP_REWARDS_ENABLED!=='true')throw new AgentError('La recepción de Sorteapp todavía no está activada.',503);
 const secret=env.SORTEAPP_WEBHOOK_SECRET?.trim()||'';
 const tenantIds=new Set((env.SORTEAPP_REWARDS_TENANT_IDS||'').split(',').map(value=>value.trim()).filter(Boolean));
 if(secret.length<32||!tenantIds.size||[...tenantIds].some(value=>!idPattern.test(value)))throw new AgentError('Falta completar la configuración segura de Sorteapp.',503);
 return {enabled:true,secret,federation:readGoogleFederationEnvironment(env),tenantIds};
}

export function validSorteappSignature(rawBody:Uint8Array,signature:string|undefined,secret:string){
 if(!signature||!/^sha256=[a-f0-9]{64}$/i.test(signature))return false;
 const expected=createHmac('sha256',secret).update(rawBody).digest(),provided=Buffer.from(signature.slice(7),'hex');
 return provided.length===expected.length&&timingSafeEqual(expected,provided);
}

function record(value:unknown):value is Record<string,unknown>{return !!value&&typeof value==='object'&&!Array.isArray(value);}
function exactKeys(value:Record<string,unknown>,allowed:string[]){return Object.keys(value).every(key=>allowed.includes(key));}
function text(value:unknown,label:string,max=180){
 if(typeof value!=='string')throw new AgentError(`El campo ${label} no es válido.`,422);
 const normalized=value.trim().replace(/[\u0000-\u001f\u007f]/g,' ');
 if(!normalized||normalized.length>max)throw new AgentError(`El campo ${label} no es válido.`,422);
 return normalized;
}
function iso(value:unknown,label:string){
 if(typeof value!=='string'||!/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,9})?(?:Z|[+-]\d\d:\d\d)$/.test(value)||!Number.isFinite(Date.parse(value)))throw new AgentError(`La fecha ${label} no es válida.`,422);
 return new Date(value).toISOString();
}
function id(value:unknown,label:string){const result=text(value,label,120);if(!idPattern.test(result))throw new AgentError(`El identificador ${label} no es válido.`,422);return result;}
function plainObject(value:unknown,label:string):Record<string,unknown>{if(!record(value))throw new AgentError(`El bloque ${label} no es válido.`,422);return value;}

function parseDelivery(value:unknown,registeredAt:string):RewardDelivery{
 const delivery=plainObject(value,'delivery'),address=plainObject(delivery.address,'delivery.address'),consent=plainObject(delivery.consent,'delivery.consent');
 if(!exactKeys(delivery,['address','consent','location'])||!exactKeys(address,['countryCode','department','municipality','line1','neighborhood','instructions'])||address.countryCode!=='CO')throw new AgentError('La dirección de entrega contiene campos no permitidos o un país no compatible.',422);
 if(!exactKeys(consent,['accepted','purpose','policyVersion','acceptedAt','scopes'])||consent.accepted!==true||consent.purpose!=='reward_delivery'||!Array.isArray(consent.scopes)||!consent.scopes.includes('address')||consent.scopes.some(scope=>!['address','location'].includes(String(scope)))||new Set(consent.scopes).size!==consent.scopes.length)throw new AgentError('Falta el consentimiento específico para dirección y entrega.',422);
 const acceptedAt=iso(consent.acceptedAt,'delivery.consent.acceptedAt');
 if(Date.parse(acceptedAt)>Date.parse(registeredAt))throw new AgentError('El consentimiento de entrega debe ser anterior a la inscripción.',422);
 const result:RewardDelivery={address:{countryCode:'CO',department:text(address.department,'delivery.address.department',100),municipality:text(address.municipality,'delivery.address.municipality',100),line1:text(address.line1,'delivery.address.line1',250)},consent:{accepted:true,purpose:'reward_delivery',policyVersion:text(consent.policyVersion,'delivery.consent.policyVersion',80),acceptedAt,scopes:consent.scopes as ('address'|'location')[]}};
 for(const key of ['neighborhood','instructions'] as const)if(address[key]!==undefined)result.address[key]=text(address[key],`delivery.address.${key}`,key==='instructions'?500:150);
 if(delivery.location!==undefined){
  const location=plainObject(delivery.location,'delivery.location');
  if(!exactKeys(location,['latitude','longitude','accuracyMeters','capturedAt','source','confirmedForDelivery'])||location.source!=='device_geolocation'||location.confirmedForDelivery!==true||!consent.scopes.includes('location'))throw new AgentError('La ubicación de entrega debe estar autorizada y confirmada por la persona.',422);
  for(const [key,min,max] of [['latitude',-90,90],['longitude',-180,180],['accuracyMeters',0,100000]] as const)if(typeof location[key]!=='number'||!Number.isFinite(location[key])||Number(location[key])<min||Number(location[key])>max)throw new AgentError('Las coordenadas o la precisión de entrega no son válidas.',422);
  const capturedAt=iso(location.capturedAt,'delivery.location.capturedAt');
  if(Date.parse(capturedAt)<Date.parse(acceptedAt)||Date.parse(capturedAt)>Date.parse(registeredAt))throw new AgentError('La captura debe ocurrir después del consentimiento y antes de la inscripción.',422);
  result.location={latitude:Number(location.latitude),longitude:Number(location.longitude),accuracyMeters:Number(location.accuracyMeters),capturedAt,source:'device_geolocation',confirmedForDelivery:true};
 }
 return result;
}

function parseResults(root:Record<string,unknown>):ResultsEvent {
 if(root.eventType!=='draw.results.published'||!exactKeys(root,['eventId','eventType','schemaVersion','occurredAt','draw','revision','status','winners']))
   throw new AgentError('Formato de resultados no compatible.',422);
 const draw=plainObject(root.draw,'draw');
 if(!exactKeys(draw,['tenantId','id'])||!Number.isSafeInteger(root.revision)||Number(root.revision)<1)
   throw new AgentError('El sorteo o la revisión no son válidos.',422);
 if(!Array.isArray(root.winners)||
    (root.status!=='confirmed'&&root.status!=='cancelled')||(root.status==='cancelled')!==(root.winners.length===0))
   throw new AgentError('Un resultado confirmado requiere ganadores y una anulación requiere una lista vacía.',422);
 const prizes=new Set<string>();
 const winners=root.winners.map(value=>{
   const row=plainObject(value,'winner');
   if(!exactKeys(row,['entryId','prizeId','prize','position'])||!Number.isSafeInteger(row.position)||Number(row.position)<1)
     throw new AgentError('Cada ganador debe identificar una inscripción, un premio y una posición válida.',422);
   const prizeId=id(row.prizeId,'prizeId');
   if(prizes.has(prizeId))throw new AgentError('Cada unidad de premio debe tener un prizeId único.',422);
   prizes.add(prizeId);
   return {prizeId,entryId:id(row.entryId,'entryId'),prize:text(row.prize,'prize'),position:Number(row.position)};
 });
 return {schemaVersion:2,eventType:'draw.results.published',eventId:id(root.eventId,'eventId'),
   occurredAt:iso(root.occurredAt,'occurredAt'),draw:{id:id(draw.id,'draw.id'),tenantId:id(draw.tenantId,'tenantId')},
   revision:Number(root.revision),status:root.status,winners};
}

export function parseSorteappRewardsEvent(value:unknown):SorteappRewardsEvent{
 const root=plainObject(value,'principal');
 if(root.schemaVersion===2)return parseResults(root);
 if(!exactKeys(root,allowedRoot)||root.schemaVersion!==1)throw new AgentError('La versión o los campos del aviso de Sorteapp no son compatibles.',422);
 const eventId=id(root.eventId,'eventId'),eventType=root.eventType,occurredAt=iso(root.occurredAt,'occurredAt');
 if(eventType!=='draw.entry.created'&&eventType!=='draw.entry.deleted')throw new AgentError('Sorteapp envió un tipo de evento no permitido.',422);
 const draw=plainObject(root.draw,'draw'),entry=plainObject(root.entry,'entry');
 if(eventType==='draw.entry.deleted'){
  if(root.consent!==undefined||!exactKeys(draw,['id','tenantId'])||!exactKeys(entry,['id']))throw new AgentError('El aviso de retiro contiene campos no permitidos.',422);
  return {schemaVersion:1,eventId,eventType,occurredAt,draw:{id:id(draw.id,'draw.id'),tenantId:id(draw.tenantId,'tenantId')},entry:{id:id(entry.id,'entry.id')}};
 }
 if(!exactKeys(draw,['id','tenantId','title','prize','kind','paid','entryPrice','currency','startsAt','endsAt'])||!exactKeys(entry,['id','name','email','phone','registeredAt','delivery']))throw new AgentError('El aviso de inscripción contiene campos no permitidos.',422);
 if(!isDrawKind(draw.kind)||draw.paid!==false||draw.entryPrice!==0||draw.currency!=='COP')throw new AgentError('Solo se reciben sorteos gratuitos internos o comunitarios, sin pago ni compra de boletas.',422);
 const consent=plainObject(root.consent,'consent');
 if(!exactKeys(consent,['accepted','purpose','policyVersion','acceptedAt'])||consent.accepted!==true||consent.purpose!==drawPurposes[draw.kind])throw new AgentError('La inscripción no acredita el consentimiento específico para el sorteo gratuito.',422);
 const registeredAt=iso(entry.registeredAt,'registeredAt'),acceptedAt=iso(consent.acceptedAt,'consent.acceptedAt');
 if(Date.parse(acceptedAt)>Date.parse(registeredAt)||Date.parse(registeredAt)>Date.now()+300000)throw new AgentError('El consentimiento debe haberse otorgado antes de la inscripción.',422);
 const result:EntryCreatedEvent={schemaVersion:1,eventId,eventType,occurredAt,draw:{id:id(draw.id,'draw.id'),tenantId:id(draw.tenantId,'tenantId'),title:text(draw.title,'draw.title'),prize:text(draw.prize,'draw.prize'),kind:draw.kind,paid:false,entryPrice:0,currency:'COP',...(draw.startsAt===undefined?{}:{startsAt:iso(draw.startsAt,'draw.startsAt')}),...(draw.endsAt===undefined?{}:{endsAt:iso(draw.endsAt,'draw.endsAt')})},entry:{id:id(entry.id,'entry.id'),name:text(entry.name,'entry.name',150),registeredAt},consent:{accepted:true,purpose:drawPurposes[draw.kind],policyVersion:text(consent.policyVersion,'consent.policyVersion',80),acceptedAt}};
 if(result.draw.startsAt&&result.draw.endsAt&&Date.parse(result.draw.startsAt)>=Date.parse(result.draw.endsAt))throw new AgentError('El período del sorteo no es válido.',422);
 if(entry.email!==undefined){const email=text(entry.email,'entry.email',254).toLowerCase();if(!emailPattern.test(email))throw new AgentError('El correo de la inscripción no es válido.',422);result.entry.email=email;}
 if(entry.phone!==undefined){const phone=String(entry.phone).replace(/[^\d]/g,'');if(!/^\d{8,15}$/.test(phone))throw new AgentError('El teléfono de la inscripción no es válido.',422);result.entry.phone=phone;}
 if(!result.entry.email&&!result.entry.phone)throw new AgentError('La inscripción debe incluir un medio de contacto.',422);
 if(entry.delivery!==undefined)result.entry.delivery=parseDelivery(entry.delivery,registeredAt);
 return result;
}

export const sorteappHash=(value:string)=>createHash('sha256').update(value).digest('hex');
const firestoreName=(base:string,path:string)=>`${new URL(base).pathname.replace(/^\/v1\//,'').replace(/^\//,'')}/${path}`;
async function getDocument(base:string,path:string,headers:Record<string,string>,request:typeof fetch){
 const response=await request(`${base}/${path}`,{headers,signal:AbortSignal.timeout(12000)});
 if(response.status===404)return null;
 if(!response.ok)throw new AgentError(`Firestore no pudo comprobar el estado de la inscripción (lectura ${response.status}).`,503);
 return await response.json() as FirestoreDocument;
}
async function commit(base:string,writes:unknown[],headers:Record<string,string>,request:typeof fetch){
 const response=await request(`${base}:commit`,{method:'POST',headers,body:JSON.stringify({writes}),signal:AbortSignal.timeout(12000)});
 if(response.ok)return true;
 const data=await response.json().catch(()=>null);
 if(response.status===409||response.status===412||data?.error?.status==='ABORTED'||data?.error?.status==='FAILED_PRECONDITION'||data?.error?.status==='ALREADY_EXISTS')return false;
 const code=String(data?.error?.status||'');
 const safeCode=/^[A-Z_]{1,40}$/.test(code)?code:'UNKNOWN';
 const reason=String(data?.error?.message||'');
 if(response.status===429&&dailyWriteLimit(reason))throw new AgentError('Firestore agotó la cuota diaria de escrituras.',503);
 const category=reason.includes('name')?'document name':reason.includes('permission')?'permissions':reason.includes('Invalid JSON')?'JSON':reason.includes('field')?'field':'write';
 throw new AgentError(`Firestore no confirmó el registro de Sorteapp (${response.status} ${safeCode}, ${category}). Se puede reintentar el mismo aviso.`,503);
}
const mapDocument=(base:string,path:string,fields:Record<string,unknown>,revision?:string)=>({update:{name:firestoreName(base,path),fields:encodeFields(fields)},currentDocument:revision?{updateTime:revision}:{exists:false}});
function validateDrawScope(draw:Record<string,any>,tenantId:string,drawId:string,kind?:DrawKind){
 if(continuedDraw(draw as Draw)&&draw.paid===false&&draw.entryPrice===0&&draw.id===drawId&&draw.tenantId===tenantId
   && (!kind||kind===draw.sorteappKind))return;
 const valid=draw.pendingRegistration===true || (isDrawKind(draw.kind)&&(!kind||draw.kind===kind)&&draw.paid===false&&draw.entryPrice===0);
 if(!valid||draw.id!==drawId||draw.sourceDrawHash!==drawId||draw.tenantId!==tenantId||draw.source!=='sorteapp')
   throw new AgentError('El sorteo existente no corresponde a esta organización o modalidad.',409);
}

function sameResults(a:DrawResults,b:DrawResults) {
 return a.status===b.status && a.winners.length===b.winners.length && a.winners.every((winner,i)=>{
   const other=b.winners[i];
   return winner.prizeKey===other.prizeKey && winner.entryKey===other.entryKey &&
     winner.position===other.position && winner.prize===other.prize;
 });
}

function storedResults(event:ResultsEvent):DrawResults {
 return {revision:event.revision,status:event.status,occurredAt:event.occurredAt,
   winners:event.winners.map(({entryId,prizeId,position,prize})=>({
     entryKey:sorteappHash(event.draw.id+':'+entryId),prizeKey:sorteappHash(event.draw.id+':'+prizeId),position,prize,
   })).sort((a,b)=>a.position-b.position||a.prizeKey.localeCompare(b.prizeKey))};
}
async function createReceipt(base:string,path:string,fields:Record<string,unknown>,headers:Record<string,string>,request:typeof fetch){
 const saved=await commit(base,[mapDocument(base,path,fields)],headers,request);
 if(!saved&&!await getDocument(base,path,headers,request))throw new AgentError('No se pudo conservar el recibo del aviso de Sorteapp.',503);
}

export async function processSorteappRewardsEvent(options:{projectId:string;databaseId:string;environment:IntegrationEnvironment;event:SorteappRewardsEvent;fetcher?:typeof fetch;bearerToken?:string;vercelOidcToken?:string}){
 if(!options.environment.tenantIds.has(options.event.draw.tenantId))throw new AgentError('La organización destino no está habilitada para Sorteapp.',403);
 const request=options.fetcher||fetch,token=options.bearerToken||await googleFederatedFirestoreToken({environment:options.environment.federation,projectId:options.projectId,vercelOidcToken:options.vercelOidcToken||''});
 const base=`https://firestore.googleapis.com/v1/projects/${options.projectId}/databases/${encodeURIComponent(options.databaseId)}/documents`,headers={Authorization:`Bearer ${token}`,'Content-Type':'application/json'};
 const event=options.event,eventKey=sorteappHash(event.eventId),receiptPath=`integraciones_sorteapp_eventos/${eventKey}`;
 if(await getDocument(base,receiptPath,headers,request))return {accepted:true,duplicate:true};
 const organization=await getDocument(base,`organizaciones/${event.draw.tenantId}`,headers,request);
 const organizationData=organization?decodeFields(organization.fields||{}):null;
 if(organizationData?.tenantId!==event.draw.tenantId||(event.eventType!=='draw.entry.deleted'&&organizationData.active!==true))throw new AgentError('La organización destino no está activa en Astrea.',403);
 const drawKey=sorteappHash(event.draw.id),drawPath=`sorteos_bienestar/${drawKey}`;
 // El documento del sorteo serializa resultados, altas tardías y entregas concurrentes.
 // Un resultado anticipado reserva el identificador, sin publicar un sorteo sin validar.
 const now=new Date().toISOString();
 const reservation={id:drawKey,tenantId:event.draw.tenantId,source:'sorteapp',sourceDrawHash:drawKey,
   pendingRegistration:true,createdAt:now};
 if(event.eventType==='draw.results.published'){
   const queued=await privateJournal()?.read();
   if(queued?.value.activation[0].path===drawPath)throw new AgentError('El resultado se gestionará en Astrea.',409);
   const results=storedResults(event);
   for(let attempt=0;attempt<4;attempt++){
     const [snapshot,receipt]=await Promise.all([getDocument(base,drawPath,headers,request),getDocument(base,receiptPath,headers,request)]);
     if(receipt)return {accepted:true,duplicate:true};
     const current=snapshot?decodeFields(snapshot.fields):reservation;
     validateDrawScope(current,event.draw.tenantId,drawKey);
     if(continuedDraw(current as Draw))throw new AgentError('El resultado de este sorteo se gestiona en Astrea.',409);
     const previous:DrawResults|undefined='results' in current?current.results:undefined;
     const duplicate=previous?.revision===results.revision;
     if(duplicate && !sameResults(previous,results))
       throw new AgentError('La revisión ya existe con otros ganadores. Envíe una revisión mayor.',409);
     const stale=!!previous && previous.revision>results.revision;
     const audit={id:eventKey,source:'sorteapp',tenantId:event.draw.tenantId,drawId:drawKey,eventType:event.eventType,
       revision:event.revision,receivedAt:now,outcome:stale?'stale':duplicate?'duplicate_result':event.status};
     const writes=[mapDocument(base,receiptPath,audit)];
     if(!duplicate&&!stale)writes.push(mapDocument(base,drawPath,{...current,results,updatedAt:now},snapshot?.updateTime));
     if(await commit(base,writes,headers,request))return {accepted:true,duplicate,stale,revision:stale?previous!.revision:event.revision};
   }
   throw new AgentError('Sorteapp debe reintentar la publicación de resultados.',503);
 }
 const entryKey=sorteappHash(event.draw.id+':'+event.entry.id),entryPath=`${drawPath}/participantes/${entryKey}`;
 const receiptFields=(outcome:'created'|'duplicate_entry'|'deleted'|'already_deleted')=>({id:eventKey,source:'sorteapp',eventType:event.eventType,tenantId:event.draw.tenantId,drawId:drawKey,entryKey,outcome,receivedAt:new Date().toISOString()});
 if(event.eventType==='draw.entry.deleted'){
  for(let attempt=0;attempt<4;attempt++){
   if(await getDocument(base,receiptPath,headers,request))return {accepted:true,duplicate:true};
   const [drawDocument,entryDocument]=await Promise.all([getDocument(base,drawPath,headers,request),getDocument(base,entryPath,headers,request)]);
   const drawData:Record<string,any>=drawDocument?decodeFields(drawDocument.fields):reservation;
   validateDrawScope(drawData,event.draw.tenantId,drawKey);
   if(entryDocument){const existing=decodeFields(entryDocument.fields||{});if(existing.tenantId!==event.draw.tenantId||existing.source!=='sorteapp'||existing.drawId!==drawKey)throw new AgentError('La inscripción no pertenece a Sorteapp.',409);}
   const tombstone={id:entryKey,tenantId:event.draw.tenantId,drawId:drawKey,source:'sorteapp',status:'withdrawn',withdrawnAt:event.occurredAt};
   const writes:unknown[]=[mapDocument(base,entryPath,tombstone,entryDocument?.updateTime),mapDocument(base,receiptPath,receiptFields(entryDocument?'deleted':'already_deleted'))];
   if(!drawDocument)writes.push(mapDocument(base,drawPath,reservation));
   else if(entryDocument){
     const existing=decodeFields(entryDocument.fields||{});
     if(existing.status!=='withdrawn'){
       const managed=continuedDraw(drawData as Draw);
       const phone=drawPhoneKey(drawKey,existing.participant?.phone);
       if(managed&&phone)writes.push({delete:firestoreName(base,drawPath+'/celulares/'+phone)});
       // Serializa también los retiros con la activación y con el cierre.
       writes.push(mapDocument(base,drawPath,{...drawData,...(managed?{registered:Math.max(0,Number(drawData.registered)-1)}:{}),updatedAt:now},drawDocument.updateTime));
     }
   }
   if(await commit(base,writes,headers,request))return {accepted:true,duplicate:false,deleted:true};
  }
  if(await getDocument(base,receiptPath,headers,request))return {accepted:true,duplicate:true};
  throw new AgentError('Sorteapp debe reintentar el retiro de esta inscripción.',503);
 }
 const drawEvent=event;
 if(drawEvent.draw.startsAt&&Date.parse(drawEvent.entry.registeredAt)<Date.parse(drawEvent.draw.startsAt)||drawEvent.draw.endsAt&&Date.parse(drawEvent.entry.registeredAt)>Date.parse(drawEvent.draw.endsAt))throw new AgentError('La inscripción está fuera del período del sorteo.',422);
 const entryData={...(drawEvent.entry.delivery?{delivery:drawEvent.entry.delivery}:{}),id:entryKey,tenantId:drawEvent.draw.tenantId,drawId:drawKey,source:'sorteapp',kind:drawEvent.draw.kind,paid:false,entryPrice:0,currency:'COP',participant:{name:drawEvent.entry.name,...(drawEvent.entry.email?{email:drawEvent.entry.email}:{}),...(drawEvent.entry.phone?{phone:drawEvent.entry.phone}:{})},consent:{accepted:true,purpose:drawEvent.consent.purpose,policyVersion:drawEvent.consent.policyVersion,acceptedAt:drawEvent.consent.acceptedAt},registeredAt:drawEvent.entry.registeredAt,receivedAt:new Date().toISOString()};
 const drawData={id:drawKey,tenantId:drawEvent.draw.tenantId,source:'sorteapp',sourceDrawHash:drawKey,name:drawEvent.draw.title,prize:drawEvent.draw.prize,kind:drawEvent.draw.kind,paid:false,entryPrice:0,currency:'COP',...(drawEvent.draw.startsAt?{startsAt:drawEvent.draw.startsAt}:{}),...(drawEvent.draw.endsAt?{endsAt:drawEvent.draw.endsAt}:{}),createdAt:now,updatedAt:now};
 for(let attempt=0;attempt<4;attempt++){
  const [existingDraw,existingEntry,existingReceipt]=await Promise.all([getDocument(base,drawPath,headers,request),getDocument(base,entryPath,headers,request),getDocument(base,receiptPath,headers,request)]);
  if(existingReceipt)return {accepted:true,duplicate:true};
  const previous=existingDraw?decodeFields(existingDraw.fields):undefined;
  if(previous)validateDrawScope(previous,drawEvent.draw.tenantId,drawKey,drawEvent.draw.kind);
  if(existingEntry){
   const savedEntry=decodeFields(existingEntry.fields||{});if(savedEntry.tenantId!==drawEvent.draw.tenantId||savedEntry.source!=='sorteapp'||savedEntry.drawId!==drawKey)throw new AgentError('El identificador de inscripción ya está asociado a otro registro.',409);
   await createReceipt(base,receiptPath,receiptFields('duplicate_entry'),headers,request);return {accepted:true,duplicate:true};
  }
  const managed=previous&&continuedDraw(previous as Draw);
  if(managed&&(previous.state!=='open'||previous.results))throw new AgentError('Las inscripciones están cerradas en Astrea.',409);
  if(managed&&(previous.sorteappPrize||previous.prize)!==drawEvent.draw.prize&&previous.prize!==drawEvent.draw.prize)throw new AgentError('El premio difiere del sorteo activo.',409);
  const phone=managed&&drawPhoneKey(drawKey,drawEvent.entry.phone);
  if(phone&&await getDocument(base,drawPath+'/celulares/'+phone,headers,request)){
    await createReceipt(base,receiptPath,receiptFields('duplicate_entry'),headers,request);return {accepted:true,duplicate:true};
  }
  const ticketNumbers=managed?allocateTickets(previous.ticketNumbers,[entryKey]):undefined;
  const ticketNumber=ticketNumbers?.[entryKey];
  const mergedDraw=managed?{...previous,ticketNumbers,registered:Number(previous.registered)+1,updatedAt:now}:{...drawData,...(previous?.results?{results:previous.results}:{}),
    createdAt:previous?.createdAt||now,updatedAt:new Date().toISOString()};
  const writes=[mapDocument(base,drawPath,mergedDraw,existingDraw?.updateTime),mapDocument(base,entryPath,ticketNumber?{...entryData,ticketNumber}:entryData),mapDocument(base,receiptPath,receiptFields('created'))];
  if(phone)writes.push(mapDocument(base,drawPath+'/celulares/'+phone,{reserved:true}));
  if(await commit(base,writes,headers,request))return {accepted:true,duplicate:false};
 }
 const receipt=await getDocument(base,receiptPath,headers,request);if(receipt)return {accepted:true,duplicate:true};
 const entry=await getDocument(base,entryPath,headers,request);if(entry){const saved=decodeFields(entry.fields||{});if(saved.tenantId===drawEvent.draw.tenantId&&saved.drawId===drawKey&&saved.source==='sorteapp'){await createReceipt(base,receiptPath,receiptFields('duplicate_entry'),headers,request);return {accepted:true,duplicate:true};}}
 throw new AgentError('No se pudo guardar la inscripción de forma segura. Sorteapp debe reintentar el mismo aviso.',503);
}
