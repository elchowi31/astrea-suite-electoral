// Recuento puntual y de solo lectura para el mapa de encuestas. Salida limitada a conteos.
import {koboConfig,koboRequest,getKoboForm,listKoboForms} from '../src/server/kobo.js';
import {receptionContext} from '../src/server/koboReception.js';
import {decodeFields} from '../src/server/requestAgent.js';
import {visitPoint} from '../src/lib/surveyFollowUp.js';
import {surveySample,type SurveyResponse} from '../src/lib/surveys.js';
import {surveyGps,loadGpsPairs} from '../src/server/surveyGps.js';
import fb from '../firebase-applet-config.json' with {type:'json'};
const env=process.env;
const out=(...args:unknown[])=>console.info('UBICACIONES',...args);
async function audit(){
 const config=koboConfig();
 if(!config||config.tenants.size!==1)return;
 const tenant=[...config.tenants][0];
 const sources=await listKoboForms(config);
 let session:Awaited<ReturnType<typeof receptionContext>>|undefined;
 let read:((col:string,field:string,value:string,fields:string[])=>Promise<any[]>)|undefined;
 try{
   const ctx=await receptionContext(env.FIREBASE_PROJECT_ID||fb.projectId,env.FIRESTORE_DATABASE_ID||fb.firestoreDatabaseId||'(default)',config,'');
   session=ctx;
   read=async(col,field,value,fields)=>{
     const r=await fetch('https://firestore.googleapis.com/v1/projects/'+ctx.projectId+'/databases/'+ctx.databaseId+'/documents:runQuery',{
       method:'POST',redirect:'manual',headers:{Authorization:'Bearer '+ctx.token,'Content-Type':'application/json'},
       body:JSON.stringify({structuredQuery:{select:{fields:fields.map(fieldPath=>({fieldPath}))},from:[{collectionId:col}],
         where:{fieldFilter:{field:{fieldPath:field},op:'EQUAL',value:{stringValue:value}}},limit:2000}}),signal:AbortSignal.timeout(18000)});
     if(!r.ok)throw Error();
     return (await r.json() as any[]).filter(x=>x.document).map(x=>decodeFields(x.document.fields));
   };
 }catch{out('sin-vista');}
 const surveys=read?await read('encuestas','tenantId',tenant,['id','tenantId','source','externalId','excludedIds','definition.questions']).catch(()=>[]):[];
 for(const src of sources.filter(s=>s.deployed).slice(0,4)){
  const {survey:def}=await getKoboForm(config,src.uid);
  if(!def.questions.some(q=>q.name==='q08_general'))continue;
  const q=def.questions.find(q=>q.name==='ubicacion_gps'&&q.type==='geopoint'&&!q.personal);
  if(!q)continue;
  const path=q.path||q.name;
  const fields=encodeURIComponent(JSON.stringify(['_id',path]));
  const raw=await koboRequest(config,'/api/v2/assets/'+src.uid+'/data/?format=json&fields='+fields+'&limit=1000') as {results:Record<string,unknown>[];count:number};
  if(raw.results.length!==raw.count)continue;
  const gps=new Map(raw.results.map(r=>[String(r._id),visitPoint(r[path])]));
  const summarize=(ids:string[],kind:string)=>{
    const exact=new Map<string,number>(),round=new Map<string,Set<string>>();
    let n=0;
    for(const id of ids){
      const p=gps.get(id);if(!p)continue;
      const key=p.latitude+','+p.longitude,area=p.latitude.toFixed(3)+','+p.longitude.toFixed(3);
      exact.set(key,(exact.get(key)||0)+1);
      if(!round.has(area))round.set(area,new Set());
      round.get(area)!.add(key); n++;
    }
    const counts=[...exact.values()];
    out(kind,'base',ids.length,'gps',n,'aprox',round.size,'pares',exact.size,'unicos',counts.filter(c=>c===1).length,'compartidos',counts.filter(c=>c>1).length,'maximo',Math.max(0,...counts),'grupos-mixtos',[...round.values()].filter(s=>s.size>1).length);
  };
  summarize([...gps.keys()],'origen');
  const sampleIds=[...gps.keys()].slice(0,140);
  if(sampleIds.length)try{out('comparacion',sampleIds.length,(await loadGpsPairs(config,src.uid,q.name,sampleIds)).size);}
  catch(e){out('error-comparacion',Number((e as any).status)||0);}
  for(const s of surveys){
   if(!read||s.source!=='kobo'||s.tenantId!==tenant||s.externalId!==src.uid||!s.id.startsWith(tenant+'--enc-')||
     !s.definition?.questions?.some((v:any)=>v.type==='geopoint'&&v.name===q.name&&!v.personal))continue;
   const stored=await read('respuestas_encuesta','surveyId',s.id,['id','tenantId','source','externalId','submittedAt','householdKey','answers.ubicacion_gps','answers._correcciones']);
   const rows=stored.filter(row=>row.tenantId===tenant) as SurveyResponse[];
   const sample=surveySample(rows,s.excludedIds||[]);
   const located=sample.kept.filter(row=>visitPoint(row.answers[q.name]));
   const ids=located.filter(r=>r.source==='kobo'&&r.externalId&&!String(r.answers._correcciones||'').includes(q.name)).map(r=>r.externalId!);
   out('en-mapa',located.length,new Set(located.map(row=>row.answers[q.name])).size,'sin-comparar',located.length-ids.length);
   summarize(ids,'mapa');
   if(session&&ids.length&&ids.length<=200)try{
     const x=await surveyGps({...session,tenantId:tenant},{surveyId:s.id,ids,field:q.name});
     out('verificacion',x.matches.length,new Set(x.matches.map(m=>m.key)).size);
   }catch(e){out('error-servicio',Number((e as any).status)||0);}
  }
 }
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T05:00:00Z'))await audit().catch(()=>out('revisar'));
