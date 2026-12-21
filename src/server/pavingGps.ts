// Actualización a solicitud del administrador del proyecto existente. No crea formularios ni cambia los permisos.
import {koboRequest,KoboError,type KoboConfig} from './kobo.js';
import {findPaving} from './pavingKobo.js';
import type {PavingAsset} from './pavingIdentity.js';
import type {KoboContent} from '../lib/surveys.js';
type Options=NonNullable<Parameters<typeof findPaving>[1]>;
const note='Solo si usted lo autoriza, registraremos la ubicación GPS de esta visita para ubicar el acceso al predio durante la obra. Puede participar sin dar su ubicación.';
const key=(q:Record<string,unknown>)=>String(q.name||q.$autoname||'');
const gpsFields=['ubicacion_gps','latitud','longitud','precision_metros'];
const hasPoint=(c:KoboContent)=>c.survey?.some(q=>['geopoint','start-geopoint','start_geopoint'].includes(String(q.type)));
const text=(v:unknown)=>String(Array.isArray(v)&&v.length===1?v[0]:typeof v==='string'?v:'');
const blocked=(reason:string):never=>{throw new KoboError(reason,409);};
export function withOptionalGps(source:KoboContent){
  if(hasPoint(source))return undefined;
  const c=structuredClone(source),rows=c.survey!;
  if(!rows?.length||!c.choices?.length||rows.some(q=>gpsFields.includes(key(q))))return blocked('conflicto-campos');
  const names=rows.map(key);
  const idx=(name:string)=>names.indexOf(name);
  const visit=idx('visita'),predio=idx('predio'),start=idx('presentacion');
  if(start<0||visit<=start||predio<=visit||idx('tipo_unidad')!==predio+1||
    !/^begin[ _]group$/.test(String(rows[visit].type))||rows[predio].type!=='text'||
    !/^\s*\$\{participa\}\s*=\s*'si'\s*$/.test(String(rows[visit].relevant))||
    !String(rows[idx('id_unidad')]?.calculation).includes('predio')||
    !String(rows[idx('total_poblacion')]?.calculation).includes('total_femenino')||
    !names.includes('cantidad_f_6')||!names.includes('q13_observaciones')||
    rows.slice(visit+1,predio).some(r=>/(group|repeat)/.test(String(r.type))))return blocked('estructura-diferente');
  const intro=rows[start],before=text(intro.label);
  if(intro.type!=='note'||!before.includes('resultados generales')||!before.includes('voluntari')||before.includes('GPS'))return blocked('revisar-aviso');
  const after=before.trimEnd()+' '+note;
  intro.label=Array.isArray(intro.label)?[after]:after;
  rows.splice(predio+1,0,{
    type:'geopoint',name:'ubicacion_gps',label:['Ubicación GPS del predio (opcional)'],
    hint:['Pida autorización para registrar el punto. Si la persona acepta, pulse el botón de ubicación en el predio y espere la lectura. Si no acepta o no hay señal, continúe sin GPS.'],
    appearance:'hide-input',
  },...gpsFields.slice(1).map((name,i)=>({name,type:'calculate',calculation:
    "if(${ubicacion_gps} != '', selected-at(${ubicacion_gps}, "+[0,1,3][i]+"), '')"})));
  return c;
}
function checkDraft(asset:PavingAsset,expected:KoboContent){
  const rows=asset.content?.survey||[],questions=expected.survey!;
  const index=rows.findIndex(q=>key(q)==='ubicacion_gps');
  if(!asset.version_id||index<=0||key(rows[index-1])!=='predio'||rows[index].type!=='geopoint'||
     rows[index].appearance!=='hide-input'||!['','false','no','0'].includes(String(rows[index].required??''))||
     rows.length!==questions.length||asset.content?.choices?.length!==expected.choices?.length||
     rows.some((r,i)=>key(r)!==key(questions[i])||r.type!==questions[i].type||
        ['constraint','relevant','calculation','select_from_list_name','label','hint'].some(k=>text(r[k])!==text(questions[i][k]))))
    return blocked('validacion-posterior');
}

export async function installGps(config:KoboConfig,options:Options={},expectedVersion?:string){
  const a=await findPaving(config,options);
  if(expectedVersion!==undefined&&(!expectedVersion||a.version_id!==expectedVersion))return blocked('cambio-concurrente');
  const content=a.content!;
  if(hasPoint(content))return a.version_id===a.deployed_version_id&&a.deployment__active?'gps-existente':'gps-borrador';
  if(expectedVersion!==undefined&&!a.deployment__active)return blocked('proyecto-inactivo');
  if(!a.version_id||!a.owner__username)return blocked('sin-identidad');
  if(a.has_deployment&&(!a.deployment__active||a.version_id!==a.deployed_version_id))return blocked('borrador-o-archivo');
  if(a.deployment__active&&a.version_id!==a.deployed_version_id)return blocked('version-en-edicion');
  const me=await koboRequest(config,'/api/v2/me/',{},options) as {username:string};
  if(!me.username||a.owner__username!==me.username)return blocked('verificar-titular');
  const edited=withOptionalGps(content);
  if(!edited)return 'gps-existente';
  const path='/api/v2/assets/'+a.uid+'/';
  const current=async()=>await koboRequest(config,path,{},options) as PavingAsset;
  const latest=await current();
  if(latest.uid!==a.uid||latest.version_id!==a.version_id||latest.deployed_version_id!==a.deployed_version_id||
     latest.deployment__active!==a.deployment__active||latest.owner__username!==me.username||
     JSON.stringify(latest.content)!==JSON.stringify(content))return blocked('cambio-concurrente');
  const write=async(pathname:string,body:unknown,stage:string)=>{
    try{await koboRequest(config,pathname,{method:'PATCH',body:JSON.stringify(body)},{...options,retry:false});}
    catch(err){return blocked(stage+'-'+(err instanceof KoboError?err.status:'error'));}
  };
  await write(path,{content:edited},'edicion');
  const draft=await current();
  if(draft.uid!==a.uid||draft.version_id===a.version_id||draft.deployed_version_id!==a.deployed_version_id||
     draft.owner__username!==me.username||draft.deployment__active!==a.deployment__active)return blocked('revisar-borrador');
  checkDraft(draft,edited);
  if(!a.deployment__active)return 'gps-en-borrador';
  await write(path+'deployment/',{active:true,version_id:draft.version_id},'publicacion');
  const done=await current();
  if(done.uid!==a.uid||!done.deployment__active||done.deployed_version_id!==draft.version_id||
     done.version_id!==draft.version_id)return blocked('publicacion-sin-confirmar');
  checkDraft(done,edited);
  return 'gps-publicado';
}
