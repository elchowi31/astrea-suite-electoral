// Control de publicación de solo lectura. No guarda filas ni imprime datos de los envíos.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment} from '../src/server/googleFederation.ts';
import {decodeFields} from '../src/server/requestAgent.ts';
import {surveySample} from '../src/lib/surveys.ts';
import {surveyMapPoints,locationQuestions} from '../src/lib/surveyMap.ts';
import {displayGroups} from '../src/lib/pointGroups.ts';
import {markerText} from '../src/lib/markerLayout.ts';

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
  const surveys=await read('encuestas',['tenantId','definition.questions','excludedIds'],{tenantId},16);
  if(surveys.length!==1||surveys[0].tenantId!==tenantId)throw Error();
  const survey=surveys[0];
  const field=locationQuestions(survey.definition)[0]?.name;
  if(!field||!/^\w+$/.test(field))throw Error();
  stage='comparación';
  const raw=await read('respuestas_encuesta',['externalId','submittedAt','householdKey','answers.'+field],{tenantId,surveyId:survey.id},1000);
  const rows=raw.map(r=>({...r,answers:r.answers||{},source:'kobo'}));
  const {kept}=surveySample(rows,survey.excludedIds||[]);
  const {points,missing}=surveyMapPoints(survey,kept);
  const {markers,labels,byId,singles}=displayGroups(points);
  const numbers=markers.map(m=>Number(markerText(labels[m.id])||1));
  const total=numbers.reduce((a,b)=>a+b,0);
  if(!total||byId.size!==total||total!==points.length||total+missing!==kept.length)throw Error();
  console.info('CONTEO-MAPA',JSON.stringify({total,puntos:markers.length,individuales:singles,numerados:markers.length-singles,agrupados:total-singles,sinGPS:missing,mayor:Math.max(...numbers)}));
}
if(env.VERCEL_ENV==='production' && env.VERCEL_GIT_COMMIT_REF==='main' &&
   env.VERCEL_GIT_REPO_OWNER==='elchowi31' && env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral' && Date.now()<Date.parse('2026-12-29T05:00:00Z')){
  await validate().catch(()=>console.info('CONTEO-MAPA pendiente',stage));
}
