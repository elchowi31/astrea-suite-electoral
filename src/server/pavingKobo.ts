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
  async function detail(uid:string){
    const asset=await koboRequest(config,'/api/v2/assets/'+uid+'/',{},options) as PavingAsset;
    if(asset?.uid!==uid||asset.asset_type!=='survey')throw new KoboError('Kobo no confirmó la identidad de la encuesta.',409);
    return asset;
  }
  const mismatch=()=>new KoboError('El formulario encontrado no coincide con las preguntas de la encuesta previa de Astrea.',422);
  const ambiguous=()=>new KoboError('Hay varias encuestas previas de pavimentación en Kobo. Revise los proyectos antes de continuar.',409);
  const assigned=process.env.KOBO_PAVING_UID?.trim();
  if(assigned){
    if(!validAssetUid(assigned))throw mismatch();
    const asset=await detail(assigned);
    if(!hasPavingSchema(asset))throw mismatch();
    return asset;
  }
  const catalog=new Map<string,PavingAsset>();
  let start=0;
  for(;;){
    const page=await koboRequest(config,'/api/v2/assets/?asset_type=survey&limit=100&ordering=-date_modified&offset='+start,{},options) as Page<PavingAsset>;
    if(!Array.isArray(page?.results))throw new KoboError('Kobo no devolvió el catálogo de encuestas.');
    for(const row of page.results){
      if(validAssetUid(row.uid)&&(!row.asset_type||row.asset_type==='survey'))catalog.set(row.uid,row);
    }
    if(!page.next)break;
    start+=page.results.length;
    if(!page.results.length||start>=2000)throw new KoboError('No se pudo revisar el catálogo completo de Kobo.',409);
  }
  const named=[...catalog.values()].filter(row=>isPavingName(row.name));
  if(named.length>1)throw ambiguous();
  if(named.length===1){
    const asset=await detail(named[0].uid);
    if(!hasPavingSchema(asset))throw mismatch();
    return asset;
  }
  // Kobo permite renombrar proyectos sin cambiar el identificador del XLSForm.
  // Si cambia el título, revisar solo el diseño, sin consultar envíos de otros proyectos.
  const uids=[...catalog.keys()];
  if(uids.length>40)throw new KoboError('Se necesita el identificador del proyecto de Kobo para distinguir la encuesta.',409);
  let found:PavingAsset|undefined;
  for(let i=0;i<uids.length;i+=4){
    const forms=await Promise.all(uids.slice(i,i+4).map(detail));
    for(const asset of forms){
      const settings=Array.isArray(asset.content?.settings)?asset.content.settings[0]:asset.content?.settings;
      const intro=asset.content?.survey?.find(q=>(q.name||q.$autoname)==='presentacion');
      const matchesText=String(intro?.label||'').includes('antes de la pavimentación en Astrea')&&hasPavingSchema(asset);
      const names=new Set(asset.content?.survey?.map(q=>q.name||q.$autoname));
      const matchesDesign=hasPavingSchema(asset)&&['q02_medios','q03_acta','q06_garaje','q07_acueducto',
        'q08_alcantarillado','q10_categoria','q13_observaciones','control_total','cantidad_m_6','cantidad_f_6'].every(k=>names.has(k));
      if(!matchesDesign&&!matchesText&&![settings?.id_string,settings?.form_id].includes('astrea_previa_pavimentacion')&&!isPavingName(settings?.form_title))continue;
      if(!hasPavingSchema(asset))throw mismatch();
      if(found)throw ambiguous();
      found=asset;
    }
  }
  if(!found)throw new KoboError('La encuesta previa de pavimentación no figura en la cuenta de Kobo conectada. Revise el proyecto y sus permisos.',404);
  return found;
}

export async function readPaving(config:KoboConfig,tenantId:string,options:Options={}){
  if(!pavingEnabled(config,tenantId))throw new KoboError('Esta organización no tiene habilitado el tablero de pavimentación.',403);
  const asset=await findPaving(config,options);
  const deployed=asset.deployment__active===true;
  const draft=!!asset.deployed_version_id&&asset.deployed_version_id!==asset.version_id;
  const gps=!draft&&deployed&&!!asset.content?.survey?.some(q=>['geopoint','start-geopoint','start_geopoint'].includes(String(q.type)));
  const updateVersion=deployed&&!gps&&!draft&&asset.version_id&&asset.deployed_version_id===asset.version_id?asset.version_id:undefined;
  const rows:Record<string,unknown>[]=[];
  const ids=new Set<string>();
  const known=new Set(asset.content?.survey?.map(q=>q.name||q.$autoname));
  const optional=['visita/precision_metros','visita/zona_gps','visita/autoriza_gps','cierre/q11_profesional'];
  const selected=PAVING_FIELDS.filter(path=>!optional.includes(path)||known.has(path.split('/')[1]));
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
  const link=String(asset.deployment__links?.offline_url||'');
  const collectUrl=deployed&&/^https:\/\/ee(?:\.eu)?\.kobotoolbox\.org\/x\/[a-zA-Z0-9_-]+$/.test(link)?link:undefined;
  return {asOf:new Date().toISOString(),deployed,gps,draft,updateVersion,collectUrl,summary:summarizePaving(rows)};
}
