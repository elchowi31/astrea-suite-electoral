// Operación única de administración de la encuesta previa de Astrea.
// Conserva los nombres XML de las demás preguntas y los permisos ya existentes.
import {koboConfig,koboRequest,KoboError} from '../src/server/kobo.js';
import {hasPavingSchema,isPavingName} from '../src/server/pavingIdentity.js';
import {isDeepStrictEqual as same} from 'node:util';
const uid='aFhqN6WcDExvB3o9stnUH9';
const link='https://ee.kobotoolbox.org/x/Wd3cefpC';
const path='/api/v2/assets/'+uid+'/';
const env=process.env;
let step='inicio';
const log=(...x:unknown[])=>console.info('VISITA28',...x);
const guard=(ok:unknown,tag:string)=>{if(!ok){step=tag;throw Error(tag);}};
const name=(r:any)=>r.name||r.$autoname||'';
const label=(r:any)=>Array.isArray(r?.label)?r.label[0]:r?.label;
const ids='q04_problema q04_otro q05_apoyo q05_medidas q06_garaje q06_vehiculo q07_acueducto q07_alcantarillado q08_acueducto q08_alcantarillado q09_informa q10_conoce_entidad q10_categoria q11_profesional q11_canal q12_expectativa q12_otra q13_observaciones'.split(' ');
function contentFor(source:any){
 const c=structuredClone(source), rows:any[]=c.survey;
 const old=rows.filter(r=>name(r)==='q03_acta');
 if(old.length){
  guard(old.length===1&&label(old[0])==='3. ¿Le informaron sobre la elaboración del acta de vecindad?','pregunta-diferente');
  rows.splice(rows.indexOf(old[0]),1);
 }
 guard(!JSON.stringify(rows).includes('q03_acta'),'dependencias');
 for(const id of ids){
  const r=rows.find(r=>name(r)===id);
  const value=label(r);
  const num=Number(id.slice(1,3)),m=/^(\d+)[ab]?\. /.exec(String(value));
  guard(r&&m&&Number(m[1])===num-(old.length?0:1),'rotulo-'+id);
  if(old.length){
   const updated=String(num-1)+value.slice(m![1].length);
   if(Array.isArray(r.label)){guard(r.label.length===1,'idiomas');r.label[0]=updated;}else r.label=updated;
  }
 }
 const settings=Array.isArray(c.settings)?c.settings[0]:c.settings;
 if(old.length&&String(settings?.version)==='2026122701')settings.version='2026122801';
 return {edited:c,change:!!old.length};
}
function verify(expected:any,actual:any){
 for(const part of ['survey','choices']){
   guard(expected[part].length===actual[part].length,'filas-'+part);
   expected[part].forEach((r:any,i:number)=>{
     const t=actual[part][i];
     for(const key of ['name','type','label','hint','required','constraint','relevant','calculation','select_from_list_name','list_name','appearance']){
       guard(same(r[key]??'',t[key]??''),'revisar-'+part+'-'+i+'-'+key);
     }
   });
 }
}
async function run(){
 const cfg=koboConfig();
 if(!cfg||cfg.tenants.size!==1||cfg.server!=='https://kf.kobotoolbox.org')return log('revisar-conexion');
 const get=async()=>await koboRequest(cfg,path) as any;
 const post=async(url:string,method:string,body:any)=>koboRequest(cfg,url,{method,body:JSON.stringify(body)},{retry:false});
 const anonymous=cfg.server+'/api/v2/users/AnonymousUser/';
 const grant=cfg.server+'/api/v2/permissions/add_submissions/';
 const perms=(a:any)=>a.permissions.filter((p:any)=>p.user===anonymous).map((p:any)=>p.permission);
 const other=(a:any)=>a.permissions.filter((p:any)=>p.user!==anonymous).map((p:any)=>p.user+' '+p.permission).sort();
 step='titular';const me=(await koboRequest(cfg,'/me/')) as any;
 const check=(a:any)=>{
  guard(me.username&&a.owner__username===me.username&&a.uid===uid&&isPavingName(a.name)&&hasPavingSchema(a),'identidad');
  guard(a.deployment__active&&a.version_id&&a.deployment__links?.offline_url===link,'enlace');
  guard(Array.isArray(a.permissions)&&!a.data_sharing?.enabled&&perms(a).every((s:string)=>s===grant),'privacidad');
  guard(a.content.survey.some((r:any)=>name(r)==='ubicacion_gps'&&r.type==='geopoint'&&String(r.relevant).includes('autoriza_gps')),'gps');
 };
 step='consulta';let a=await get();check(a);
 log('estado',a.version_id===a.deployed_version_id,'pregunta3',a.content.survey.some((r:any)=>name(r)==='q03_acta'),'permiso',perms(a).length,'envios',a.deployment__submission_count);
 guard(a.deployed_version_id===a.version_id,'borrador-previo');
 const initial=other(a),count=Number(a.deployment__submission_count);
 const {edited,change}=contentFor(a.content);
 if(change){
   const before=await get();check(before);
   guard(before.version_id===a.version_id&&before.deployed_version_id===a.version_id&&same(a.content,before.content),'cambio-concurrente');
   step='actualizar';
   await post(path,'PATCH',{content:edited});
   step='validar-borrador';
   const draft=await get();check(draft);
   guard(draft.version_id!==before.version_id&&draft.deployed_version_id===before.deployed_version_id,'version');
   log('borrador-guardado');verify(edited,draft.content);
   const next=await get();check(next);
   guard(draft.version_id===next.version_id&&next.deployed_version_id===before.deployed_version_id,'cambio-borrador');
   step='publicacion';
   await post(path+'deployment/','PATCH',{version_id:draft.version_id,active:true});
   a=await get();check(a);
   guard(a.deployed_version_id===draft.version_id&&a.version_id===draft.version_id,'despliegue');
   verify(edited,a.content);log('formulario-publicado');
 }
 step='permiso';
 const current=await get();check(current);
 guard(current.version_id===a.version_id&&current.deployed_version_id===current.version_id&&same(other(current),initial),'revisar-version-permisos');
 if(!perms(current).includes(grant)){
   await post(path+'permission-assignments/','POST',{user:anonymous,permission:grant});
 }
 step='verificar';const final=await get();check(final);
 guard(same(other(final),initial)&&same(perms(final),[grant]),'verificar-permisos');
 guard(final.version_id===final.deployed_version_id&&final.version_id===a.version_id&&Number(final.deployment__submission_count)>=count,'cambio-final');
 verify(edited,final.content);guard(!contentFor(final.content).change,'persistencia');
 log('confirmado','solo-envio',true,'preguntas',12,'envios',final.deployment__submission_count);
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T03:00:00Z')){
 await run().catch(e=>{log('revisar',step,e instanceof KoboError?e.status:500);process.exitCode=1;});
}
