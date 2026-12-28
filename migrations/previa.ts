// Instalación puntual del XLSForm sin respuestas. Nunca se sustituyen proyectos ni se cambian permisos.
import {createHash} from 'node:crypto';
import {koboConfig,koboRequest,KoboError,validAssetUid} from '../src/server/kobo.js';
import {hasPavingSchema,isPavingName} from '../src/server/pavingIdentity.js';
import {readPaving,pavingEnabled} from '../src/server/pavingKobo.js';
import {form,checksum,expected} from './form.js';
const env=process.env;
const delay=(t:number)=>new Promise(r=>setTimeout(r,t));
let stage='inicio';
async function run(){
  const cfg=koboConfig();
  if(!cfg||cfg.tenants.size!==1||cfg.server!=='https://kf.kobotoolbox.org'||env.KOBO_PAVING_UID)return console.info('PAVIMENTO revisar-conexion');
  const tenant=[...cfg.tenants][0];
  if(!pavingEnabled(cfg,tenant))throw Error();
  const headers={Authorization:'Token '+cfg.token,Accept:'application/json'};
  const query=async(path:string)=>await koboRequest(cfg,'/api/v2/'+path) as any;
  const send=async(path:string,init:RequestInit={})=>{
    const r=await fetch(cfg.server+path,{...init,headers:{...headers,...init.headers},signal:AbortSignal.timeout(35000),redirect:'manual'});
    console.info('PAVIMENTO',stage,r.status);
    if(!r.ok)throw Error();
    return await r.json() as any;
  };
  stage='titular';
  const owner=(await send('/me/')).username;
  if(!owner||typeof owner!=='string')throw Error();
  stage='catalogo';
  const catalog=await query('assets/?asset_type=survey&limit=100&ordering=-date_modified&offset=0');
  if(catalog.next||catalog.results?.length!==catalog.count||catalog.count>3||catalog.count<2)throw Error();
  const detail=async(uid:string)=>{
    if(!validAssetUid(uid))throw Error();
    const a=await query('assets/'+uid+'/');
    if(a.asset_type!=='survey'||a.uid!==uid)throw Error();
    return a;
  };
  let found='';
  for(const item of catalog.results){
    const a=await detail(item.uid),q=a.content?.survey||[],keys=new Set(q.map((r:any)=>r.name||r.$autoname));
    if(hasPavingSchema(a)&&keys.has('zona_gps')&&keys.has('q11_profesional')&&!found){found=a.uid;continue;}
    if(isPavingName(a.name)||keys.has('q01_conoce')||!keys.has('q08_general'))throw Error();
  }
  if(!found){
    if(catalog.count!==2)throw Error();
    stage='importar';
    const raw=Buffer.from(form,'base64');
    if(createHash('sha256').update(raw).digest('hex')!==checksum)throw Error();
    const data=new FormData(),name='Encuesta_Previa_Pavimentacion_Astrea.xlsx';
    data.set('library','false');data.set('desired_type','survey');data.set('name',name);
    data.set('file',new Blob([new Uint8Array(raw)],{type:'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'}),name);
    const job=await send('/api/v2/imports/',{method:'POST',body:data});
    if(!validAssetUid(job.uid))throw Error();
    stage='procesar';
    for(let i=0;i<20;i++){
      await delay(1600);
      const result=await query('imports/'+job.uid+'/');
      if(['processing','created'].includes(result.status))continue;
      const items=result.messages?.created;
      if(result.status!=='complete'||items?.length!==1||!validAssetUid(items[0].uid))throw Error();
      found=items[0].uid;break;
    }
    if(!found)throw Error();
  }
  const verify=(a:any)=>{
    stage='titularidad';
    if(a.owner__username!==owner||!a.version_id||a.data_sharing?.enabled||a.parent||!Array.isArray(a.permissions))throw Error();
    const others=a.permissions.filter((p:any)=>p.user!==cfg.server+'/api/v2/users/'+owner+'/');
    console.info('PAVIMENTO permisos-adicionales',others.length,'filas',a.content?.survey?.length,'opciones',a.content?.choices?.length,'titulo',isPavingName(a.name));
    if(others.length)throw Error();
    stage='comparacion';
    const rows=a.content.survey,keys=rows.map((q:any)=>q.name||q.$autoname),q=(key:string)=>rows[keys.indexOf(key)];
    const missing=expected.filter(n=>!keys.includes(n));
    if(!hasPavingSchema(a)||missing.length||a.content.choices?.length!==118||!isPavingName(a.name)){
      console.info('PAVIMENTO faltantes',missing.join(' '));throw Error();
    }
    if(keys.indexOf('ubicacion_gps')!==keys.indexOf('predio')+1||
       q('ubicacion_gps').type!=='geopoint'||q('ubicacion_gps').appearance!=='hide-input'||
       !String(q('ubicacion_gps').relevant).includes('autoriza_gps')||
       !String(q('zona_gps').calculation).includes('autoriza_gps')||
       !String(q('q11_profesional').label).includes('profesional')||
       !String(q('control_total').relevant).includes('total_hogar_declarado'))throw Error();
  };
  let a=await detail(found);
  verify(a);
  const version=a.version_id;
  if(!a.has_deployment&&!a.deployment__active&&!a.deployed_version_id){
    stage='verificacion-concurrente';
    const next=await detail(found);
    if(next.version_id!==version||next.has_deployment||next.deployment__active)throw Error();
    verify(next);
    stage='desplegar';
    await send('/api/v2/assets/'+found+'/deployment/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({active:true,version_id:version})});
  }
  for(let i=0;i<8;i++){
    a=await detail(found);
    if(a.deployment__active&&a.deployment__links?.offline_url)break;
    await delay(1800);
  }
  verify(a);stage='confirmar-publicacion';
  if(!a.deployment__active||!a.has_deployment||a.deployed_version_id!==version||a.version_id!==version)throw Error();
  console.info('PAVIMENTO publicado',found);
  for(const kind of ['offline_url','single_url']){
    const url=String(a.deployment__links?.[kind]||'');
    if(/^https:\/\/[\w.-]+\.kobotoolbox\.org\/[\w/#-]+$/.test(url))console.info('PAVIMENTO',kind,url);
  }
  stage='verificar-tablero';
  const r=await readPaving(cfg,tenant);
  console.info('PAVIMENTO tablero',r.deployed,'gps',r.gps,'borrador',r.draft,'envios',r.summary.received);
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T05:00:00Z')){
  await run().catch(e=>console.info('PAVIMENTO revisar',stage,e instanceof KoboError?e.status:500));
}
