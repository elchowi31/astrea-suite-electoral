// Control de publicación de solo lectura. No guarda filas ni imprime datos de los envíos.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment} from '../src/server/googleFederation.ts';
import {decodeFields} from '../src/server/requestAgent.ts';
import {analyzeSurvey, prepareSurvey, ALL_SEGMENTS} from '../src/lib/surveyAnalytics.ts';

const env=process.env;
let stage='configuración';
async function validate(){
  const {projectId,firestoreDatabaseId:db}=JSON.parse(await readFile('firebase-applet-config.json','utf8'));
  const token=await googleFederatedFirestoreToken({projectId,environment:readGoogleFederationEnvironment(env),vercelOidcToken:env.VERCEL_OIDC_TOKEN});
  const read=async(collectionId,columns,conditions,limit)=>{
    const filters=Object.entries(conditions).map(([fieldPath,stringValue])=>({fieldFilter:{field:{fieldPath},op:'EQUAL',value:{stringValue}}}));
    const query={from:[{collectionId}],select:{fields:columns.map(fieldPath=>({fieldPath}))},limit};
    if(filters.length)query.where=filters.length===1?filters[0]:{compositeFilter:{op:'AND',filters}};
    const res=await fetch('https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/'+db+'/documents:runQuery',{
      method:'POST',redirect:'error',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},
      body:JSON.stringify({structuredQuery:query}),signal:AbortSignal.timeout(12000)});
    if(!res.ok)throw Error();
    const rows=(await res.json()).filter(r=>r.document);
    if(rows.length===limit)throw Error();
    return rows.map(({document:d})=>({id:d.name.split('/').at(-1),...decodeFields(d.fields)}));
  };
  stage='organización';
  const orgs=(await read('organizaciones',['name'],{},150)).filter(x=>createHash('sha256')
    .update(String(x.name).trim().toLowerCase()).digest('hex')==='2c724f01f242adfdea53daaf2c9a1e2ddb147d3ddc02672203eb8ef253fe8e1d');
  if(orgs.length!==1)throw Error();
  const tenantId=orgs[0].id;
  stage='encuesta';
  const surveys=await read('encuestas',['tenantId','definition.questions','definition.sections','excludedIds'],{tenantId},16);
  if(surveys.length!==1||surveys[0].tenantId!==tenantId)throw Error();
  const survey=surveys[0];

  stage='campos';
  const names=survey.definition.questions.map(q=>q.name);
  const field='observaciones_generales';
  if(!names.includes('q08_general')||!names.includes('q14_continuidad')||!names.includes(field)){
    console.info('CONTEO28 revisar-definicion',names.length,names.includes('q08_general'),names.includes('q14_continuidad'),names.includes(field));return;
  }
  const raw=await read('respuestas_encuesta',['externalId','excluded','submittedAt','householdKey','answers.'+field,'answers.q14_continuidad'],{tenantId,surveyId:survey.id},2000);
  const rows=raw.map(r=>({...r,answers:r.answers||{},source:'kobo'}));
  stage='conteo';
  const base=prepareSurvey(survey.definition,rows,survey.excludedIds||[]);
  const {vote,coverage,indicators}=analyzeSurvey(base,ALL_SEGMENTS);
  const q14=indicators.find(i=>i.name==='q14_continuidad');
  if(!vote||vote.total<10||vote.total!==base.kept.length||
    vote.rows.reduce((a,r)=>a+r.count,0)!==vote.total||!q14)throw Error();
  // Solo cantidades globales, nunca respuestas, claves, ubicaciones ni datos de personas.
  console.info('CONTEO28 validado',JSON.stringify({received:raw.length,unicas:vote.total,
    duplicadas:base.duplicates,excluidas:base.excluded,...Object.fromEntries(vote.rows.map(r=>[r.key,r.count])),
    explicit:vote.explicit,campos:coverage.length,reservados:coverage.filter(c=>c.answered===null).length,
    conTexto:coverage.find(c=>c.name===field)?.answered,
    continuidad:q14.count,baseContinuidad:q14.choice.answered}));
}
if(env.VERCEL_ENV==='production' && env.VERCEL_GIT_COMMIT_REF==='main' &&
   env.VERCEL_GIT_REPO_OWNER==='elchowi31' && env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral' && Date.now()<Date.parse('2026-12-29T03:00:00Z')){
  await validate().catch(()=>console.info('CONTEO28 pendiente',stage));
}
