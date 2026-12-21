import {koboRequest, KoboError, validAssetUid, type KoboConfig} from './kobo.js';
import {hasPavingSchema, isPavingName, type PavingAsset} from './pavingIdentity.js';
import {PAVING_FIELDS, summarizePaving} from './pavingSummary.js';

type Options=NonNullable<Parameters<typeof koboRequest>[3]>;
type Page<T>={count:number;next?:string|null;results:T[]};

// La organización sale de la configuración privada del servidor. Nunca elegir la primera de varias.
export function pavingEnabled(config:KoboConfig,tenantId:string){
  const assigned=process.env.KOBO_PAVING_TENANT_ID?.trim();
  return config.tenants.has(tenantId)&&(assigned?assigned===tenantId:config.tenants.size===1);
}

export async function findPaving(config:KoboConfig,options:Options={}):Promise<PavingAsset>{
  const candidates=new Set<string>();
  let start=0;
  for(;;){
    const page=await koboRequest(config,'/api/v2/assets/?q=asset_type%3Asurvey&limit=100&offset='+start,{},options) as Page<PavingAsset>;
    if(!Array.isArray(page?.results))throw new KoboError('Kobo no devolvió el catálogo de encuestas.');
    for(const row of page.results){
      if(validAssetUid(row.uid)&&row.asset_type==='survey'&&isPavingName(row.name))candidates.add(row.uid);
    }
    if(!page.next)break;
    start+=page.results.length;
    if(!page.results.length||start>=2000)throw new KoboError('No se pudo revisar el catálogo completo de Kobo.',409);
  }
  if(!candidates.size)throw new KoboError('La encuesta previa de pavimentación no figura en la cuenta de Kobo conectada. Revise el proyecto y sus permisos.',404);
  if(candidates.size!==1)throw new KoboError('Hay varias encuestas previas de pavimentación en Kobo. Revise los proyectos antes de continuar.',409);
  const uid=[...candidates][0];
  const asset=await koboRequest(config,'/api/v2/assets/'+uid+'/',{},options) as PavingAsset;
  if(asset?.uid!==uid||!hasPavingSchema(asset))throw new KoboError('El formulario encontrado no coincide con las preguntas de la encuesta previa de Astrea.',422);
  return asset;
}

export async function readPaving(config:KoboConfig,tenantId:string,options:Options={}){
  if(!pavingEnabled(config,tenantId))throw new KoboError('Esta organización no tiene habilitado el tablero de pavimentación.',403);
  const asset=await findPaving(config,options);
  const deployed=asset.deployment__active===true;
  const draft=!!asset.deployed_version_id&&asset.deployed_version_id!==asset.version_id;
  const gps=!draft&&deployed&&!!asset.content?.survey?.some(q=>q.type==='geopoint');
  const rows:Record<string,unknown>[]=[];
  const ids=new Set<string>();
  const selected=PAVING_FIELDS.filter(path=>!path.endsWith('/precision_metros')||asset.content?.survey?.some(q=>(q.name||q.$autoname)==='precision_metros'));
  const fields=encodeURIComponent(JSON.stringify(selected));
  const changed=()=>new KoboError('Kobo actualizó los envíos durante la consulta o entregó un corte incompleto. Pulse Actualizar.',409);
  if(deployed||asset.has_deployment){
    const base='/api/v2/assets/'+asset.uid+'/data/?format=json&limit=500&fields='+fields;
    let count:number|undefined;
    for(;;){
      const page=await koboRequest(config,base+'&start='+rows.length,{},options) as Page<Record<string,unknown>>;
      if(!Number.isSafeInteger(page?.count)||!Array.isArray(page.results)||page.count<0||page.count>50000||
        (count!==undefined&&count!==page.count)||page.count<rows.length+page.results.length)throw changed();
      count=page.count;
      for(const row of page.results){
        const id=String(row?._id??'');
        if(!id||ids.has(id))throw changed();
        ids.add(id);
        rows.push(Object.fromEntries(selected.filter(k=>Object.hasOwn(row,k)).map(k=>[k,row[k]])));
      }
      if(rows.length===count)break;
      if(!page.results.length||!page.next)throw changed();
    }
  }
  return {asOf:new Date().toISOString(),deployed,gps,summary:summarizePaving(rows)};
}
