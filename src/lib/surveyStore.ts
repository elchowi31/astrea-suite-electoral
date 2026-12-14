// Persistencia de encuestas y respuestas en Firestore (colecciones `encuestas` y `respuestas_encuesta`).
import {collection,doc,onSnapshot,query,runTransaction,serverTimestamp,where,writeBatch,deleteDoc,or,and} from 'firebase/firestore';
import type {UserProfile} from '../types';
import {candidateRole,canReadSurveyResults,operatesSurveys,supervisesSurveys} from './surveyAccess';
import {auth,db} from './firebase';
import {requireOnlineMutation} from './offlineMutations';
import {applySavedPrivacy,type SurveyAnswer,type SurveyDefinition,type SurveyResponse,type SurveySource} from './surveys';
import {cleanCapture,fieldControlOf,type SurveyCapture} from './surveyFieldControl';

export type SurveyStatus='borrador'|'abierta'|'cerrada';
export const SURVEY_STATUS_LABELS:Record<SurveyStatus,string>={borrador:'Borrador',abierta:'Abierta para responder',cerrada:'Cerrada'};
export type SurveySync={at:string;received:number;imported:number;origin:string};
export type StoredSurvey={
  id:string;tenantId:string;ownerId:string;candidateId?:string;title:string;status:SurveyStatus;source:SurveySource;externalId?:string;
  definition:SurveyDefinition;excludedIds:string[];revision:number;createdAt:string;updatedAt:string;lastSync?:SurveySync;
};
export type StoredSurveyResponse={
  id:string;tenantId:string;surveyId:string;source:SurveySource;externalId:string;submittedAt:string;
  answers:Record<string,SurveyAnswer>;householdKey?:string;respondentId?:string;createdAt:string;
};

/**
 * Punto de captura de una respuesta (colección `capturas_encuesta`, mismo identificador que la respuesta).
 * Solo existe si la encuesta tiene el control de campo activo y solo lo leen la administración y los perfiles directivos.
 */
export type StoredCapture=SurveyCapture&{id:string;tenantId:string;surveyId:string;source:SurveySource;submittedAt:string};
const CAPTURES='capturas_encuesta';

/** Firestore no admite valores `undefined`; se eliminan antes de guardar. */
const clean=<T,>(value:T):T=>JSON.parse(JSON.stringify(value));
const safeId=(value:string)=>value.replace(/[^A-Za-z0-9_-]/g,'_').slice(0,120);

export function newSurveyId(tenantId:string){
  return `${tenantId}--enc-${globalThis.crypto.randomUUID().replace(/-/g,'').slice(0,16)}`;
}
export function responseDocId(surveyId:string,source:SurveySource,externalId:string){
  return `${surveyId}--${source}-${safeId(externalId)}`;
}

export function subscribeSurveys(tenantId:string,user:UserProfile,onData:(surveys:StoredSurvey[])=>void,onError:(message:string)=>void){
  const tenant=where('tenantId','==',tenantId),owner=where('ownerId','==',user.uid);
  const scope=supervisesSurveys(user.role)?and(tenant):and(tenant,!operatesSurveys(user.role)?where('status','==','abierta'):
    candidateRole(user.role)&&user.assignedCandidateId?or(owner,where('candidateId','==',user.assignedCandidateId)):owner);
  const global=user.role==='AdminGlobal';
  const surveys=collection(db,'encuestas');
  return onSnapshot(global?surveys:query(surveys,scope),
    snapshot=>onData(snapshot.docs.map(item=>item.data() as StoredSurvey)
      .filter(s=>global||(s.tenantId===tenantId&&(operatesSurveys(user.role)?canReadSurveyResults(user,s):s.status==='abierta')))
      .sort((a,b)=>b.updatedAt.localeCompare(a.updatedAt))),
    error=>onError(`No se pudieron consultar las encuestas: ${error.message}`));
}

export function subscribeSurveyResponses(tenantId:string,surveyId:string,onData:(responses:SurveyResponse[])=>void,onError:(message:string)=>void){
  return onSnapshot(query(collection(db,'respuestas_encuesta'),where('tenantId','==',tenantId),where('surveyId','==',surveyId)),
    snapshot=>onData(snapshot.docs.map(item=>{const data=item.data() as StoredSurveyResponse;return {id:data.id,externalId:data.externalId,submittedAt:data.submittedAt,answers:data.answers||{},source:data.source,...(data.householdKey?{householdKey:data.householdKey}:{})};})),
    error=>onError(error.code==='permission-denied'?'Su perfil puede responder sondeos, pero los resultados los consultan los perfiles operativos y directivos.':`No se pudieron consultar las respuestas: ${error.message}`));
}

export function subscribeSurveyCaptures(tenantId:string,surveyId:string,onData:(captures:StoredCapture[])=>void,onError:(message:string)=>void){
  return onSnapshot(query(collection(db,CAPTURES),where('tenantId','==',tenantId),where('surveyId','==',surveyId)),
    snapshot=>onData(snapshot.docs.map(item=>item.data() as StoredCapture)),
    error=>onError(error.code==='permission-denied'?'El control de campo lo consultan la administración y los perfiles directivos de la encuesta.':`No se pudieron consultar las ubicaciones: ${error.message}`));
}

/** Crea o actualiza la encuesta comprobando que nadie más la haya cambiado mientras se editaba. */
export async function saveSurvey(input:Omit<StoredSurvey,'revision'|'createdAt'|'updatedAt'|'ownerId'>&{revision?:number;createdAt?:string;ownerId?:string}):Promise<StoredSurvey>{
  requireOnlineMutation();
  const uid=auth.currentUser?.uid;if(!uid)throw new Error('Inicie sesión antes de guardar la encuesta.');
  const ref=doc(db,'encuestas',input.id);
  return runTransaction(db,async transaction=>{
    const current=await transaction.get(ref);
    const previous=current.exists()?current.data() as StoredSurvey:null;
    if(previous&&input.revision!==undefined&&previous.revision!==input.revision)throw new Error('Otra persona cambió esta encuesta. Cierre y vuelva a abrirla para ver la versión actual.');
    const now=new Date().toISOString();
    const next:StoredSurvey=clean({...input,ownerId:previous?.ownerId||uid,revision:(previous?.revision||0)+1,createdAt:previous?.createdAt||now,updatedAt:now});
    transaction.set(ref,next);
    return next;
  });
}

/** Elimina la encuesta y sus respuestas guardadas en la plataforma (no toca Kobo ni Google Forms). */
export async function deleteSurvey(survey:StoredSurvey,responseIds:string[],captureIds:string[]=[]){
  requireOnlineMutation();
  const own=(id:string)=>id.startsWith(`${survey.id}--`);
  const refs=[...captureIds.filter(own).map(id=>doc(db,CAPTURES,id)),...responseIds.filter(own).map(id=>doc(db,'respuestas_encuesta',id))];
  for(let start=0;start<refs.length;start+=400){
    const batch=writeBatch(db);
    for(const ref of refs.slice(start,start+400))batch.delete(ref);
    await batch.commit();
  }
  await deleteDoc(doc(db,'encuestas',survey.id));
}

/** Guarda la respuesta diligenciada en la app por la persona que inició sesión. */
export async function submitAppResponse(survey:StoredSurvey,answers:Record<string,SurveyAnswer>,householdKey?:string,capture?:SurveyCapture){
  requireOnlineMutation('Responder necesita conexión a internet. Sus respuestas siguen en pantalla.');
  const uid=auth.currentUser?.uid;if(!uid)throw new Error('Inicie sesión para responder.');
  const control=fieldControlOf(survey.definition);
  const point=cleanCapture(capture?{...capture,collector:uid}:undefined);
  if(control?.requireGps&&point?.latitude===undefined)throw new Error('Esta encuesta exige la ubicación GPS del lugar. Active el GPS, permita la ubicación y vuelva a enviar.');
  const externalId=globalThis.crypto.randomUUID();
  const now=new Date().toISOString();
  const record:StoredSurveyResponse=clean({id:responseDocId(survey.id,'app',externalId),tenantId:survey.tenantId,surveyId:survey.id,source:'app',externalId,submittedAt:now,answers,householdKey,respondentId:uid,createdAt:now});
  const batch=writeBatch(db);
  batch.set(doc(db,'respuestas_encuesta',record.id),record);
  // La hora de recepción la pone el servidor de Firebase, no el teléfono.
  if(control&&point)batch.set(doc(db,CAPTURES,record.id),{...clean({...point,id:record.id,tenantId:survey.tenantId,surveyId:survey.id,source:'app',submittedAt:now}),receivedAt:serverTimestamp()});
  await batch.commit();
  return record;
}

/** Guarda respuestas importadas (Kobo, Google Forms o archivo). Repetir la importación actualiza, no duplica. */
export async function saveImportedResponses(survey:StoredSurvey,responses:SurveyResponse[],onProgress?:(saved:number)=>void){
  requireOnlineMutation('La importación necesita conexión a internet.');
  if(!auth.currentUser)throw new Error('Inicie sesión antes de importar.');
  const now=new Date().toISOString();
  const control=fieldControlOf(survey.definition);
  let saved=0;
  // Cada respuesta puede llevar su punto de captura: 200 por lote mantiene el límite de 500 escrituras.
  for(let start=0;start<responses.length;start+=200){
    const batch=writeBatch(db);
    for(const incoming of responses.slice(start,start+200)){
      // La clasificación de datos personales guardada en la plataforma manda sobre la del origen.
      const response=applySavedPrivacy(survey.definition,incoming);
      const externalId=response.externalId||response.id;
      const record:StoredSurveyResponse=clean({id:responseDocId(survey.id,response.source,externalId),tenantId:survey.tenantId,surveyId:survey.id,source:response.source,externalId,submittedAt:response.submittedAt,answers:response.answers,...(response.householdKey?{householdKey:response.householdKey}:{}),createdAt:now});
      batch.set(doc(db,'respuestas_encuesta',record.id),record);
      const point=control?cleanCapture(incoming.capture):undefined;
      if(point)batch.set(doc(db,CAPTURES,record.id),clean({...point,id:record.id,tenantId:survey.tenantId,surveyId:survey.id,source:response.source,submittedAt:response.submittedAt}));
    }
    await batch.commit();
    saved=Math.min(responses.length,start+200);
    onProgress?.(saved);
  }
  return saved;
}
