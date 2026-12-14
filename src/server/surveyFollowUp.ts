import {createHash} from 'node:crypto';
import {FOLLOW_UP_PAGE_SIZE, type FollowUpCard, type FollowUpResult} from '../lib/surveyFollowUp.js';
import type {SurveyDefinition,SurveyResponse} from '../lib/surveys.js';
import {decodeFields,encodeFields} from './requestAgent.js';
import {KoboError,koboFollowUpFields,validAssetUid,type KoboConfig} from './kobo.js';

type Context={
  projectId:string; databaseId:string; token:string; userId:string; admin:boolean;
  tenantId:string; config:KoboConfig; fetchImpl?:typeof fetch; origin?:string;
};
type Doc={name:string;fields:Parameters<typeof decodeFields>[0];updateTime:string};
type Snapshot={data:Record<string,unknown>;updateTime:string};
const invalid=()=>new KoboError('Verifique la encuesta y la referencia del envío.',422);
const denied=()=>new KoboError('El seguimiento individual requiere administración global y una organización autorizada.',403);
const stale=()=>new KoboError('La constancia o la respuesta cambió. Actualice la lista y vuelva a intentarlo.',409);
const permissions='permisos_seguimiento_encuesta';
const policy='seguimiento-encuesta-v1';

/** Usa el token de la sesión. La colección privada está cubierta solo por la regla de administrador global. */
function store(ctx:Context){
  const root='projects/'+ctx.projectId+'/databases/'+ctx.databaseId+'/documents';
  const base=(ctx.origin||'https://firestore.googleapis.com')+'/v1/'+root;
  const post=async(op:string,body:unknown)=>{
    const response=await (ctx.fetchImpl??fetch)(base+':'+op,{
      method:'POST',headers:{Authorization:'Bearer '+ctx.token,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(12000),
    });
    if(response.status===403)throw denied();
    if([400,409,412].includes(response.status))throw stale();
    if(!response.ok)throw new KoboError('No se pudo verificar la constancia en línea.',503);
    return response.json();
  };
  async function read(paths:string[]){
    const rows=await post('batchGet',{documents:paths.map(p=>root+'/'+p)}) as {found?:Doc;missing?:string}[];
    const docs=new Map<string,Snapshot>();
    const seen=new Set<string>();
    for(const item of rows){
      const path=(item.found?.name||item.missing||'').slice(root.length+1);
      seen.add(path);
      if(item.found)docs.set(path,{data:decodeFields(item.found.fields),updateTime:item.found.updateTime});
    }
    if(paths.some(p=>!seen.has(p)))throw new KoboError('No se completó la lectura de permisos.',503);
    return docs;
  }
  async function write(id:string,data:Record<string,unknown>,previous?:Snapshot){
    const path=root+'/'+permissions+'/'+id;
    const fields=encodeFields(data);
    await post('commit',{writes:[
      {update:{name:path,fields},currentDocument:previous?{updateTime:previous.updateTime}:{exists:false}},
      {update:{name:path+'/historial/'+data.revision,fields},currentDocument:{exists:false}},
    ]});
  }
  return {read,write};
}

export async function surveyFollowUp(ctx:Context,body:Record<string,unknown>):Promise<FollowUpResult>{
  const {tenantId,config}=ctx;
  if(!ctx.admin||!config.tenants.has(tenantId))throw denied();
  const {surveyId,action}=body;
  if(typeof surveyId!=='string'||!surveyId.startsWith(tenantId+'--enc-')||!/^[-\w]{1,180}$/.test(surveyId))throw invalid();
  if(!['list','detail','grant','revoke'].includes(String(action))||typeof action!=='string')throw invalid();
  const ids=action==='list'?body.ids:[body.id];
  if(!Array.isArray(ids)||!ids.length||ids.length>FOLLOW_UP_PAGE_SIZE||new Set(ids).size!==ids.length||
    !ids.every(id=>typeof id==='string'&&/^\d{1,18}$/.test(id)))throw invalid();

  const db=store(ctx);
  const path='encuestas/'+surveyId;
  const refs=ids.map((id:string)=>{
    const key=surveyId+'--kobo-'+id;
    return {id,key,response:'respuestas_encuesta/'+key,permit:permissions+'/'+key};
  });
  const docs=await db.read([path,...refs.flatMap(r=>[r.response,r.permit])]);
  const survey=docs.get(path)?.data;
  if(!survey||survey.tenantId!==tenantId||survey.id!==surveyId||survey.source!=='kobo'||!validAssetUid(survey.externalId))throw denied();
  const asset=survey.externalId;
  const definition=survey.definition as SurveyDefinition;
  if(!Array.isArray(definition?.questions)||definition.externalId&&definition.externalId!==asset)throw invalid();
  const fields=new Set(definition.questions.map(q=>q.name));
  if(!fields.has('nombre_encuestado')||!fields.has('ubicacion_gps'))throw invalid();
  const cards=await Promise.all(refs.map(async({id,key,response,permit}):Promise<FollowUpCard>=>{
    const raw=docs.get(response)?.data;
    if(!raw||raw.tenantId!==tenantId||raw.surveyId!==surveyId||raw.source!=='kobo'||raw.id!==key||raw.externalId!==id)throw denied();
    const row=raw as SurveyResponse;
    const previous=docs.get(permit),saved=previous?.data;
    const revision=Number(saved?.revision??0);
    const binding=createHash('sha256').update(JSON.stringify([tenantId,surveyId,asset,id,row.submittedAt,row.householdKey||''])).digest('hex');
    const active=saved?.state==='active'&&saved?.policy===policy&&saved?.binding===binding&&saved?.confirmed===true
      &&saved?.tenantId===tenantId&&saved?.surveyId===surveyId&&saved?.externalId===id&&typeof saved.evidence==='string'
      &&saved.evidence.length>=6&&(saved.phone===true||saved.visit===true);
    const excluded=Array.isArray(survey.excludedIds)&&survey.excludedIds.some(value=>value===key||value===id);
    if(action==='grant'||action==='revoke'){
      if(body.revision!==revision)throw stale();
      const grant=action==='grant';
      const evidence=typeof body.evidence==='string'?body.evidence.trim():'';
      if(grant&&(excluded||active||body.confirmed!==true||evidence.length<6||evidence.length>160||
        typeof body.phone!=='boolean'||typeof body.visit!=='boolean'||(!body.phone&&!body.visit))) {
        throw new KoboError('Confirme la autorización, su referencia y al menos un canal.',422);
      }
      if(!grant&&saved?.state!=='active')throw stale();
      const state=grant?'active':'revoked';
      await db.write(key,{
        tenantId,surveyId,externalId:id,binding,policy,state,revision:revision+1,
        recordedBy:ctx.userId,recordedAt:new Date(),confirmed:grant,
        evidence:grant?evidence:'',phone:grant&&body.phone===true,visit:grant&&body.visit===true,
      },previous);
      return {id,state,revision:revision+1};
    }
    if(excluded)throw denied();
    if(!active)return {id,revision,state:saved?.state==='revoked'?'revoked':'pending'};
    const card:FollowUpCard={id,revision,state:'active',visitAllowed:saved.visit===true,phoneAllowed:saved.phone===true};
    try{
      const detail=action==='detail';
      const contact=await koboFollowUpFields(config,asset,definition,row,
        {phone:detail&&!!card.phoneAllowed,visit:detail&&!!card.visitAllowed},{fetchImpl:ctx.fetchImpl});
      return {...card,...contact};
    }catch(error){
      return {...card,problem:error instanceof KoboError&&error.status===409?error.message:'No se pudo consultar la ficha en Kobo. Vuelva a intentarlo.'};
    }
  }));
  // Una revocación concurrente con la consulta a Kobo descarta la respuesta en tránsito.
  if(action==='list'||action==='detail'){
    const paths=refs.filter((_,i)=>cards[i].state==='active').flatMap(r=>[r.permit,r.response]);
    if(paths.length){
      paths.push(path);
      const latest=await db.read(paths);
      if(paths.some(p=>latest.get(p)?.updateTime!==docs.get(p)?.updateTime))throw stale();
    }
  }
  return {cards};
}
