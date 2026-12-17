// Persistencia de encuestas y respuestas en Firestore (colecciones `encuestas` y `respuestas_encuesta`).
import {collection,doc,getDocs,onSnapshot,query,runTransaction,setDoc,where,writeBatch,deleteDoc,or,and} from 'firebase/firestore';
import type {UserProfile} from '../types';
import {candidateRole,canReadSurveyResults,operatesSurveys,supervisesSurveys} from './surveyAccess';
import {auth,db} from './firebase';
import {requireOnlineMutation} from './offlineMutations';
import {keepCorrections} from './surveyCorrections';
import {applySavedPrivacy,type SurveyAnswer,type SurveyDefinition,type SurveyResponse,type SurveySource} from './surveys';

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

export function subscribeSurveyResponses(tenantId:string,surveyId:string,onData:(responses:SurveyResponse[])=>void,onError:(message:string)=>void,onCached?:(cached:boolean)=>void){
  return onSnapshot(query(collection(db,'respuestas_encuesta'),where('tenantId','==',tenantId),where('surveyId','==',surveyId)),
    {includeMetadataChanges:!!onCached},
    snapshot=>{
      onCached?.(snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites);
      onData(snapshot.docs.map(item=>{const data=item.data() as StoredSurveyResponse;return {id:data.id,externalId:data.externalId,submittedAt:data.submittedAt,answers:data.answers||{},source:data.source,...(data.householdKey?{householdKey:data.householdKey}:{})};}));
    },
    error=>onError(error.code==='permission-denied'?'Su perfil puede responder sondeos, pero los resultados los consultan los perfiles operativos y directivos.':`No se pudieron consultar las respuestas: ${error.message}`));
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
export async function deleteSurvey(survey:StoredSurvey,responseIds:string[]){
  requireOnlineMutation();
  const ids=responseIds.map(id=>id.startsWith(`${survey.id}--`)?id:'').filter(Boolean);
  for(let start=0;start<ids.length;start+=400){
    const batch=writeBatch(db);
    for(const id of ids.slice(start,start+400))batch.delete(doc(db,'respuestas_encuesta',id));
    await batch.commit();
  }
  await deleteDoc(doc(db,'encuestas',survey.id));
}

/** Guarda la respuesta diligenciada en la app por la persona que inició sesión. */
export async function submitAppResponse(survey:StoredSurvey,answers:Record<string,SurveyAnswer>,householdKey?:string){
  requireOnlineMutation('Responder necesita conexión a internet. Sus respuestas siguen en pantalla.');
  const uid=auth.currentUser?.uid;if(!uid)throw new Error('Inicie sesión para responder.');
  const externalId=globalThis.crypto.randomUUID();
  const now=new Date().toISOString();
  const record:StoredSurveyResponse=clean({id:responseDocId(survey.id,'app',externalId),tenantId:survey.tenantId,surveyId:survey.id,source:'app',externalId,submittedAt:now,answers,householdKey,respondentId:uid,createdAt:now});
  await setDoc(doc(db,'respuestas_encuesta',record.id),record);
  return record;
}

/** Guarda respuestas importadas (Kobo, Google Forms o archivo). Repetir la importación actualiza, no duplica. */
export async function saveImportedResponses(survey:StoredSurvey,responses:SurveyResponse[],onProgress?:(saved:number)=>void){
  requireOnlineMutation('La importación necesita conexión a internet.');
  if(!auth.currentUser)throw new Error('Inicie sesión antes de importar.');
  const now=new Date().toISOString();
  // Las correcciones hechas a mano en la plataforma no se pierden al volver a sincronizar.
  const previous=new Map<string,Record<string,SurveyAnswer>>();
  const existing=await getDocs(query(collection(db,'respuestas_encuesta'),where('tenantId','==',survey.tenantId),where('surveyId','==',survey.id)));
  for(const item of existing.docs){const data=item.data() as StoredSurveyResponse;if(data.answers)previous.set(item.id,data.answers);}
  let saved=0;
  for(let start=0;start<responses.length;start+=400){
    const batch=writeBatch(db);
    for(const incoming of responses.slice(start,start+400)){
      // La clasificación de datos personales guardada en la plataforma manda sobre la del origen.
      const response=applySavedPrivacy(survey.definition,incoming);
      const externalId=response.externalId||response.id;
      const id=responseDocId(survey.id,response.source,externalId);
      const record:StoredSurveyResponse=clean({id,tenantId:survey.tenantId,surveyId:survey.id,source:response.source,externalId,submittedAt:response.submittedAt,answers:keepCorrections(previous.get(id),response.answers),...(response.householdKey?{householdKey:response.householdKey}:{}),createdAt:now});
      batch.set(doc(db,'respuestas_encuesta',record.id),record);
    }
    await batch.commit();
    saved=Math.min(responses.length,start+400);
    onProgress?.(saved);
  }
  return saved;
}

/** Guarda una corrección hecha a mano sobre un envío ya importado (Kobo, Google Forms o archivo). */
export async function saveSurveyCorrection(survey:StoredSurvey,responseId:string,answers:Record<string,SurveyAnswer>){
  requireOnlineMutation('Corregir un envío necesita conexión a internet.');
  if(!auth.currentUser)throw new Error('Inicie sesión antes de corregir.');
  if(!responseId.startsWith(`${survey.id}--`))throw new Error('El envío no pertenece a esta encuesta.');
  const ref=doc(db,'respuestas_encuesta',responseId);
  await runTransaction(db,async transaction=>{
    const current=await transaction.get(ref);
    if(!current.exists())throw new Error('El envío ya no existe. Vuelva a sincronizar la encuesta.');
    const data=current.data() as StoredSurveyResponse;
    if(data.tenantId!==survey.tenantId||data.surveyId!==survey.id)throw new Error('El envío no pertenece a esta encuesta.');
    if(data.source==='app')throw new Error('Las respuestas dadas en la app las corrige quien respondió, desde un nuevo envío.');
    transaction.update(ref,{answers:clean(answers)});
  });
}

/** Quién puede corregir: igual que las reglas de Firestore (Kobo, solo administradores; lo demás, también su dueño). */
export function canCorrectSurvey(user:Pick<UserProfile,'role'|'uid'|'tenantId'>,survey:StoredSurvey){
  if(user.role==='AdminGlobal')return true;
  if(user.tenantId!==survey.tenantId)return false;
  return user.role==='AdminTenant'||(operatesSurveys(user.role)&&survey.ownerId===user.uid&&survey.source!=='kobo');
}
