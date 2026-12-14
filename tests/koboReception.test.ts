import test from 'node:test';
import assert from 'node:assert/strict';
import {koboContentToSurvey} from '../src/lib/surveys';
import {connectKobo,receiveKobo,verifyKoboNotification} from '../src/server/koboReception';
import {decodeFields,encodeFields} from '../src/server/requestAgent';
import {KOBO_PAVING_CONTENT,koboSubmission} from './fixtures/koboPavingForm';

const tenantId='equipo',surveyId=tenantId+'--enc-test',asset='aFormularioPrueba1';
const root='projects/demo/databases/(default)/documents/';
const form='encuestas/'+surveyId;
const key=surveyId+'--kobo-55';
const config={server:'https://kobo.invalid',tenants:new Set([tenantId]),token:'privada-de-prueba',salt:'test'};
function fixture(){
  const definition=koboContentToSurvey(KOBO_PAVING_CONTENT).survey;
  const survey={id:surveyId,tenantId,source:'kobo',ownerId:'autor',createdAt:'2026-01-01',revision:1,definition,externalId:asset};
  const org={active:true};
  const docs=new Map<string,Record<string,unknown>>([
    [form,survey],['organizaciones/'+tenantId,org],
    [form+'/seguimiento/configuracion',{tenantId,surveyId,ownerId:survey.ownerId,asset,active:true,
      phone:true,visit:true,versions:['vtest1'],reference:'Soporte ficticio',source:'declaracion-responsable-v1'}],
  ]);
  const raw=koboSubmission(55,{_uuid:'uuid-de-prueba',__version__:'vtest1'});
  const hooks:Array<{settings:{custom_headers:Record<string,string>};subset_fields:string[];endpoint:string}>=[];
  let race=true;
  const fetchImpl:typeof fetch=async(input,init)=>{
    const url=String(input),payload=JSON.parse(String(init?.body||'{}'));
    if(url.startsWith(config.server)){
      const suffix=url.split('/api/v2/assets/'+asset+'/')[1];
      if(suffix.startsWith('hooks/')){
        if(init?.method==='POST'){hooks.push(payload);return Response.json(payload);}
        return Response.json({results:hooks});
      }
      if(suffix==='')return Response.json({content:KOBO_PAVING_CONTENT});
      if(suffix.startsWith('data/?'))return Response.json({results:[raw]});
      if(suffix.startsWith('data/'))return Response.json(raw);
      throw new Error('Solicitud de prueba inesperada');
    }
    if(url.endsWith(':batchGet'))return Response.json(payload.documents.map((name:string)=>{
      const data=docs.get(name.slice(root.length));
      return data?{found:{name,fields:encodeFields(data),updateTime:String(data.revision||0)}}:{missing:name};
    }));
    assert.ok(url.endsWith(':commit'));
    if(race&&payload.writes[0].update.name.includes('respuestas_encuesta')){
      race=false;
      return Response.json({},{status:409});
    }
    for(const {update,currentDocument} of payload.writes){
      const path=update.name.slice(root.length);
      const previous=docs.get(path);
      if(currentDocument?.exists===false&&previous)return Response.json({},{status:409});
      if(currentDocument?.updateTime)assert.equal(currentDocument.updateTime,String(previous?.revision));
      docs.set(path,{...previous,...decodeFields(update.fields)});
    }
    return Response.json({});
  };
  const ctx={config,fetchImpl,projectId:'demo',databaseId:'(default)',token:'simulada'};
  const start=async()=>{
    await connectKobo(ctx,tenantId,surveyId,true);
    return verifyKoboNotification(config,hooks[0].settings.custom_headers['X-Astrea-Kobo'])!;
  };
  return {start,ctx,docs,org,hooks,survey};
}

test('La suscripción se instala una vez y solo solicita referencias de Kobo',async()=>{
  const {start,ctx,hooks}=fixture();
  assert.equal((await connectKobo(ctx,tenantId,surveyId,false)).active,false);
  const id=await start();
  assert.ok(id);
  await start();
  assert.equal(hooks.length,1);
  assert.equal((await connectKobo(ctx,tenantId,surveyId,false)).active,true);
  assert.deepEqual(hooks[0].subset_fields,['_id','_uuid']);
  assert.ok(!JSON.stringify(hooks).includes(config.token));
  assert.equal(verifyKoboNotification(config,id+'.'+'a'.repeat(64)),null);
  assert.equal(verifyKoboNotification(config,undefined),null);
  await assert.rejects(connectKobo(ctx,'otro',surveyId,true),{status:403});
});

test('El aviso consulta el original y crea respuesta, constancia e historial sin duplicar ni copiar contactos',async()=>{
  const {start,ctx,docs}=fixture();
  const id=await start();
  assert.ok((await receiveKobo(ctx,id,{_id:55,tenantId:'otro',nombre_encuestado:'falso',answers:{inventado:true}})).inserted);
  assert.equal(docs.get(form)?.revision,2);
  const saved=docs.get('respuestas_encuesta/'+key)!;
  assert.equal(saved.tenantId,tenantId);
  assert.equal(saved.externalId,'55');
  assert.doesNotMatch(JSON.stringify(saved),/Persona Ficticia|3000000000|firma.png|10\.0201234|inventado|Calle 1/);
  const receipt='permisos_seguimiento_encuesta/'+key;
  assert.equal(docs.get(receipt)?.state,'active');
  assert.equal(docs.get(receipt+'/historial/1')?.source,'kobo-firma-v1');
  docs.set(receipt,{...docs.get(receipt),state:'revoked',revision:2});
  assert.equal((await receiveKobo(ctx,id,{_uuid:'uuid-de-prueba'})).inserted,false);
  assert.equal(docs.get(form)?.revision,2);
  assert.equal(docs.get(receipt)?.state,'revoked');
});

test('El receptor rechaza avisos sin referencia, cruces de activos, organización inactiva y envíos ajenos',async()=>{
  const {start,ctx,docs,survey,org}=fixture();
  const id=await start();
  await assert.rejects(receiveKobo(ctx,id,{}),{status:422});
  await assert.rejects(receiveKobo(ctx,id,{_id:53}),{status:403});
  await assert.rejects(receiveKobo(ctx,id,{_id:55,_uuid:'uuid-incorrecto'}),{status:403});
  org.active=false;
  await assert.rejects(receiveKobo(ctx,id,{_id:55}),{status:403});
  org.active=true;
  survey.externalId='otroFormulario123';
  await assert.rejects(receiveKobo(ctx,id,{_id:55}),{status:403});
  assert.equal(docs.has('respuestas_encuesta/'+key),false);
});
