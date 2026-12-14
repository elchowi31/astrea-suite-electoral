import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {PAVING_SATISFACTION_TEMPLATE} from '../src/lib/surveyTemplates';
import {prepareSurvey,analyzeSurvey,ALL_SEGMENTS} from '../src/lib/surveyAnalytics';
import {visitPoint,SATISFACTION,responseFacts} from '../src/lib/surveyFollowUp';
import {toSurveyResponse,type SurveyDefinition} from '../src/lib/surveys';
import {surveyFollowUp} from '../src/server/surveyFollowUp';
import {encodeFields,decodeFields} from '../src/server/requestAgent';
import {signatureReceipt} from '../src/server/kobo';
import {canReadSurveyResults} from '../src/lib/surveyAccess';

const tenantId='qa', surveyId=tenantId+'--enc-demo', asset='formularioDemo', id='123';
const definition:SurveyDefinition={...PAVING_SATISFACTION_TEMPLATE,source:'kobo',externalId:asset,
  questions:[...PAVING_SATISFACTION_TEMPLATE.questions,
    {type:'text',name:'nombre_encuestado',personal:true,label:'Nombre',required:false},
    {type:'text',name:'q08_observaciones',label:'Observación',required:false}]};
const grant={action:'grant',id,revision:0,phone:true,visit:true,confirmed:true,evidence:'Acta de prueba'};
const detail={action:'detail',id};
const list={action:'list',ids:[id]};

test('El GPS acepta precisión, descarta puntos nulos y valida límites',()=>{
  assert.deepEqual(visitPoint(' 9.1234567 -73.456789 17.1 4.2 '),{latitude:9.1234567,longitude:-73.456789,accuracy:4.2});
  assert.deepEqual(visitPoint('9 -70'),{latitude:9,longitude:-70});
  for(const invalid of ['0 0 0 0','-91 50','10 181','10','10 NaN','9 -73 0 4 texto','',null,{}])assert.equal(visitPoint(invalid),undefined);
});

test('Los filtros rápidos se combinan con el segmento, sin pruebas ni duplicados',()=>{
  const rows=[1,2,3,4,5,1,5].map((v,i)=>({id:String(i),submittedAt:'2026-12-0'+(i+1),source:'kobo' as const,
    answers:{q08_general:v,q14_continuidad:i===4?'no':'si',q08_observaciones:'Observación ficticia',
      identificacion_encuestado:'privado',nombre_encuestado:'privado',direccion:'privado',ubicacion_gps:'privado',numero_hogar_vivienda:2},
    householdKey:i===5||i===3?'duplicada':'hogar'+i}));
  const base=prepareSurvey(definition,rows,['6']);
  assert.deepEqual(SATISFACTION.map(f=>analyzeSurvey(base,{...ALL_SEGMENTS,answers:{q08_general:f.values,q14_continuidad:['si']}}).count),[4,3,1,0]);
  const facts=responseFacts(base,rows[0]);
  assert.deepEqual(facts.map(f=>f.answer),['1 / 5','Sí','Observación ficticia']);
  assert.doesNotMatch(JSON.stringify(facts),/privado/);
});

async function fixture(){
  const root='projects/demo/databases/(default)/documents/';
  const config={tenants:new Set([tenantId]),server:'https://kobo.invalid',token:'simulado',salt:'simulada'};
  const raw={_id:123,_submission_time:'2026-12-13T18:30:00','hogar/localidad':'Sector ficticio','hogar/direccion':'dato reservado',
    'cierre/nombre_encuestado':'Persona ficticia','cierre/telefono_encuestado':'+570000000000',
    'cierre/identificacion_encuestado':'dato reservado','hogar/ubicacion_gps':'9.103444 -73.006823 0 7.4'};
  const row=await toSurveyResponse(raw,definition,{source:'kobo',hash:s=>createHmac('sha256',config.salt).update(asset+':'+s).digest('hex')});
  const survey={id:surveyId,tenantId,ownerId:'titular',candidateId:'asignado',source:'kobo',definition,externalId:asset,excludedIds:[] as string[]};
  const key=surveyId+'--kobo-'+id;
  const stored={...row,tenantId,surveyId,id:key};
  const docs=new Map<string,Record<string,unknown>>([[root+'encuestas/'+surveyId,survey],[root+'respuestas_encuesta/'+key,stored]]);
  const permit=root+'permisos_seguimiento_encuesta/'+key;
  let calls=0;
  const options={changeDuringRead:false,failKobo:false};
  const fetchImpl:typeof fetch=async(url,init)=>{
    if(String(url).startsWith(config.server)){
      calls++;
      assert.equal(String(url),config.server+'/api/v2/assets/'+asset+'/data/'+id+'/?format=json');
      if(options.changeDuringRead)docs.delete(permit);
      return Response.json(raw,{status:options.failKobo?404:200});
    }
    const body=JSON.parse(String(init?.body));
    if(String(url).endsWith(':batchGet')){
      return Response.json(body.documents.map((name:string)=>docs.has(name)?
        {found:{name,fields:encodeFields(docs.get(name)!),updateTime:String(docs.get(name)?.revision||0)}}:{missing:name}).reverse());
    }
    assert.ok(String(url).endsWith(':commit'));
    assert.equal(body.writes.length,2);
    for(const {update,currentDocument} of body.writes){
      const prev=docs.get(update.name);
      assert.deepEqual(currentDocument,prev?{updateTime:String(prev.revision)}:{exists:false});
      docs.set(update.name,decodeFields(update.fields));
    }
    return Response.json({});
  };
  const ctx={projectId:'demo',databaseId:'(default)',userId:'global',admin:true,tenantId,token:'qa',config,fetchImpl};
  const request=async(body:Record<string,unknown>)=>(await surveyFollowUp(ctx,{surveyId,...body})).cards[0];
  const setup=()=>{
    Object.assign(raw,{__version__:'testversion1','cierre/firma_encuestado':'ejemplo.png'});
    docs.set(root+'encuestas/'+surveyId+'/seguimiento/configuracion',{source:'declaracion-responsable-v1',tenantId,surveyId,asset,ownerId:survey.ownerId,
      versions:['testversion1','testversion2'],active:true,phone:true,visit:true,reference:'Soporte de prueba'});
  };
  return {request,ctx,raw,stored,survey,options,permit,docs,setup,calls:()=>calls};
}

test('La autorización se exige por envío, organización, administrador y canal',async()=>{
  const {request,ctx,calls,survey,stored}=await fixture();
  assert.deepEqual(await request(list),{id,state:'pending',revision:0});
  assert.equal((await request(detail)).state,'pending');
  for(const body of [{...grant,confirmed:false},{...grant,phone:false,visit:false},{...grant,evidence:' '},
    {...detail,id:'../12'},{...list,ids:[id,id]},{...list,ids:['1','2','3','4','5','6','7']}]){
    await assert.rejects(request(body),{status:422});
  }
  ctx.admin=false;
  await assert.rejects(request(grant),{status:403});
  ctx.admin=true;
  ctx.tenantId='otra';
  await assert.rejects(request(detail),{status:403});
  ctx.tenantId=tenantId;
  survey.excludedIds=[id];
  await assert.rejects(request(grant),{status:422});
  await assert.rejects(request(list),{status:403});
  survey.excludedIds=[];
  stored.tenantId='otra';
  await assert.rejects(request(grant),{status:403});
  assert.equal(calls(),0);
});

test('Lista mínima y ficha verificada, sin guardar contacto ni GPS en la constancia o el historial',async()=>{
  const {request,docs,permit,calls}=await fixture();
  await request(grant);
  assert.equal(calls(),0);
  const card=await request(list);
  assert.equal(card.name,'Persona ficticia');
  assert.equal(card.phone,undefined);
  assert.equal(card.location,undefined);
  const full=await request(detail);
  assert.equal(full.phone,'+570000000000');
  assert.equal(full.location?.accuracy,7.4);
  assert.doesNotMatch(JSON.stringify(full),/dato reservado|Acta de prueba/);
  assert.doesNotMatch(JSON.stringify(docs.get(permit)),/Persona ficticia|570000|9\.103444/);
  assert.deepEqual(docs.get(permit+'/historial/1'),docs.get(permit));
  await assert.rejects(request({action:'revoke',id,revision:0}),{status:409});
  await request({action:'revoke',id,revision:1});
  assert.deepEqual(await request(detail),{id,revision:2,state:'revoked'});
  assert.equal(docs.get(permit+'/historial/2')?.state,'revoked');
  assert.equal(calls(),2);
});

test('Cada canal habilita únicamente sus datos y un cambio de hogar o de fecha bloquea el contacto',async()=>{
  for(const phone of [false,true]){
    const {request,raw}=await fixture();
    await request({...grant,phone,visit:!phone});
    const card=await request(detail);
    assert.equal(!!card.phone,phone);
    assert.equal(!!card.location,!phone);
    raw['hogar/direccion']='otro hogar';
    assert.equal((await request(detail)).name,undefined);
    raw['hogar/direccion']='dato reservado';
    raw._submission_time='2026-01-01T18:30:00';
    assert.equal((await request(detail)).name,undefined);
  }
});

test('Un fallo de Kobo permite revocar y un retiro durante la consulta invalida la ficha',async()=>{
  const {request,options}=await fixture();
  await request(grant);
  options.failKobo=true;
  const failed=await request(detail);
  assert.ok(failed.problem);
  assert.equal(failed.name,undefined);
  await request({action:'revoke',id,revision:1});
  await request({...grant,revision:2});
  options.failKobo=false;
  options.changeDuringRead=true;
  await assert.rejects(request(detail),{status:409});
});

test('La firma de una versión cubierta genera una sola constancia y el retiro prevalece en la próxima sincronización',async()=>{
  const {request,setup,docs,permit,raw,ctx}=await fixture();
  setup();
  const register={action:'register',ids:[id]};
  const saved=await request(register);
  assert.deepEqual(saved,{id,revision:1,state:'active'});
  assert.ok(docs.get(permit)?.signatureDigest);
  assert.equal(docs.get(permit)?.source,'kobo-firma-v1');
  assert.doesNotMatch(JSON.stringify(docs.get(permit)),/ejemplo.png|Persona ficticia|570000|9\.103444/);
  const first=await request(list);
  assert.equal(first.automatic,true);
  assert.ok(first.name);
  assert.doesNotMatch(JSON.stringify(first),/receipt|signatureDigest|ejemplo.png|570000|9\.103444/);
  const full=await request(detail);
  assert.ok(full.location&&full.phone);
  assert.equal((await request(register)).revision,1);
  assert.ok(!docs.has(permit+'/historial/2'));
  Object.assign(raw,{'cierre/firma_encuestado':'cambio.png'});
  assert.equal((await request(detail)).name,undefined);
  Object.assign(raw,{'cierre/firma_encuestado':'ejemplo.png'});
  await request({action:'revoke',id,revision:1});
  assert.equal((await request(register)).state,'revoked');
  assert.equal((await request(detail)).name,undefined);
  assert.equal(signatureReceipt({...raw,'datos/autorizacion':'no'},ctx.config),undefined);
});

test('No se atribuye una constancia por disponer de credenciales, una versión ajena o una firma ausente',async()=>{
  const {request,raw,setup,survey,docs,permit}=await fixture();
  Object.assign(raw,{__version__:'testversion1','cierre/firma_encuestado':'ejemplo.png'});
  assert.equal((await request(detail)).state,'pending');
  setup();
  Object.assign(raw,{__version__:'nueva'});
  assert.equal((await request(list)).state,'pending');
  Object.assign(raw,{__version__:'testversion2','cierre/firma_encuestado':''});
  assert.equal((await request(list)).state,'pending');
  Object.assign(raw,{'cierre/firma_encuestado':'ejemplo.png'});
  survey.ownerId='otro';
  assert.equal((await request(detail)).state,'pending');
  assert.ok(!docs.has(permit));
  survey.ownerId='titular';
  assert.equal((await request(list)).automatic,true);
});

test('El alcance por candidato se contrasta en el cliente y en el servidor con el perfil de sesión',async()=>{
  const {request,ctx,setup,survey}=await fixture();
  setup();
  await request(list);
  ctx.admin=false;
  const actor={uid:'global',tenantId,role:'Alcalde' as const,assignedCandidateId:'ajeno',active:true,accessVersion:2};
  Object.assign(ctx,{profile:actor});
  assert.equal(canReadSurveyResults(actor,survey),false);
  await assert.rejects(request({...detail,assignedCandidateId:'asignado',admin:true}),{status:403});
  actor.assignedCandidateId='asignado';
  assert.equal(canReadSurveyResults(actor,survey),true);
  assert.ok((await request(detail)).location);
  await assert.rejects(request({action:'revoke',id,revision:1}),{status:403});
  Object.assign(actor,{assignedCandidateId:'ajeno',role:'AdminTenant'});
  assert.ok((await request(list)).name);
  actor.tenantId='otro';
  assert.equal(canReadSurveyResults(actor,survey),false);
  await assert.rejects(request(detail),{status:403});
});
