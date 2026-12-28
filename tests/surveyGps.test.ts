import test from 'node:test';
import assert from 'node:assert/strict';
import {encodeFields} from '../src/server/requestAgent';
import {KoboError} from '../src/server/kobo';
import {loadGpsPairs,surveyGps} from '../src/server/surveyGps';
import {koboContentToSurvey} from '../src/lib/surveys';
import {KOBO_PAVING_CONTENT} from './fixtures/koboPavingForm';

const uid='formularioEjemplo',field='ubicacion_gps',path='seccion_identificacion/'+field;
const root='projects/ejemplo/databases/(default)/documents/';
const coordinates=['9.123411 -73.456702 0 12','9.1234110 -73.456702 111 3','9.123412 -73.456702 0 12',
  '9.123411 -73.456701 0 12','0 0','91 -73','sin GPS','9.234 -73.567'];
const fails=(status:number)=>(error:unknown)=>error instanceof KoboError&&error.status===status;

function fixture(tenantId='qa'){
  const surveyId=tenantId+'--enc-ejemplo';
  const config={tenants:new Set(['qa','qb']),server:'https://kobo.invalid',token:'prueba',salt:'solo-prueba'};
  const asset={name:'Satisfacción por hogar',content:structuredClone(KOBO_PAVING_CONTENT)};
  const definition=koboContentToSurvey(asset.content).survey;
  const survey={id:surveyId,tenantId,source:'kobo',externalId:uid,definition:{...definition,externalId:uid},excludedIds:[] as string[]};
  const docs=new Map<string,Record<string,unknown>>([[root+'encuestas/'+surveyId,survey]]);
  const ids=coordinates.map((_,index)=>String(index+1));
  const rows=ids.map(externalId=>{
    const id=surveyId+'--kobo-'+externalId;
    const row={surveyId,id,externalId,tenantId,source:'kobo',answers:{[field]:'9.123 -73.457'} as Record<string,unknown>};
    docs.set(root+'respuestas_encuesta/'+id,row);
    return row;
  });
  const calls:string[]=[],queries:number[][]=[];
  const fetchImpl:typeof fetch=async(input,init)=>{
    const url=new URL(String(input));
    calls.push(url.pathname);
    if(url.hostname==='firestore.googleapis.com'){
      assert.equal(new Headers(init?.headers).get('authorization'),'Bearer sesion');
      assert.equal(url.pathname,'/v1/'+root.slice(0,-1)+':batchGet');
      const {documents}=JSON.parse(String(init?.body));
      return Response.json(documents.map((name:string)=>docs.has(name)?
        {found:{name,fields:encodeFields(docs.get(name)!),updateTime:'1'}}:{missing:name}).reverse());
    }
    assert.equal(url.origin,config.server);
    assert.equal(new Headers(init?.headers).get('authorization'),'Token prueba');
    assert.equal(init?.method??'GET','GET');
    const base='/api/v2/assets/'+uid+'/';
    if(url.pathname===base)return Response.json(asset);
    assert.equal(url.pathname,base+'data/');
    assert.deepEqual(JSON.parse(url.searchParams.get('fields')!),['_id',path]);
    const requested=JSON.parse(url.searchParams.get('query')!)._id.$in as number[];
    queries.push(requested);
    const start=Number(url.searchParams.get('start'));
    const results=requested.slice(start,start+2).map(_id=>({_id,[path]:coordinates[_id-1],extra:'dato reservado'}));
    return Response.json({count:requested.length,results,next:start+results.length<requested.length?'https://ajeno.invalid/':null});
  };
  const ctx={projectId:'ejemplo',databaseId:'(default)',token:'sesion',tenantId,config,fetchImpl};
  return {ctx,body:{surveyId,field,ids},rows,survey,asset,calls,queries};
}

test('compara la posición original de Kobo sin confundir ubicaciones cercanas redondeadas al mismo punto',async()=>{
  const f=fixture();
  const result=await surveyGps(f.ctx,{...f.body,uid:'noElegiblePorElCliente'});
  assert.deepEqual(result.matches.map(m=>m.id),['1','2','3','4']);
  assert.equal(f.queries.length,4);
  const [first,second,north,east]=result.matches;
  assert.equal(first.key,second.key);
  assert.equal(new Set([first.key,north.key,east.key]).size,3);
  assert.match(first.key,/^[a-f0-9]{64}$/);
  assert.deepEqual(Object.keys(first).sort(),['id','key']);
  assert.doesNotMatch(JSON.stringify(result),/9\.123|-73\.45|dato reservado|prueba|sesion/);
  assert.equal((await surveyGps(f.ctx,{...f.body,ids:['1']})).matches[0].key,first.key);
  const other=fixture('qb');
  assert.notEqual((await surveyGps(other.ctx,other.body)).matches[0].key,first.key);
});

test('ignora GPS corregido, eliminado, excluido o cambiado en origen y mantiene correcciones de otras preguntas',async()=>{
  const f=fixture();
  f.rows[0].answers._correcciones=[field];
  f.rows[1].answers._correcciones=['otra'];
  delete f.rows[2].answers[field];
  f.survey.excludedIds=['4',f.rows[4].id];
  f.body.ids=['1','2','3','4','5','8'];
  assert.deepEqual((await surveyGps(f.ctx,f.body)).matches.map(m=>m.id),['2']);
  assert.deepEqual(f.queries,[[2,8]]);
  assert.deepEqual(await surveyGps(f.ctx,{...f.body,ids:['1','4']}),{matches:[]});
  assert.equal(f.queries.length,1);
});

test('comprueba organización, formulario, procedencia de cada envío y clasificación personal antes de leer datos',async()=>{
  for(const change of [
    (f:ReturnType<typeof fixture>)=>{f.ctx.config.tenants.clear();},
    (f:ReturnType<typeof fixture>)=>{f.survey.tenantId='qb';},
    (f:ReturnType<typeof fixture>)=>{f.survey.source='app';},
    (f:ReturnType<typeof fixture>)=>{f.survey.definition.externalId='distinto';},
    (f:ReturnType<typeof fixture>)=>{f.survey.definition.questions.find(q=>q.name===field)!.personal=true;},
    (f:ReturnType<typeof fixture>)=>{f.rows[0].tenantId='qb';},
    (f:ReturnType<typeof fixture>)=>{f.rows[0].source='file';},
    (f:ReturnType<typeof fixture>)=>{f.rows[0].externalId='2';},
    (f:ReturnType<typeof fixture>)=>{f.body.field='direccion';},
    (f:ReturnType<typeof fixture>)=>{f.body.ids=['999'];},
  ]){
    const f=fixture();change(f);
    await assert.rejects(surveyGps(f.ctx,f.body),fails(403));
    assert(!f.calls.some(s=>s.includes('/api/v2/')));
  }
  const f=fixture();
  f.asset.name='Encuesta previa a la pavimentación · Astrea, Cesar';
  await assert.rejects(surveyGps(f.ctx,f.body),fails(403));
  assert.equal(f.queries.length,0);
});

test('rechaza referencias ambiguas, campos arbitrarios, lotes excesivos y páginas de otra consulta',async()=>{
  const f=fixture();
  for(const ids of [[],['1','1'],['-1'],[1],['1,2'],['0'],['9'.repeat(19)],Array.from({length:201},(_,i)=>String(i+1))]){
    await assert.rejects(surveyGps(f.ctx,{...f.body,ids}),fails(422));
  }
  await assert.rejects(surveyGps(f.ctx,{...f.body,surveyId:'qb--enc-ejemplo'}),fails(422));
  await assert.rejects(surveyGps(f.ctx,{...f.body,field:'../ubicacion_gps'}),fails(422));
  assert.equal(f.calls.length,0);
  for(const results of [[{_id:7}],[{_id:1},{_id:1}],[]]){
    await assert.rejects(loadGpsPairs(f.ctx.config,uid,field,['1','2'],{fetchImpl:async url=>
      Response.json(url.includes('/data/')?{count:2,results}:f.asset)}),fails(409));
  }
});
