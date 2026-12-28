import {koboRequest, KoboError, validAssetUid, type KoboConfig} from './kobo.js';
import {hasPavingSchema, hasPrintedLayout, printedLayout, isPavingName, type PavingAsset} from './pavingIdentity.js';
import {LEGACY_FIELDS, PRINTED_FIELDS, summarizePaving, type PavingZone} from './pavingSummary.js';
import {visitPoint} from '../lib/surveyFollowUp.js';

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
      const matchesDesign=hasPavingSchema(asset)&&['q02_medios','q05_medidas','q06_garaje','q07_acueducto',
        'q08_alcantarillado','q10_categoria','q13_observaciones','control_total','cantidad_m_6','cantidad_f_6'].every(k=>names.has(k));
      if(!matchesDesign&&!matchesText&&!hasPrintedLayout(asset.content)&&![settings?.id_string,settings?.form_id].includes('astrea_previa_pavimentacion')&&!isPavingName(settings?.form_title))continue;
      if(!hasPavingSchema(asset))throw mismatch();
      if(found)throw ambiguous();
      found=asset;
    }
  }
  if(!found)throw new KoboError('La encuesta previa de pavimentación no figura en la cuenta de Kobo conectada. Revise el proyecto y sus permisos.',404);
  return found;
}

// Se consultan únicamente las referencias autorizadas de zonas con varias visitas.
// Los pares se comparan dentro del servidor, sin guardar ubicaciones ni identificadores en el resultado.
async function compareZones(config:KoboConfig,asset:PavingAsset,byZone:Map<PavingZone,string[]>,options:Options){
  const byId=new Map<string,PavingZone>();
  const groups=new Map<PavingZone,Map<string,number>>();
  const available=asset.deployment__active&&asset.version_id&&asset.version_id===asset.deployed_version_id&&
    asset.content?.survey?.some(q=>(q.name||q.$autoname)==='ubicacion_gps'&&q.type==='geopoint');
  for(const [zone,ids] of byZone){
    zone.pointCounts=Array(zone.count).fill(1);
    if(zone.count===1)continue;
    zone.unverified=true;
    if(!available||!ids.every(id=>/^[1-9]\d{0,17}$/.test(id)))continue;
    groups.set(zone,new Map());
    for(const id of ids)byId.set(id,zone);
  }
  const ids=[...byId.keys()];
  const fields=encodeURIComponent(JSON.stringify(['_id','visita/ubicacion_gps']));
  const legacy='"inicio/participa":"si","visita/tipo_registro":"campo"';
  const eligible=hasPrintedLayout(asset.content)
    ? '"$or":[{"visita/formato_impreso":"'+printedLayout+'"},{'+legacy+'}]'
    : legacy;
  for(let i=0;i<ids.length;i+=150){
    const batch=ids.slice(i,i+150);
    // Comprobar los permisos otra vez en Kobo si se modificó un envío entre las dos lecturas.
    const query=encodeURIComponent('{"_id":{"$in":['+batch.join(',')+']},"visita/autoriza_gps":"si",'+eligible+'}');
    const route='/api/v2/assets/'+asset.uid+'/data/?format=json&limit=150&fields='+fields+'&query='+query;
    const pending=new Set(batch);
    try{
      let count:number|undefined;
      for(;;){
        const start=batch.length-pending.size;
        const page=await koboRequest(config,route+'&start='+start,{},{...options,retry:false}) as Page<Record<string,unknown>>;
        if(!Array.isArray(page?.results)||!Number.isSafeInteger(page.count)||page.count>batch.length||
           page.count<start+page.results.length||(count!==undefined&&page.count!==count))throw Error();
        count=page.count;
        for(const row of page.results){
          const id=String(row?._id);
          if(!pending.delete(id)||(typeof row._id!=='string'&&!Number.isSafeInteger(row._id)))throw Error();
          const zone=byId.get(id)!;
          const point=visitPoint(row['visita/ubicacion_gps']);
          // El redondeo comprueba la zona autorizada. La igualdad usa ambos números originales.
          if(!point||Math.round(point.latitude*100)/100!==zone.latitude||Math.round(point.longitude*100)/100!==zone.longitude)continue;
          const key=point.latitude+','+point.longitude;
          const counts=groups.get(zone)!;
          counts.set(key,(counts.get(key)||0)+1);
        }
        if(batch.length-pending.size===count)break;
        if(!page.next||!page.results.length)throw Error();
      }
    }catch{
      // Ante un corte incompleto se conservan el total de la zona y las visitas por separado.
      for(const id of batch)groups.delete(byId.get(id)!);
      break;
    }
  }
  for(const [zone,counts] of groups){
    const sizes=[...counts.values()];
    if(sizes.reduce((sum,n)=>sum+n,0)!==zone.count)continue;
    zone.pointCounts=sizes.sort((a,b)=>b-a);
    delete zone.unverified;
  }
}

export async function readPaving(config:KoboConfig,tenantId:string,options:Options&{compareGps?:boolean}={}){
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
  // Kobo puede recibir envíos sin conexión de la versión anterior. Para el mapa
  // y los totales solo se necesitan sus claves técnicas y conteos de población.
  const legacyControl=['inicio/participa','visita/tipo_registro','visita/tipo_unidad','visita/id_unidad','visita/numero_hogar'];
  const selected=hasPrintedLayout(asset.content)
    ? [...new Set([...PRINTED_FIELDS,...legacyControl,...LEGACY_FIELDS.filter(f=>f.startsWith('poblacion/'))])]
    : LEGACY_FIELDS.filter(path=>!optional.includes(path)||known.has(path.split('/')[1]));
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
  const byZone=new Map<PavingZone,string[]>();
  const summary=summarizePaving(rows,options.compareGps===true?(zone,id)=>{
    const refs=byZone.get(zone);
    if(refs)refs.push(id);else byZone.set(zone,[id]);
  }:undefined);
  if(byZone.size)await compareZones(config,asset,byZone,options);
  return {asOf:new Date().toISOString(),deployed,gps,draft,updateVersion,collectUrl,summary};
}
