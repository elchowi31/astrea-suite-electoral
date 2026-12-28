// Control de publicación de solo lectura. No guarda filas ni imprime datos de los envíos.
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment} from '../src/server/googleFederation.ts';
import {decodeFields} from '../src/server/requestAgent.ts';
import {surveySample} from '../src/lib/surveys.ts';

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

  stage='campos';
  const names=survey.definition.questions.map(q=>q.name);
  const field='observaciones_generales';
  if(!names.includes('q08_general')||!names.includes('q14_continuidad')||!names.includes(field)){
    console.info('CONTEO28 revisar-definicion',names.length,names.includes('q08_general'),names.includes('q14_continuidad'),names.includes(field));return;
  }
  const raw=await read('respuestas_encuesta',['externalId','submittedAt','householdKey','answers.'+field,'answers.q14_continuidad'],{tenantId,surveyId:survey.id},2000);
  const rows=raw.map(r=>({...r,answers:r.answers||{},source:'kobo'}));
  const {kept}=surveySample(rows,survey.excludedIds||[]);
  if(kept.length<10)throw Error();
  stage='conteo';
  const normalized=kept.map(r=>String(r.answers[field]||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim());
  const n=pat=>normalized.filter(s=>pat.test(s)).length;
  // Solo cantidades globales. Nunca imprimir respuestas, texto, claves, lugares ni datos de personas.
  console.info('CONTEO28',JSON.stringify({universo:rows.length,unicas:kept.length,campos:names.length,
    enBlanco:n(/^$/),soloSi:n(/^si$/),soloNo:n(/^no$/),mencion:n(/\bvot/),afirma:n(/\bsi (?:le |se |lo |la |volveria a )?votaria\b/),
    niega:n(/\bno (?:le |se |lo |la |volveria a )?votaria\b/),votoSimple:n(/^(si |no )?votaria$/),
    condicional:n(/\bvotaria\b/),disposicion:n(/\b(dispuest[oa]|decidid[oa]) a votar\b/),duda:n(/\b(no se|indecis[oa]|tal vez|de pronto|no sabe|depende|quizas|posiblemente)\b/),
    votariaSi:n(/\bvotaria si$/),votariaNo:n(/\bvotaria no$/),variacion:n(/\bbotaria\b/),continuidad:kept.filter(r=>r.answers.q14_continuidad==='si').length}));
}
if(env.VERCEL_ENV==='production' && env.VERCEL_GIT_COMMIT_REF==='main' &&
   env.VERCEL_GIT_REPO_OWNER==='elchowi31' && env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral' && Date.now()<Date.parse('2026-12-29T03:00:00Z')){
  await validate().catch(()=>console.info('CONTEO28 pendiente',stage));
}
