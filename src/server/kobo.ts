// Conexión con KoboToolbox (API v2) desde el servidor.
// El token vive solo en variables de entorno del servidor; nunca llega al navegador.
import {createHmac,createHash} from 'node:crypto';
import {koboContentToSurvey,surveyToKoboContent,toSurveyResponse,validateSurveyDefinition,type KoboContent,type SurveyDefinition,type SurveyResponse} from '../lib/surveys.js';
import {isPavingContent,isPavingName} from './pavingIdentity.js';
import {visitPoint} from '../lib/surveyFollowUp.js';

export const KOBO_SERVERS=['https://kf.kobotoolbox.org','https://eu.kobotoolbox.org'] as const;
export const KOBO_PAGE_LIMIT=100;
export type KoboConfig={server:string;token:string;tenants:Set<string>;salt:string};
export class KoboError extends Error{constructor(message:string,readonly status=502){super(message);}}
type FetchLike=(input:string,init?:RequestInit)=>Promise<Response>;
type Options={fetchImpl?:FetchLike;sleep?:(ms:number)=>Promise<void>;retry?:boolean};

/** Lee la configuración. Sin token, servidor permitido u organizaciones autorizadas, la conexión queda apagada. */
export function koboConfig(env:Record<string,string|undefined>=process.env):KoboConfig|null{
  const token=env.KOBO_API_TOKEN?.trim()||'';
  const server=(env.KOBO_SERVER?.trim()||KOBO_SERVERS[0]).replace(/\/+$/,'');
  const tenants=new Set((env.KOBO_TENANT_IDS||'').split(',').map(item=>item.trim()).filter(item=>/^[a-zA-Z0-9_-]{1,120}$/.test(item)));
  if(!token||!(KOBO_SERVERS as readonly string[]).includes(server)||!tenants.size)return null;
  const salt=env.KOBO_HASH_SALT?.trim()||createHash('sha256').update(`astrea-kobo-hogar:${token}`).digest('hex');
  return {server,token,tenants,salt};
}

export const validAssetUid=(uid:unknown):uid is string=>typeof uid==='string'&&/^[A-Za-z0-9]{8,64}$/.test(uid);

export function householdHash(config:KoboConfig,uid:string){
  return (text:string)=>createHmac('sha256',config.salt).update(`${uid}:${text}`).digest('hex');
}

const wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms));

export async function koboRequest(config:KoboConfig,path:string,init:RequestInit={},options:Options={}):Promise<unknown>{
  if(!path.startsWith('/api/v2/')&&!(path==='/me/'&&(!init.method||init.method==='GET')))throw new KoboError('Ruta de Kobo no permitida.',400);
  const fetchImpl=options.fetchImpl||fetch,sleep=options.sleep||wait;
  for(let attempt=0;;attempt++){
    let response:Response;
    try{
      response=await fetchImpl(`${config.server}${path}`,{...init,redirect:'manual',signal:AbortSignal.timeout(20_000),headers:{Accept:'application/json',...(init.body?{'Content-Type':'application/json'}:{}),...init.headers as Record<string,string>,Authorization:`Token ${config.token}`}});
    }catch{
      if(options.retry===false)throw new KoboError('No se pudo confirmar el registro del servicio. Consulte el estado antes de reintentar.',504);
      if(attempt<2){await sleep(800*2**attempt);continue;}
      throw new KoboError('KoboToolbox no respondió a tiempo. Intente de nuevo en unos minutos.',504);
    }
    if(response.status>=300&&response.status<400)throw new KoboError('KoboToolbox redirigió la solicitud; revise KOBO_SERVER.',502);
    if(options.retry!==false&&(response.status===429||response.status>=500)&&attempt<2){await sleep(1000*2**attempt);continue;}
    if(response.status===401||response.status===403)throw new KoboError('El token de Kobo no tiene acceso a este proyecto. Revise KOBO_API_TOKEN en el servidor.',502);
    if(response.status===404)throw new KoboError('Kobo no encontró ese formulario. Revise el identificador del proyecto.',404);
    if(!response.ok)throw new KoboError(`KoboToolbox respondió con error ${response.status}.`,502);
    if(response.status===204)return {};
    try{return await response.json();}catch{throw new KoboError('KoboToolbox entregó una respuesta que no es JSON.',502);}
  }
}

export async function koboStatus(config:KoboConfig,options:Options={}){
  await koboRequest(config,'/api/v2/assets/?asset_type=survey&limit=1',{},options);
  return {connected:true,server:config.server};
}

type AssetRow={uid?:string;name?:string;asset_type?:string;deployment__submission_count?:number;deployment__active?:boolean;has_deployment?:boolean;date_modified?:string};
export async function listKoboForms(config:KoboConfig,options:Options={}){
  const data=await koboRequest(config,'/api/v2/assets/?asset_type=survey&limit=100&ordering=-date_modified',{},options) as {results?:AssetRow[]};
  return (data.results||[]).filter(row=>validAssetUid(row.uid)&&!isPavingName(row.name)).map(row=>({uid:row.uid!,name:String(row.name||row.uid).slice(0,200),submissions:Number(row.deployment__submission_count)||0,deployed:row.deployment__active===true||row.has_deployment===true,modified:String(row.date_modified||'')}));
}

export async function getKoboForm(config:KoboConfig,uid:string,options:Options={}){
  if(!validAssetUid(uid))throw new KoboError('Identificador de formulario de Kobo inválido.',422);
  const asset=await koboRequest(config,`/api/v2/assets/${uid}/`,{},options) as {name?:string;content?:KoboContent;deployment__submission_count?:number};
  if(!asset.content?.survey?.length)throw new KoboError('El formulario de Kobo no tiene preguntas.',422);
  if(isPavingName(asset.name)||isPavingContent(asset.content))
    throw new KoboError('Abra el tablero de la encuesta previa de pavimentación para consultar resultados generales.',403);
  const {survey,warnings}=koboContentToSurvey(asset.content,String(asset.name||'Encuesta de KoboToolbox'));
  return {survey:{...survey,externalId:uid} as SurveyDefinition,warnings,submissions:Number(asset.deployment__submission_count)||0};
}

/**
 * Lee una página de envíos y devuelve solo respuestas sin datos personales.
 * Los campos de vivienda (localidad, dirección, número de hogar) se convierten en una clave irreversible.
 */
export async function getKoboSubmissions(config:KoboConfig,uid:string,start:number,options:Options={}):Promise<{count:number;nextStart:number|null;responses:SurveyResponse[];survey:SurveyDefinition;signedIds:string[]}>{
  const {survey}=await getKoboForm(config,uid,options);
  const offset=Number.isInteger(start)&&start>=0&&start<=1_000_000?start:0;
  const data=await koboRequest(config,`/api/v2/assets/${uid}/data/?format=json&start=${offset}&limit=${KOBO_PAGE_LIMIT}`,{},options) as {count?:number;next?:string|null;results?:Record<string,unknown>[]};
  const results=Array.isArray(data.results)?data.results:[];
  const hash=householdHash(config,uid);
  const responses=(await Promise.all(results.map(raw=>toSurveyResponse(raw,survey,{source:'kobo',hash})))).filter(Boolean) as SurveyResponse[];
  const count=Number(data.count)||0;
  const nextStart=data.next&&offset+results.length<count&&results.length?offset+results.length:null;
  const signedIds=results.filter(r=>signatureReceipt(r,config)).map(r=>String(r._id)).filter(id=>/^\d{1,18}$/.test(id));
  return {count,nextStart,responses,survey,signedIds};
}

/** Evidencia de envío. No descarga imágenes ni deduce el alcance del permiso a partir de la firma. */
export function signatureReceipt(raw:Record<string,unknown>,config:KoboConfig){
  const version=raw.__version__;
  if(typeof version!=='string'||!/^[-\w]{4,100}$/.test(version))return;
  const entries=Object.entries(raw);
  // Las dos versiones configuradas no tienen una pregunta de consentimiento.
  // Si aparece una nueva señal, se requiere revisar el formulario antes de continuar.
  if(entries.some(([key])=>/(consent|autoriz|revoca|no_contactar)/i.test(key)))return;
  if((raw._validation_status as {uid?:string})?.uid==='validation_status_not_approved')return;
  const images=entries.filter(([key,value])=>/(^|\/)(firma|signature)[\w-]*$/i.test(key)
    &&typeof value==='string'&&/^[^/\\]+\.(png|jpeg|jpg)$/i.test(value.trim()));
  if(images.length!==1)return;
  const digest=createHmac('sha256',config.salt).update(JSON.stringify([version,raw._id,...images[0]])).digest('hex');
  return {version,digest};
}

/** Consulta individual verificada. La referencia de la firma se queda en el servidor. */
export async function koboFollowUpFields(config:KoboConfig,uid:string,definition:SurveyDefinition,
  row:SurveyResponse,access:{phone:boolean;visit:boolean},options:Options={}){
  if(!validAssetUid(uid)||!row.externalId||!/^\d{1,18}$/.test(row.externalId))throw new KoboError('Referencia de Kobo no válida.',422);
  const raw=await koboRequest(config,`/api/v2/assets/${uid}/data/${row.externalId}/?format=json`,{},options) as Record<string,unknown>;
  const current=await toSurveyResponse(raw,definition,{source:'kobo',hash:householdHash(config,uid)});
  if(!current || current.externalId!==row.externalId || current.submittedAt!==row.submittedAt ||
    (row.householdKey||'')!==(current.householdKey||'')){
    throw new KoboError('La ficha de Kobo cambió. Revise el envío antes de consultar el contacto.',409);
  }
  // No aceptar rutas de campos del cliente ni devolver el documento, la identificación o la firma.
  const field=(name:string)=>{
    const matches=Object.keys(raw).filter(k=>k===name||k.endsWith('/'+name));
    return matches.length===1 ? raw[matches[0]] : undefined;
  };
  const name=field('nombre_encuestado');
  const phone=access.phone?String(field('telefono_encuestado')??'').trim():'';
  const location=access.visit?visitPoint(field('ubicacion_gps')):undefined;
  return {
    receipt:signatureReceipt(raw,config),
    ...(typeof name==='string' && name.trim()?{name:name.trim().slice(0,140)}:{}),
    ...(/^\+?[\d ()-]{6,25}$/.test(phone)?{phone}:{}),
    ...(location?{location}:{}),
  };
}

/** Crea el formulario en Kobo a partir de una encuesta de la app y lo deja publicado para recolectar. */
export async function deployKoboForm(config:KoboConfig,survey:SurveyDefinition,options:Options={}){
  const errors=validateSurveyDefinition(survey);
  if(errors.length)throw new KoboError(errors[0],422);
  const created=await koboRequest(config,'/api/v2/assets/',{method:'POST',body:JSON.stringify({name:survey.title.slice(0,200),asset_type:'survey',content:surveyToKoboContent(survey)})},options) as {uid?:string};
  if(!validAssetUid(created.uid))throw new KoboError('Kobo no devolvió el identificador del nuevo formulario.',502);
  await koboRequest(config,`/api/v2/assets/${created.uid}/deployment/`,{method:'POST',body:JSON.stringify({active:true})},options);
  return {uid:created.uid,url:`${config.server}/#/forms/${created.uid}/summary`};
}
