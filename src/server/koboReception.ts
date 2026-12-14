import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {applySavedPrivacy,isPersonalField,toSurveyResponse,type SurveyDefinition} from '../lib/surveys.js';
import {cleanCapture,fieldControlOf,type SurveyCapture} from '../lib/surveyFieldControl.js';
import {encodeFields} from './requestAgent.js';
import {getKoboForm,householdHash,koboRequest,KoboError,validAssetUid,type KoboConfig} from './kobo.js';
import {surveyFollowUp,surveyStore} from './surveyFollowUp.js';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment} from './googleFederation.js';

// Destino fijo. Nunca se acepta una URL, credencial, formulario o tenant del cuerpo del aviso.
const endpoint='https://astrea-suite-electoral.vercel.app/api/kobo/recibir';
const headerName='X-Astrea-Kobo';
const fields=['_id','_uuid'];
const denied=()=>new KoboError('Este origen no corresponde a una encuesta habilitada.',403);
type Context={projectId:string;databaseId:string;token:string;config:KoboConfig;fetchImpl?:typeof fetch;origin?:string};
type Source={tenantId:string;surveyId:string;asset:string};
type Hook={uid:string;active:boolean;name:string;endpoint:string;export_type:string;subset_fields:string[];settings?:{custom_headers?:Record<string,string>}};

export async function receptionContext(projectId:string,databaseId:string,config:KoboConfig,oidc:string):Promise<Context>{
  if(process.env.VERCEL_ENV!=='production')throw new KoboError('La recepción de Kobo está disponible en producción.',503);
  const token=await googleFederatedFirestoreToken({
    environment:readGoogleFederationEnvironment(process.env),projectId,
    vercelOidcToken:process.env.VERCEL_OIDC_TOKEN||oidc,
  });
  return {projectId,databaseId,config,token};
}

function checkScope(config:KoboConfig,tenantId:string,surveyId:string){
  if(!config.tenants.has(tenantId)||!/^[-\w]{1,180}$/.test(surveyId)||!surveyId.startsWith(tenantId+'--enc-'))throw denied();
}
const serviceId=(src:Source)=>createHash('sha256').update(JSON.stringify([src.tenantId,src.surveyId,src.asset])).digest('hex');
function credential(config:KoboConfig,id:string){
  return id+'.'+createHmac('sha256',config.token).update('astrea.kobo.ingreso.v1:'+id).digest('hex');
}
export function verifyKoboNotification(config:KoboConfig,value:unknown){
  if(typeof value!=='string'||!/^\w{64}\.\w{64}$/.test(value))return null;
  const id=value.slice(0,64);
  return timingSafeEqual(Buffer.from(value),Buffer.from(credential(config,id)))?id:null;
}

async function source(ctx:Context,tenantId:string,surveyId:string){
  checkScope(ctx.config,tenantId,surveyId);
  const surveyPath='encuestas/'+surveyId,tenantPath='organizaciones/'+tenantId;
  const docs=await surveyStore(ctx).read([surveyPath,tenantPath]);
  const survey=docs.get(surveyPath)?.data;
  if(!survey||docs.get(tenantPath)?.data.active!==true||survey.tenantId!==tenantId||survey.id!==surveyId||
    survey.source!=='kobo'||!validAssetUid(survey.externalId)||!survey.ownerId||!survey.createdAt)throw denied();
  const def=survey.definition as SurveyDefinition;
  if(!Array.isArray(def?.questions)||def.externalId&&def.externalId!==survey.externalId)throw denied();
  const src={tenantId,surveyId,asset:survey.externalId};
  return {src,survey,def};
}

export async function connectKobo(ctx:Context,tenantId:string,surveyId:string,enable:boolean){
  const {src,survey}=await source(ctx,tenantId,surveyId);
  const id=serviceId(src),path='recepcion_kobo/'+id,db=surveyStore(ctx);
  const saved=(await db.read([path])).get(path);
  const name='Astrea '+id.slice(0,16);
  const hooksPath='/api/v2/assets/'+src.asset+'/hooks/';
  const hooks=await koboRequest(ctx.config,hooksPath+'?format=json&limit=100',{},ctx) as {results:Hook[];next?:string};
  if(!Array.isArray(hooks.results))throw new KoboError('Kobo no devolvió la lista de servicios.',502);
  const matches=hooks.results.filter(h=>h.name===name&&h.endpoint===endpoint);
  if(matches.length>1||(!matches.length&&hooks.next))throw new KoboError('Revise los servicios de esta encuesta en Kobo antes de activar la recepción.',409);
  const proof=credential(ctx.config,id);
  const valid=(item?:Hook)=>!!item&&item.active===true&&item.endpoint===endpoint&&item.export_type==='json'&&
    Array.isArray(item.subset_fields)&&item.subset_fields.length===fields.length&&fields.every(f=>item.subset_fields.includes(f))&&
    item.settings?.custom_headers?.[headerName]===proof;
  const ready=!!saved&&saved.data.active===true&&saved.data.ownerId===survey.ownerId&&saved.data.createdAt===survey.createdAt&&
    saved.data.asset===src.asset&&saved.data.surveyId===surveyId&&saved.data.tenantId===tenantId;
  if(!enable)return {active:ready&&valid(matches[0])};
  if(!ready){
    await db.commit([{update:{name:db.root+'/'+path,fields:encodeFields({...src,ownerId:survey.ownerId,createdAt:survey.createdAt,
      active:true,enabledAt:new Date()})},currentDocument:saved?{updateTime:saved.updateTime}:{exists:false}}]);
  }
  if(!valid(matches[0])){
    const previous=matches[0];
    if(previous&&!validAssetUid(previous.uid))throw denied();
    const body={name,active:true,endpoint,export_type:'json',auth_level:'no_auth',email_notification:false,
      subset_fields:fields,settings:{custom_headers:{[headerName]:proof}}};
    const result=await koboRequest(ctx.config,hooksPath+(previous?previous.uid+'/':''),{
      method:previous?'PATCH':'POST',body:JSON.stringify(body),
    },{fetchImpl:ctx.fetchImpl,retry:false}) as Hook;
    if(!valid(result))throw new KoboError('Kobo no confirmó la activación. Compruebe el estado del servicio.',502);
  }
  return {active:true};
}

function submissionId(body:Record<string,unknown>){
  const id=body._id;
  if((typeof id==='string'||typeof id==='number')&&/^[1-9]\d{0,17}$/.test(String(id)))return String(id);
  return '';
}

async function persist(ctx:Context,src:Source,externalId:string,answer:Record<string,unknown>,capture?:SurveyCapture){
  const db=surveyStore(ctx);
  const {tenantId,surveyId,asset}=src;
  const sid='encuestas/'+surveyId,id=surveyId+'--kobo-'+externalId,path='respuestas_encuesta/'+id;
  for(let attempt=0;attempt<3;attempt++){
    const docs=await db.read([sid,path]);
    const parent=docs.get(sid),existing=docs.get(path);
    if(!parent||parent.data.source!=='kobo'||parent.data.externalId!==asset||parent.data.tenantId!==tenantId)throw denied();
    if(existing){
      if(existing.data.tenantId!==tenantId||existing.data.surveyId!==surveyId||existing.data.externalId!==externalId||existing.data.source!=='kobo')throw denied();
      return false;
    }
    const now=new Date().toISOString();
    const lastSync={at:now,received:1,imported:1,origin:'Recepción automática de Kobo'};
    // El punto de captura va aparte y solo si la encuesta guardada tiene el control de campo activo.
    const control=fieldControlOf((parent.data.definition||{}) as SurveyDefinition);
    const point=control?cleanCapture(capture):undefined;
    try{
      await db.commit([
        {update:{name:db.root+'/'+path,fields:encodeFields({...answer,id,surveyId,tenantId,createdAt:now})},currentDocument:{exists:false}},
        ...(point?[{update:{name:db.root+'/capturas_encuesta/'+id,fields:encodeFields({...point,id,surveyId,tenantId,source:'kobo',
          submittedAt:answer.submittedAt,receivedAt:new Date()})}}]:[]),
        {update:{name:db.root+'/'+sid,fields:encodeFields({lastSync,revision:Number(parent.data.revision)+1,updatedAt:now})},
          updateMask:{fieldPaths:['lastSync','revision','updatedAt']},currentDocument:{updateTime:parent.updateTime}},
      ]);
      return true;
    }catch(e){if(!(e instanceof KoboError)||e.status!==409||attempt===2)throw e;}
  }
  throw new KoboError('No fue posible registrar el envío.',503);
}

export async function receiveKobo(ctx:Context,id:string,body:Record<string,unknown>){
  if(!/^[a-f0-9]{64}$/.test(id))throw denied();
  const path='recepcion_kobo/'+id;
  const binding=(await surveyStore(ctx).read([path])).get(path)?.data;
  if(!binding||binding.active!==true)throw denied();
  const {src,def,survey}=await source(ctx,String(binding.tenantId),String(binding.surveyId));
  if(serviceId(src)!==id||src.asset!==binding.asset||survey.ownerId!==binding.ownerId||survey.createdAt!==binding.createdAt)throw denied();
  const {asset,surveyId,tenantId}=src;
  let externalId=submissionId(body);
  const base='/api/v2/assets/'+asset+'/data/';
  const uuid=typeof body._uuid==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(body._uuid)?body._uuid:'';
  if(!externalId&&!uuid)throw new KoboError('No se recibió una referencia válida.',422);
  // El aviso solo identifica el envío. Los campos se vuelven a leer desde Kobo.
  const raw=externalId?await koboRequest(ctx.config,base+externalId+'/?format=json',{},ctx) as Record<string,unknown>:
    (await koboRequest(ctx.config,base+'?format=json&limit=1&query='+encodeURIComponent(JSON.stringify({_uuid:uuid})),{},ctx) as {results:Record<string,unknown>[]}).results?.[0];
  if(!raw||!submissionId(raw)||externalId&&submissionId(raw)!==externalId||uuid&&raw._uuid!==uuid)throw denied();
  externalId=submissionId(raw);
  const {survey:original}=await getKoboForm(ctx.config,asset,ctx);
  const parsed=await toSurveyResponse(raw,original,{source:'kobo',hash:householdHash(ctx.config,asset)});
  if(!parsed)throw denied();
  const {capture,...row}=applySavedPrivacy(def,parsed);
  for(const [key] of Object.entries(row.answers))if(isPersonalField(key)||!def.questions.some(q=>q.name===key))delete row.answers[key];
  const inserted=await persist(ctx,src,externalId,row,capture);
  if(['nombre_encuestado','ubicacion_gps'].every(key=>def.questions.some(q=>q.name===key))){
    const result=await surveyFollowUp({...ctx,tenantId,userId:'kobo-automatico',admin:true},{action:'register',surveyId,ids:[externalId]});
    if(result.cards[0]?.problem)throw new KoboError('La constancia necesita un reintento.',503);
  }
  return {inserted};
}
