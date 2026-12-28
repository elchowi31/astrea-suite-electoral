import {createHash,createHmac,timingSafeEqual} from 'node:crypto';
import {KoboError,koboRequest,validAssetUid,type KoboConfig} from './kobo.js';
import type {receptionContext} from './koboReception.js';
import {findPaving,pavingEnabled} from './pavingKobo.js';
import {encodeFields} from './requestAgent.js';
import {surveyStore} from './surveyFollowUp.js';

type Context=Awaited<ReturnType<typeof receptionContext>>;
type Options=NonNullable<Parameters<typeof findPaving>[1]>;
type Hook={
  uid?:string; name:string; active:boolean; endpoint:string; export_type:string; subset_fields:string[];
  settings?:{custom_headers?:Record<string,string>};
};
const endpoint='https://astrea-suite-electoral.vercel.app/api/kobo/pavimentacion/aviso';
const header='X-Astrea-Kobo';
const fields=['_id','_uuid'];
const denied=()=>new KoboError('El aviso no corresponde a la organización habilitada.',403);
const conflict=()=>new KoboError('Revise los servicios de la encuesta previa antes de activar los avisos.',409);

function selectedTenant(config:KoboConfig):string|null{
  const allowed=[...config.tenants].filter(id=>/^[a-zA-Z0-9_-]{1,120}$/.test(id)&&pavingEnabled(config,id));
  return allowed.length===1&&config.token?allowed[0]:null;
}

// Credencial exclusiva de este receptor. La organización siempre se determina en el servidor.
function proof(config:KoboConfig,tenantId:string){
  return createHmac('sha256',config.token).update('astrea.kobo.pavimentacion.aviso.v1:')
    .update(JSON.stringify([config.server,tenantId])).digest('hex');
}

export function verifyPavingSignal(config:KoboConfig,value:unknown):string|null{
  if(typeof value!=='string'||value.length!==64||!/^[a-f0-9]+$/.test(value))return null;
  const tenantId=selectedTenant(config);
  if(!tenantId)return null;
  return timingSafeEqual(Buffer.from(value),Buffer.from(proof(config,tenantId)))?tenantId:null;
}

/** Se ejecuta al configurar la encuesta. No se solicitan envíos ni se modifican otros servicios. */
export async function connectPavingSignal(config:KoboConfig,options:Options={}):Promise<{active:true}>{
  const tenantId=selectedTenant(config);
  if(!tenantId)throw denied();
  try{
    const asset=await findPaving(config,options);
    const zones=asset.content?.survey?.filter(q=>(q.name||q.$autoname)==='zona_gps')||[];
    if(!validAssetUid(asset.uid)||!asset.version_id||asset.deployed_version_id!==asset.version_id||
       asset.deployment__active!==true||zones.length!==1||zones[0].type!=='calculate'){
      throw new KoboError('Se necesita la encuesta publicada con el cálculo de cobertura por zonas.',409);
    }
    const me=await koboRequest(config,'/me/',{},options) as {username?:string};
    if(!me?.username||asset.owner__username!==me.username)throw denied();
    const name='Astrea cobertura '+createHash('sha256').update(JSON.stringify([tenantId,asset.uid])).digest('hex').slice(0,16);
    const base='/api/v2/assets/'+asset.uid+'/hooks/';
    const valid=(hook:Hook)=>hook?.name===name&&hook.endpoint===endpoint&&hook.active===true&&hook.export_type==='json'&&
      Array.isArray(hook.subset_fields)&&hook.subset_fields.length===fields.length&&fields.every(f=>hook.subset_fields.includes(f))&&
      verifyPavingSignal(config,hook.settings?.custom_headers?.[header])===tenantId;
    let previous:Hook|undefined;
    let offset=0;
    for(;;){
      const page=await koboRequest(config,base+'?format=json&limit=100&offset='+offset,{},options) as {results:Hook[];next?:string};
      if(!Array.isArray(page?.results))throw conflict();
      for(const hook of page.results){
        if(hook.name!==name&&hook.endpoint!==endpoint)continue;
        if(previous||hook.name!==name||hook.endpoint!==endpoint)throw conflict();
        previous=hook;
      }
      if(!page.next)break;
      offset+=page.results.length;
      if(!page.results.length||offset>=2000)throw conflict();
    }
    if(previous&&valid(previous))return {active:true};
    if(previous&&!validAssetUid(previous.uid))throw conflict();
    const body={name,active:true,endpoint,export_type:'json',auth_level:'no_auth',email_notification:false,
      subset_fields:fields,settings:{custom_headers:{[header]:proof(config,tenantId)}}};
    // Si se pierde la respuesta de alta, un nuevo intento empieza consultando el catálogo.
    const result=await koboRequest(config,base+(previous?previous.uid+'/':''),{
      method:previous?'PATCH':'POST',body:JSON.stringify(body),
    },{...options,retry:false}) as Hook;
    if(!valid(result))throw new KoboError('Kobo no confirmó la configuración del aviso de cobertura.',502);
    return {active:true};
  }catch(error){
    if(error instanceof KoboError)throw error;
    throw new KoboError('No se pudo verificar el servicio de avisos de Kobo.',502);
  }
}

/** Marca única para actualizar el tablero. No contiene la referencia recibida ni datos de la visita. */
export async function touchPavingSignal(ctx:Context,tenantId:string){
  if(!tenantId||tenantId!==selectedTenant(ctx.config))throw denied();
  const db=surveyStore(ctx);
  const org='organizaciones/'+tenantId;
  const path='fuentes_estadisticas/'+tenantId+'--cobertura-obra';
  try{
    const docs=await db.read([org,path]);
    const organization=docs.get(org)?.data,existing=docs.get(path)?.data;
    if(organization?.active!==true||(organization.tenantId!==undefined&&organization.tenantId!==tenantId))throw denied();
    if(existing&&(existing.tenantId!==tenantId||Object.keys(existing).some(k=>k!=='tenantId'&&k!=='updatedAt')))throw denied();
    await db.commit([{update:{name:db.root+'/'+path,fields:encodeFields({tenantId,updatedAt:new Date()})}}]);
    return {updated:true};
  }catch(error){
    if(error instanceof KoboError&&error.status===403)throw denied();
    throw new KoboError('No fue posible actualizar la marca de cobertura.',503);
  }
}

export async function receivePavingSignal(ctx:Context,tenantId:string,payload:Record<string,unknown>){
  if(!tenantId||tenantId!==selectedTenant(ctx.config))throw denied();
  const malformed=()=>new KoboError('El aviso de Kobo no incluye una referencia válida.',422);
  if(!payload||typeof payload!=='object'||Array.isArray(payload))throw malformed();
  // Kobo puede añadir metadatos. Solo comprobar si hay una referencia válida e ignorar el resto.
  const id=payload._id,uuid=payload._uuid;
  const hasId=Object.hasOwn(payload,'_id')&&(
    typeof id==='number'&&Number.isSafeInteger(id)&&id>0||typeof id==='string'&&/^[1-9]\d{0,17}$/.test(id));
  const hasUuid=Object.hasOwn(payload,'_uuid')&&typeof uuid==='string'&&/^[a-zA-Z0-9-]{8,80}$/.test(uuid);
  if(!hasId&&!hasUuid)throw malformed();
  return touchPavingSignal(ctx,tenantId);
}
