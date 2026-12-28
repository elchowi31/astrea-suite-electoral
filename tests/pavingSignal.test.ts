import test,{afterEach,beforeEach} from 'node:test';
import assert from 'node:assert/strict';
import {KoboError,type KoboConfig} from '../src/server/kobo';
import {verifyKoboNotification} from '../src/server/koboReception';
import {connectPavingSignal,receivePavingSignal,touchPavingSignal,verifyPavingSignal} from '../src/server/pavingSignal';
import {encodeFields} from '../src/server/requestAgent';
import type {PavingAsset} from '../src/server/pavingIdentity';

const tenantId='equipo-prueba',uid='aPruebaCobertura01';
const config:KoboConfig={server:'https://kobo.invalid',tenants:new Set([tenantId]),token:'solo-fixture',salt:'prueba'};
const endpoint='https://astrea-suite-electoral.vercel.app/api/kobo/pavimentacion/aviso';
const names=['KOBO_PAVING_UID','KOBO_PAVING_TENANT_ID'];
const saved=names.map(key=>process.env[key]);
beforeEach(()=>{for(const key of names)delete process.env[key];});
afterEach(()=>{names.forEach((key,i)=>{if(saved[i]===undefined)delete process.env[key];else process.env[key]=saved[i];});});

type Hook={uid:string;name:string;endpoint:string;active:boolean;subset_fields:string[];settings:{custom_headers:Record<string,string>}};
function fixture(){
  const asset:PavingAsset={uid,asset_type:'survey',name:'Encuesta previa a la pavimentación de Astrea',owner__username:'autor',
    deployment__active:true,has_deployment:true,version_id:'versionA',deployed_version_id:'versionA',
    content:{settings:{form_id:'astrea_previa_pavimentacion'},survey:[
      ...'inicio visita participa tipo_registro tipo_unidad predio id_unidad q01_conoce q04_problema q05_apoyo q09_informa total_poblacion q11_canal q12_expectativa autoriza_gps q11_profesional'.split(' ').map(name=>({name})),
      {name:'zona_gps',type:'calculate'},
    ]}};
  const hooks:Hook[]=[],writes:string[]=[],calls:string[]=[];
  const state={uncertain:false,badResponse:false};
  const fetchImpl=async(input:string,init?:RequestInit)=>{
    const url=new URL(input),path=url.pathname;
    assert.equal(url.origin,config.server);
    calls.push(path);
    if(path==='/api/v2/assets/')return Response.json({results:[asset]});
    if(path==='/api/v2/assets/'+uid+'/')return Response.json(asset);
    if(path==='/me/')return Response.json({username:'autor'});
    const base='/api/v2/assets/'+uid+'/hooks/';
    if(!path.startsWith(base))throw new Error('Ruta inesperada');
    if(init?.method==='POST'||init?.method==='PATCH'){
      writes.push(init.method+' '+path);
      const doc=JSON.parse(String(init.body)) as Hook;
      const found=hooks.find(h=>path===base+h.uid+'/');
      if(init.method==='POST'){doc.uid='hPrueba0001';hooks.push(doc);}
      else {assert.ok(found);Object.assign(found,doc);}
      if(state.uncertain)throw new Error('Conexión interrumpida');
      return Response.json(state.badResponse?{...doc,subset_fields:[]}:doc);
    }
    const start=Number(url.searchParams.get('offset'));
    return Response.json({results:hooks.slice(start,start+1),next:start+1<hooks.length?'https://externo.invalid/':null});
  };
  return {asset,hooks,writes,calls,state,fetchImpl,sleep:async()=>{}};
}
function firestore(){
  const root='projects/demo/databases/(default)/documents/';
  const org=root+'organizaciones/'+tenantId,marker=root+'fuentes_estadisticas/'+tenantId+'--cobertura-obra';
  const docs=new Map<string,Record<string,unknown>>([[org,{active:true,tenantId}]]);
  const calls:string[]=[],writes:{update:{name:string;fields:ReturnType<typeof encodeFields>}}[]=[];
  const fetchImpl:typeof fetch=async(input,init)=>{
    const path=String(input);
    calls.push(path);
    const payload=JSON.parse(String(init?.body));
    if(path.endsWith(':batchGet'))return Response.json(payload.documents.map((name:string)=>{
      const data=docs.get(name);
      return data?{found:{name,fields:encodeFields(data),updateTime:'2026-01-01T00:00:00Z'}}:{missing:name};
    }));
    assert.ok(path.endsWith(':commit'));
    writes.push(...payload.writes);
    return Response.json({});
  };
  return {ctx:{config,projectId:'demo',databaseId:'(default)',token:'fixture',fetchImpl},docs,org,marker,writes,calls};
}

test('registra una sola suscripción mínima y verifica la cabecera solo en su organización y receptor',async()=>{
  const f=fixture();
  assert.deepEqual(await connectPavingSignal(config,f),{active:true});
  const h=f.hooks[0];
  assert.equal(h.endpoint,endpoint);
  assert.deepEqual(h.subset_fields,['_id','_uuid']);
  assert.equal(h.active,true);
  const value=h.settings.custom_headers['X-Astrea-Kobo'];
  assert.equal(verifyPavingSignal(config,value),tenantId);
  assert.equal(verifyKoboNotification(config,value),null);
  for(const bad of [undefined,null,'',[],value+'0',value.slice(0,-1)+(value.endsWith('a')?'b':'a')]){
    assert.equal(verifyPavingSignal(config,bad),null);
  }
  assert.equal(verifyPavingSignal({...config,token:'otra-clave-de-prueba'},value),null);
  assert.equal(verifyPavingSignal({...config,tenants:new Set(['otro'])},value),null);
  assert.equal(verifyPavingSignal({...config,tenants:new Set([tenantId,'otro'])},value),null);
  process.env.KOBO_PAVING_TENANT_ID=tenantId;
  assert.equal(verifyPavingSignal({...config,tenants:new Set([tenantId,'otro'])},value),tenantId);
  assert.deepEqual(await connectPavingSignal(config,f),{active:true});
  assert.equal(f.writes.length,1);
  assert.equal(f.calls.some(path=>path.includes('/data/')),false);
});

test('no altera otros avisos ni registra duplicados tras un fallo de confirmación',async()=>{
  const f=fixture();
  const other={uid:'hPruebaAjena',name:'Otro',endpoint:'https://otro.invalid/',active:true,subset_fields:[],settings:{custom_headers:{}}};
  f.hooks.push(other);
  f.state.uncertain=true;
  await assert.rejects(connectPavingSignal(config,f),{status:504});
  assert.equal(f.writes.length,1);
  f.state.uncertain=false;
  await connectPavingSignal(config,f);
  assert.equal(f.writes.length,1);
  f.hooks[1].active=false;
  await connectPavingSignal(config,f);
  assert.equal(f.writes[1],'PATCH /api/v2/assets/'+uid+'/hooks/hPrueba0001/');
  assert.equal(f.hooks[0].name,'Otro');
  f.hooks.push({...other,endpoint});
  await assert.rejects(connectPavingSignal(config,f),{status:409});
  assert.equal(f.writes.length,2);
});

test('rechaza permisos ambiguos, proyectos ajenos, diseños sin zona y borradores sin publicar',async()=>{
  const f=fixture();
  await assert.rejects(connectPavingSignal({...config,tenants:new Set([tenantId,'otro'])},f),{status:403});
  assert.equal(f.calls.length,0);
  f.asset.owner__username='otro';
  await assert.rejects(connectPavingSignal(config,f),{status:403});
  f.asset.owner__username='autor';f.asset.deployed_version_id='borrador';
  await assert.rejects(connectPavingSignal(config,f),{status:409});
  f.asset.deployed_version_id=f.asset.version_id;f.asset.deployment__active=false;
  await assert.rejects(connectPavingSignal(config,f),{status:409});
  f.asset.deployment__active=true;f.asset.content!.survey!.pop();
  await assert.rejects(connectPavingSignal(config,f),{status:409});
  assert.equal(f.writes.length,0);
  const g=fixture();g.state.badResponse=true;
  await assert.rejects(connectPavingSignal(config,g),{status:502});
});

test('solo crea o renueva una marca de tiempo de Firestore, sin copiar campos de Kobo',async()=>{
  const {ctx,docs,marker,writes,calls}=firestore();
  await touchPavingSignal(ctx,tenantId);
  docs.set(marker,{tenantId,updatedAt:new Date()});
  for(const body of [{_id:421},{_uuid:'referencia-de-prueba'},{_id:'422',_uuid:'referencia-de-prueba'},{_id:423,_uuid:null,tenantId:'otro',ubicacion_gps:'privado',_submission_time:'metadato'}]){
    assert.deepEqual(await receivePavingSignal(ctx,tenantId,body),{updated:true});
  }
  assert.equal(writes.length,5);
  for(const write of writes){
    assert.deepEqual(Object.keys(write),['update']);
    assert.equal(write.update.name,marker);
    const {fields}=write.update;
    assert.deepEqual(Object.keys(fields).sort(),['tenantId','updatedAt']);
    assert.deepEqual(fields.tenantId,{stringValue:tenantId});
    assert.ok(Number.isFinite(Date.parse(fields.updatedAt.timestampValue!)));
  }
  assert.ok(calls.every(path=>path.startsWith('https://firestore.googleapis.com/')));
});

test('rechaza avisos incorrectos, cambios de organización y errores de red sin exponer detalles internos',async()=>{
  const {ctx,docs,org,marker,writes,calls}=firestore();
  for(const body of [{},{_id:0},{_id:'abc'},{_id:1.5},{_uuid:'!'},{_id:0,_uuid:null},{tenantId:'otro'},{ubicacion_gps:'privado'}]){
    await assert.rejects(receivePavingSignal(ctx,tenantId,body),{status:422});
  }
  await assert.rejects(receivePavingSignal(ctx,'otro',{_id:1}),{status:403});
  await assert.rejects(touchPavingSignal(ctx,'otro'),{status:403});
  assert.equal(calls.length,0);
  docs.set(org,{active:false,tenantId});
  await assert.rejects(receivePavingSignal(ctx,tenantId,{_id:1}),{status:403});
  docs.set(org,{active:true,tenantId});docs.set(marker,{tenantId:'otro'});
  await assert.rejects(touchPavingSignal(ctx,tenantId),{status:403});
  assert.equal(writes.length,0);
  await assert.rejects(touchPavingSignal({...ctx,fetchImpl:async()=>{throw new Error('interno');}},tenantId),
    (error:unknown)=>error instanceof KoboError&&error.status===503&&!error.message.includes('interno'));
});
