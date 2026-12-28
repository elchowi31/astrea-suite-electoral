import {createHmac} from 'node:crypto';
import {correctedFields} from '../lib/surveyCorrections.js';
import {visitPoint} from '../lib/surveyFollowUp.js';
import {coerceAnswer,type SurveyDefinition,type SurveyResponse} from '../lib/surveys.js';
import {getKoboForm,KoboError,koboRequest,validAssetUid,type KoboConfig} from './kobo.js';
import {surveyStore} from './surveyFollowUp.js';

type Context={
  projectId:string;databaseId:string;token:string;config:KoboConfig;tenantId:string;fetchImpl?:typeof fetch;
};
type Options=NonNullable<Parameters<typeof koboRequest>[3]>;
type Pair={latitude:number;longitude:number};
type Page={count:number;next?:string|null;results:Record<string,unknown>[]};
const denied=()=>new KoboError('No se pudo comprobar el acceso a las ubicaciones de esta encuesta.',403);
const invalid=()=>new KoboError('Revise la encuesta, el campo GPS y los envíos seleccionados.',422);
const incomplete=()=>new KoboError('No se pudieron verificar todas las ubicaciones en Kobo. Actualice el mapa.',409);
const validIds=(ids:unknown):ids is string[]=>Array.isArray(ids)&&ids.length>0&&ids.length<=200&&
  new Set(ids).size===ids.length&&ids.every(id=>typeof id==='string'&&/^[1-9]\d{0,17}$/.test(id));

function gpsQuestion(definition:SurveyDefinition,field:string){
  const fields=Array.isArray(definition?.questions)?definition.questions.filter(q=>q?.name===field):[];
  if(fields.length!==1||fields[0].type!=='geopoint'||fields[0].personal)throw denied();
  return fields[0];
}

/** Solo para el servidor. El campo se resuelve en el diseño real y no se usan las URL de paginación recibidas. */
export async function loadGpsPairs(config:KoboConfig,uid:string,field:string,ids:string[],options:Options={}):Promise<Map<string,Pair>>{
  if(!validAssetUid(uid)||!validIds(ids)||typeof field!=='string'||!/^[_a-zA-Z]\w{0,63}$/.test(field))throw invalid();
  const {survey}=await getKoboForm(config,uid,options);
  const q=gpsQuestion(survey,field);
  const path=q.path||field;
  const columns=encodeURIComponent(JSON.stringify(['_id',path]));
  const pairs=new Map<string,Pair>();
  // La lista numérica ya está validada. No convertir a Number las referencias largas.
  const query=encodeURIComponent('{"_id":{"$in":['+ids.join(',')+']}}');
  const route='/api/v2/assets/'+uid+'/data/?format=json&limit=200&fields='+columns+'&query='+query;
  const allowed=new Set(ids),seen=new Set<string>();
  let count:number|undefined;
  for(;;){
    const page=await koboRequest(config,route+'&start='+seen.size,{},options) as Page;
    if(!Array.isArray(page?.results)||!Number.isSafeInteger(page.count)||page.count>ids.length||
       page.count<seen.size+page.results.length||(count!==undefined&&page.count!==count))throw incomplete();
    count=page.count;
    for(const raw of page.results){
      const value=raw?._id;
      if(typeof value!=='string'&&!Number.isSafeInteger(value))throw incomplete();
      const id=String(value);
      if(!allowed.has(id)||seen.has(id))throw incomplete();
      seen.add(id);
      const position=visitPoint(raw[path]);
      if(position)pairs.set(id,{latitude:position.latitude,longitude:position.longitude});
    }
    if(seen.size===count)break;
    if(!page.next||!page.results.length)throw incomplete();
  }
  return pairs;
}

/** Las fichas conservan la ubicación aproximada. Solo se devuelve una clave de igualdad por organización. */
export async function surveyGps(ctx:Context,body:Record<string,unknown>):Promise<{matches:{id:string;key:string}[]}>{
  const {tenantId,config}=ctx;
  if(!ctx.token||!config.salt||!config.tenants.has(tenantId)||!/^[-\w]{1,120}$/.test(tenantId))throw denied();
  const {surveyId,field,ids}=body;
  if(typeof surveyId!=='string'||!surveyId.startsWith(tenantId+'--enc-')||!/^[-\w]{1,180}$/.test(surveyId)||
     typeof field!=='string'||!/^[_a-zA-Z]\w{0,63}$/.test(field)||!validIds(ids))throw invalid();
  const refs=ids.map(id=>({id,key:surveyId+'--kobo-'+id}));
  const path='encuestas/'+surveyId;
  // Firestore comprueba el permiso de lectura para la encuesta y cada respuesta con la sesión del usuario.
  const documents=await surveyStore(ctx).read([path,...refs.map(r=>'respuestas_encuesta/'+r.key)]);
  const survey=documents.get(path)?.data;
  if(!survey||survey.tenantId!==tenantId||survey.id!==surveyId||survey.source!=='kobo'||!validAssetUid(survey.externalId))throw denied();
  const uid=survey.externalId,definition=survey.definition as SurveyDefinition;
  if(definition?.externalId&&definition.externalId!==uid)throw denied();
  const q=gpsQuestion(definition,field);
  const excluded=new Set(Array.isArray(survey.excludedIds)?survey.excludedIds:[]);
  const eligible=new Map<string,string>();
  for(const {id,key} of refs){
    const stored=documents.get('respuestas_encuesta/'+key)?.data;
    if(!stored||stored.id!==key||stored.surveyId!==surveyId||stored.tenantId!==tenantId||
       stored.source!=='kobo'||stored.externalId!==id)throw denied();
    const answers=stored.answers as SurveyResponse['answers'];
    if(!answers||excluded.has(key)||excluded.has(id)||correctedFields(answers).includes(field))continue;
    const value=answers[field];
    if(typeof value==='string'&&visitPoint(value))eligible.set(id,value);
  }
  const matches:{id:string;key:string}[]=[];
  if(!eligible.size)return {matches};
  const pairs=await loadGpsPairs(config,uid,field,[...eligible.keys()],{fetchImpl:ctx.fetchImpl});
  for(const [id,saved] of eligible){
    const pair=pairs.get(id);
    if(!pair)continue;
    const {latitude,longitude}=pair;
    // Una modificación en Kobo o una corrección local nunca se vincula a una posición distinta de la guardada.
    if(coerceAnswer(q,latitude+' '+longitude)!==saved)continue;
    const key=createHmac('sha256',config.salt).update('astrea.gps.v1:').update(JSON.stringify([tenantId,latitude,longitude])).digest('hex');
    matches.push({id,key});
  }
  return {matches};
}
