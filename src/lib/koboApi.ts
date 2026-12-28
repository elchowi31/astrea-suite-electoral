// Cliente de la conexión con KoboToolbox. El navegador nunca recibe el token: todo pasa por /api/kobo/*.
import {authenticatedFetch,db} from './firebase';
import {doc,onSnapshot} from 'firebase/firestore';
import type {SurveyDefinition,SurveyResponse} from './surveys';
import type {FollowUpRequest,FollowUpResult} from './surveyFollowUp';

export type KoboForm={uid:string;name:string;submissions:number;deployed:boolean;modified:string};
export type KoboStatus={configured:boolean;connected:boolean;paving?:boolean;server?:string;error?:string};

async function post<T>(path:string,body:Record<string,unknown>):Promise<T>{
  const response=await authenticatedFetch(path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
  let data:Record<string,unknown>={};
  try{data=await response.json();}catch{}
  if(!response.ok||data.success===false)throw Object.assign(new Error(String(data.error||`La conexión con Kobo respondió ${response.status}.`)),{configured:data.configured});
  return data as T;
}

export async function koboStatus(tenantId:string):Promise<KoboStatus>{
  try{return await post<KoboStatus>('/api/kobo/status',{tenantId});}
  catch(error){const configured=(error as {configured?:boolean}).configured;return {configured:configured!==false&&configured!==undefined,connected:false,error:(error as Error).message};}
}
export const koboForms=(tenantId:string)=>post<{forms:KoboForm[]}>('/api/kobo/forms',{tenantId}).then(data=>data.forms);
export const koboReception=(tenantId:string,surveyId:string,enable=false)=>
  post<{active:boolean}>('/api/kobo/automatico',{tenantId,surveyId,enable}).then(data=>data.active===true);
export async function followUp(tenantId:string,surveyId:string,input:FollowUpRequest){
  const {cards}=await post<FollowUpResult>('/api/kobo/seguimiento',{...input,tenantId,surveyId});
  const ids='ids' in input?input.ids:[input.id];
  if(!Array.isArray(cards)||cards.length!==ids.length||cards.some((card,i)=>card.id!==ids[i])){
    throw new Error('No se pudo verificar la lista de envíos. Actualice los datos.');
  }
  return cards;
}
export const koboForm=(tenantId:string,uid:string)=>post<{survey:SurveyDefinition;warnings:string[];submissions:number}>('/api/kobo/form',{tenantId,uid});
export const deployToKobo=(tenantId:string,survey:SurveyDefinition)=>post<{uid:string;url:string}>('/api/kobo/deploy',{tenantId,survey});

/** Descarga todos los envíos por páginas (100 por solicitud). */
export async function koboSubmissions(tenantId:string,uid:string,onPage?:(loaded:number,total:number)=>void){
  const responses:SurveyResponse[]=[];
  const signedIds=new Set<string>();
  let start:number|null=0,total=0,pages=0;
  while(start!==null&&pages<200){
    const page:{count:number;nextStart:number|null;responses:SurveyResponse[];signedIds?:string[]}=await post('/api/kobo/submissions',{tenantId,uid,start});
    for(const id of page.signedIds||[])signedIds.add(id);
    responses.push(...page.responses);total=page.count;start=page.nextStart;pages++;
    onPage?.(responses.length,total);
  }
  return {responses,total,complete:start===null,signedIds:[...signedIds]};
}

export function watchPavingSignal(tenantId:string,onChange:()=>void){
  let seen:string|undefined;
  return onSnapshot(doc(db,'fuentes_estadisticas',tenantId+'--cobertura-obra'),{includeMetadataChanges:true},snap=>{
    if(!snap.exists()||snap.metadata.fromCache||snap.metadata.hasPendingWrites)return;
    const record=snap.data();
    if(record.tenantId!==tenantId||typeof record.updatedAt?.toMillis!=='function')return;
    const stamp=String(record.updatedAt.toMillis());
    if(seen!==stamp&&(seen!==undefined||Date.now()-Number(stamp)<15000))onChange();
    seen=stamp;
  },()=>{/* La consulta periódica continúa aunque el aviso no esté disponible. */});
}

export const compareSurveyGps=(tenantId:string,surveyId:string,field:string,ids:string[])=>
  post<{matches:{id:string;key:string}[]}>('/api/kobo/gps',{tenantId,surveyId,field,ids});

export const pavingReport=(tenantId:string,version?:string,compareGps=false)=>post<{
  asOf:string;gps:boolean;deployed:boolean;collectUrl?:string;local?:boolean;draft?:boolean;updateVersion?:string;summary:import('../server/pavingSummary').PavingSummary;
}>('/api/kobo/pavimentacion',version?{tenantId,version,confirmed:true,action:'activarGPS'}:{tenantId,compareGps});
