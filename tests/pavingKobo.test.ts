import test from 'node:test';
import assert from 'node:assert/strict';
import {koboConfig,getKoboSubmissions,listKoboForms} from '../src/server/kobo';
import {findPaving,readPaving} from '../src/server/pavingKobo';
import {installGps,withOptionalGps} from '../src/server/pavingGps';
import type {PavingAsset} from '../src/server/pavingIdentity';

const config=koboConfig({KOBO_API_TOKEN:'solo-prueba',KOBO_TENANT_IDS:'municipio'})!;
const uid='aEncuestaPrueba0';
function fixture(){
  const asset:PavingAsset={
    uid,name:'Encuesta previa a la pavimentación · Astrea, Cesar',asset_type:'survey',owner__username:'autor',
    has_deployment:true,deployment__active:true,version_id:'orig',deployed_version_id:'orig',
    content:{settings:{form_id:'astrea_previa_pavimentacion'},survey:[
      {name:'inicio',type:'begin_group'},{type:'note',name:'presentacion',label:['Participación voluntaria. Solo resultados generales.']},
      {name:'participa',type:'select_one'},{type:'end_group'},{name:'visita',type:'begin_group',relevant:"${participa} = 'si'"},
      {name:'predio',type:'text'},{name:'tipo_unidad',type:'select_one'},{name:'id_unidad',type:'calculate',calculation:'${predio}'},
      {name:'total_poblacion',type:'calculate',calculation:'${total_masculino}+${total_femenino}'},
      ...['tipo_registro','q01_conoce','q04_problema','q05_apoyo','q09_informa','q11_canal','q12_expectativa','cantidad_f_6','q13_observaciones'].map(name=>({name,type:'text'})),
      {type:'end_group'}],choices:[{name:'si',label:['Sí']}]}
  };
  const list=[asset],writes:string[]=[],requested:string[]=[];
  const fetchImpl=async(input:string,options?:RequestInit)=>{
    const url=new URL(input),path=url.pathname;
    requested.push(input);
    assert.equal(url.origin,config.server);
    if(path==='/api/v2/assets/')return Response.json({count:list.length,results:list});
    if(path==='/me/')return Response.json({username:'autor'});
    if(options?.method==='PATCH'){
      const body=JSON.parse(String(options.body));
      writes.push(path);
      if(path==='/api/v2/assets/'+uid+'/'){
        assert.deepEqual(Object.keys(body),['content']);
        asset.content=body.content;asset.version_id='nueva';
      }else{
        assert.equal(path,'/api/v2/assets/'+uid+'/deployment/');
        assert.deepEqual(body,{active:true,version_id:'nueva'});asset.deployed_version_id='nueva';
      }
      return Response.json({});
    }
    if(path==='/api/v2/assets/'+uid+'/')return Response.json(asset);
    if(path.endsWith('/data/')){
      const start=Number(url.searchParams.get('start'));
      const fields=JSON.parse(url.searchParams.get('fields')!);
      assert(!fields.some((k:string)=>/ubicacion_gps|latitud|longitud|observaciones|encuestador|predio|q03_acta/.test(k)));
      const results=Array.from({length:start?2:3},(_,i)=>({_id:i+start+1,_submission_time:'2025-01-01T12:00:00Z',
        'inicio/participa':'si','visita/fecha':'2025-01-01','visita/tipo_unidad':'hogar','visita/tipo_registro':'campo',
        'visita/id_unidad':'T001-P0000'+(i+start+1)+'-H1','visita/precision_metros':6,
        'cierre/q13_observaciones':'dato confidencial','visita/ubicacion_gps':'9.123456 -73.120000'}));
      return Response.json({count:5,results,next:start?null:'https://untrusted.invalid/'});
    }
    throw Error(path);
  };
  return {asset,list,writes,requested,fetchImpl};
}

test('agrega un punto opcional al proyecto, comprueba su versión y evita duplicar la pregunta',async()=>{
  const f=fixture(),original=structuredClone(f.asset.content!);
  assert.equal(await installGps(config,f),'gps-publicado');
  assert.equal(await installGps(config,f),'gps-existente');
  assert.deepEqual(f.writes,['/api/v2/assets/'+uid+'/','/api/v2/assets/'+uid+'/deployment/']);
  const rows=f.asset.content!.survey!;
  assert.equal(rows.filter(r=>r.type==='geopoint').length,1);
  const index=rows.findIndex(r=>r.name==='predio');
  assert.equal(rows[index+1].name,'ubicacion_gps');assert(!rows[index+1].required);
  assert.equal(rows[index+1].appearance,'hide-input');
  assert.equal(rows[index+5].name,'tipo_unidad');
  assert.deepEqual(rows.slice(index+5),original.survey!.slice(index+1));
  assert.match(String(rows[1].label),/autoriza/);
});

test('no modifica formularios con borradores pendientes, otra titularidad o GPS renombrado',async()=>{
  const f=fixture();f.asset.version_id='cambio';
  await assert.rejects(installGps(config,f),/borrador/);
  f.asset.version_id='orig';f.asset.owner__username='otro';
  await assert.rejects(installGps(config,f),/titular/);
  f.asset.content!.survey!.push({name:'punto_anterior',type:'geopoint'});
  assert.equal(withOptionalGps(f.asset.content!),undefined);
  assert.equal(await installGps(config,f),'gps-existente');
  assert.deepEqual(f.writes,[]);
});

test('no lee otra organización, no selecciona otra encuesta y rechaza coincidencias ambiguas',async()=>{
  const f=fixture();
  await assert.rejects(readPaving(config,'otra',f),/organización/);assert.equal(f.requested.length,0);
  f.list.push({...f.asset,uid:'aEncuestaPrueba2'});
  await assert.rejects(findPaving(config,f),/varias/);
  f.list.pop();f.asset.name='Consulta de obra';
  assert.equal((await findPaving(config,f)).uid,uid);
  f.asset.name='Satisfacción por pavimentación · Astrea';
  f.asset.content!.settings={form_id:'satisfaccion'};
  await assert.rejects(findPaving(config,f),/no figura/);
  assert.deepEqual(f.writes,[]);
});

test('reconoce por diseño la previa renombrada sin la antigua pregunta del acta',async()=>{
  const f=fixture();
  f.asset.name='Visitas a hogares';
  f.asset.content!.settings={};
  const names=['q02_medios','q05_medidas','q06_garaje','q07_acueducto','q08_alcantarillado','q10_categoria','control_total','cantidad_m_6'];
  f.asset.content!.survey!.push(...names.map(name=>({name,type:'text'})));
  assert.equal((await findPaving(config,f)).uid,uid);
  assert.deepEqual(f.writes,[]);
});

test('consulta paginada, sin enviar registros al navegador ni admitir la importación individual',async()=>{
  const f=fixture();await installGps(config,f);
  const data=await readPaving(config,'municipio',f);
  assert.equal(data.summary.received,5);assert.equal(data.summary.households,5);assert.equal(data.summary.withGps,5);
  assert.doesNotMatch(JSON.stringify(data),/T001|9\.123456|dato confidencial|solo-prueba/);
  assert.deepEqual(await listKoboForms(config,f),[]);
  await assert.rejects(getKoboSubmissions(config,uid,0,f),/resultados generales/);
  assert.equal(f.requested.filter(r=>r.includes('/data/')).length,2);
});

test('detiene la consulta si se repite una página y no inventa datos en un borrador',async()=>{
  const f=fixture();
  await assert.rejects(readPaving(config,'municipio',{fetchImpl:(url,init)=>f.fetchImpl(url.replace(/start=3/,'start=0'),init)}),/incompleto/);
  f.asset.has_deployment=f.asset.deployment__active=false;f.asset.deployed_version_id=undefined;
  const data=await readPaving(config,'municipio',f);
  assert.equal(data.deployed,false);assert.equal(data.summary.received,0);
  assert.equal(await installGps(config,f),'gps-en-borrador');assert.equal(f.writes.length,1);
});

test('una vista desactualizada no puede publicar sobre cambios en curso',async()=>{
  const f=fixture();
  const data=await readPaving(config,'municipio',f);
  assert.equal(data.updateVersion,'orig');
  f.asset.version_id='edicion';
  await assert.rejects(installGps(config,f,data.updateVersion),/cambio-concurrente/);
  assert.deepEqual(f.writes,[]);
});

test('en la previa activa, solo se piden celdas consentidas y el enlace de captura se limita a Kobo',async()=>{
  const f=fixture();
  f.asset.deployment__links={offline_url:'https://ee.kobotoolbox.org/x/ejemplo'};
  const old=await readPaving(config,'municipio',f);
  assert.equal(old.collectUrl,f.asset.deployment__links.offline_url);
  const requested=()=>JSON.parse(new URL(f.requested.filter(k=>k.includes('/data/')).at(-1)!).searchParams.get('fields')!);
  assert(!requested().includes('visita/zona_gps'));
  f.asset.content!.survey!.push({type:'calculate',name:'zona_gps'},{type:'select_one',name:'autoriza_gps'},{type:'select_one',name:'q11_profesional'});
  f.asset.deployment__links={offline_url:'https://ee.kobotoolbox.org.example.org/x/ejemplo'};
  const updated=await readPaving(config,'municipio',f);
  assert.equal(updated.collectUrl,undefined);
  for(const key of ['visita/autoriza_gps','visita/zona_gps','cierre/q11_profesional'])assert(requested().includes(key));
  assert(!requested().some((k:string)=>/ubicacion_gps|latitud|longitud|observaciones|encuestador|predio|q03_acta/.test(k)));
});

function coverageFixture(){
  const f=fixture();
  f.asset.content!.survey!.splice(7,0,{type:'geopoint',name:'ubicacion_gps'},{type:'calculate',name:'zona_gps'},{type:'select_one',name:'autoriza_gps'});
  const row=(n:number,patch:Record<string,unknown>={})=>({
    _id:n,_submission_time:'2025-02-01T12:30:00Z','visita/fecha':'2025-02-01',
    'inicio/participa':'si','visita/tipo_unidad':'hogar','visita/tipo_registro':'campo',
    'visita/id_unidad':'T001-P'+String(n).padStart(5,'0')+'-H1',
    'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98',...patch,
  });
  const rows=[
    row(1),row(2),row(3),row(4),row(5),row(6,{'visita/tipo_unidad':'local','visita/id_unidad':'T001-P00006-L'}),
    row(7,{'visita/zona_gps':'9.51 -73.99'}),row(8,{'visita/autoriza_gps':'no'}),
    row(9,{'visita/tipo_registro':'piloto'}),row(10),row(10,{_id:11,'visita/autoriza_gps':'no'}),
    row(12,{'visita/zona_gps':'0 0'}),row(13,{_validation_status:{uid:'validation_status_not_approved'}}),
  ];
  const coords=['9.498104 -73.978501 0 3','9.498103 -73.978501 11 8','9.4981030 -73.978501 32 10',
    '9.498103 -73.978502 0 7','9.498103 -73.978501 11 4','9.498104 -73.9785010 9 4'];
  const calls:URL[]=[];
  const fetchImpl=async(input:string,init?:RequestInit)=>{
    const url=new URL(input);
    if(!url.pathname.endsWith('/data/'))return f.fetchImpl(input,init);
    calls.push(url);
    const params=url.searchParams;
    if(!params.get('query'))return Response.json({count:rows.length,results:rows});
    const requested=JSON.parse(params.get('query')!)._id.$in as number[];
    const start=Number(params.get('start'));
    const page=requested.slice(start,start+5);
    const results=page.map(_id=>({_id,'visita/ubicacion_gps':coords[_id-1],extra:'reservado'}));
    return Response.json({count:requested.length,results,next:start+results.length<requested.length?'https://ajeno.invalid/':null});
  };
  return {f,calls,fetchImpl,rows,row,coords};
}

test('solo el mapa compara pares GPS autorizados, tras retirar pruebas y duplicados, y entrega tamaños ordenados por zona',async()=>{
  const {calls,fetchImpl}=coverageFixture();
  const dashboard=await readPaving(config,'municipio',{fetchImpl});
  assert.equal(calls.length,1);
  assert(!calls[0].searchParams.get('fields')!.includes('ubicacion_gps'));
  assert.deepEqual(dashboard.summary.coverage,[{latitude:9.5,longitude:-73.98,count:6},{latitude:9.51,longitude:-73.99,count:1}]);
  const data=await readPaving(config,'municipio',{fetchImpl,compareGps:true});
  assert.equal(calls.length,4);
  for(const url of calls.slice(2)){
    assert.equal(url.origin,config.server);
    assert.deepEqual(JSON.parse(url.searchParams.get('fields')!),['_id','visita/ubicacion_gps']);
    assert.deepEqual(JSON.parse(url.searchParams.get('query')!),{
      _id:{$in:[1,2,3,4,5,6]},'inicio/participa':'si','visita/autoriza_gps':'si','visita/tipo_registro':'campo',
    });
  }
  assert.deepEqual(data.summary.coverage,[
    {latitude:9.5,longitude:-73.98,count:6,pointCounts:[3,2,1]},
    {latitude:9.51,longitude:-73.99,count:1,pointCounts:[1]},
  ]);
  assert.deepEqual({...data.summary,coverage:[]},{...dashboard.summary,coverage:[]});
  assert.doesNotMatch(JSON.stringify(data),/9\.498|73\.978|T001|ubicacion_gps|reservado|_id|_uuid|solo-prueba/);
});

test('una visita sola o un borrador no requieren consultar ninguna coordenada individual',async()=>{
  const {f,rows,calls,fetchImpl}=coverageFixture();
  f.asset.version_id='borrador';
  const draft=await readPaving(config,'municipio',{fetchImpl,compareGps:true});
  assert.equal(calls.length,1);
  assert.equal(draft.summary.coverage[0].unverified,true);
  f.asset.version_id='orig';
  rows.length=1;
  const single=await readPaving(config,'municipio',{fetchImpl,compareGps:true});
  assert.equal(calls.length,2);
  assert.deepEqual(single.summary.coverage,[{latitude:9.5,longitude:-73.98,count:1,pointCounts:[1]}]);
});

test('si falta un punto, la lectura cambió de zona o Kobo no confirma, no se inventan coincidencias',async()=>{
  for(const kind of ['missing','stale','network','foreign']){
    const {coords,fetchImpl}=coverageFixture();
    if(kind==='missing')coords[0]='';
    if(kind==='stale')coords[0]='9.5199 -73.979 0 7';
    const data=await readPaving(config,'municipio',{compareGps:true,fetchImpl:async(input,init)=>{
      if(new URL(input).searchParams.has('query')){
        if(kind==='network')return new Response('reservado',{status:503});
        if(kind==='foreign')return Response.json({count:1,results:[{_id:9,'visita/ubicacion_gps':'9.4981 -73.9785'}]});
      }
      return fetchImpl(input,init);
    }});
    assert.deepEqual(data.summary.coverage,[
      {latitude:9.5,longitude:-73.98,count:6,pointCounts:[1,1,1,1,1,1],unverified:true},
      {latitude:9.51,longitude:-73.99,count:1,pointCounts:[1]},
    ],kind);
    assert.equal(data.summary.received,13);
    assert.equal(data.summary.households,9);
    assert.doesNotMatch(JSON.stringify(data),/9\.498|73\.978|T001|ubicacion_gps|reservado/);
  }
});

test('las coincidencias de una zona se cuentan entre lotes de referencias diferentes',async()=>{
  const {rows,row,coords,fetchImpl}=coverageFixture();
  rows.length=0;
  for(let i=1;i<=151;i++){rows.push(row(i));coords[i-1]='9.498102 -73.978501 1 2';}
  const data=await readPaving(config,'municipio',{fetchImpl,compareGps:true});
  assert.deepEqual(data.summary.coverage,[{latitude:9.5,longitude:-73.98,count:151,pointCounts:[151]}]);
});

test('la versión impresa no consulta textos y conserva la autorización al contrastar el GPS',async()=>{
  const {f,calls,fetchImpl,rows}=coverageFixture();
  const names=['visita','fecha','formato_impreso','autoriza_gps','zona_gps','ubicacion_gps','q01_conoce',
    'q02_medios','q04_problema','q05_apoyo','q06_garaje','q07_conexiones','cantidad_m_6','cantidad_f_6',
    'total_poblacion','q10_con_dato','q11_con_dato','q12_expectativa','q13_con_dato'];
  f.asset.content!.survey=names.map(name=>({name,type:name==='ubicacion_gps'?'geopoint':'calculate'}));
  f.asset.name='Visitas sin códigos';
  f.asset.content!.settings={};
  rows.length=5;
  rows.forEach((r,i)=>Object.assign(r,{
    'visita/formato_impreso':'papel11','inicio/participa':'','visita/tipo_registro':'',
    'visita/id_unidad':'','visita/tipo_unidad':'','visita/autoriza_gps':i===4?'':'si',
    'cierre/q10_con_dato':'si','cierre/q10_entidad_texto':'privado',
  }));
  const {summary}=await readPaving(config,'municipio',{fetchImpl,compareGps:true});
  assert.equal(summary.paperRecords,5);
  assert.equal(summary.questions.find(q=>q.label.startsWith('8.'))?.base,5);
  assert.deepEqual(summary.coverage[0].pointCounts,[2,1,1]);
  const fields=calls[0].searchParams.get('fields')!;
  assert.match(fields,/q10_con_dato/);
  assert.doesNotMatch(fields,/q08_|ubicacion_gps|_texto|observaciones|cedula|firma|telefono|nombre|direccion|especifique|descripcion/);
  const query=JSON.parse(calls[1].searchParams.get('query')!);
  assert.equal(query['visita/autoriza_gps'],'si');
  assert.deepEqual(query._id.$in,[1,2,3,4]);
  assert.deepEqual(query.$or,[{'visita/formato_impreso':'papel11'},{'inicio/participa':'si','visita/tipo_registro':'campo'}]);
  assert.doesNotMatch(JSON.stringify(summary),/privado|9\.498/);
  await assert.rejects(getKoboSubmissions(config,uid,0,f),/resultados generales/);
});
