import test from 'node:test';
import assert from 'node:assert/strict';
import {PAVING_FIELDS,pavingQuestions,summarizePaving} from '../src/server/pavingSummary';

function visit(n:number, patch:Record<string,unknown>={}):Record<string,unknown>{
  return {
    _id:n,_submission_time:'2025-04-01T08:00:00', 'inicio/participa':'si','visita/tipo_registro':'campo',
    'visita/fecha':'2025-04-01','visita/tipo_unidad':'hogar','visita/numero_hogar':1,
    'visita/id_unidad':'T001-P'+String(n).padStart(5,'0')+'-H1','visita/precision_metros':'7.25',
    'informacion/q01_conoce':'si','informacion/q02_medios':'jac radio','accesos/q04_problema':'polvo',
    'accesos/q05_apoyo':'si','accesos/q05_medidas':'rampa','cierre/q11_canal':'si',
    'poblacion/q09_informa':'si','poblacion/grupos_edad_presentes':'edad_1 edad_5',
    'poblacion/total_hogar_declarado':3,'poblacion/total_poblacion':3,
    'poblacion/cantidad_m_1':0,'poblacion/cantidad_f_1':1,'poblacion/total_edad_1':1,
    'poblacion/cantidad_m_5':1,'poblacion/cantidad_f_5':1,'poblacion/total_edad_5':2,
    'poblacion/total_masculino':1,'poblacion/total_femenino':2,
    ...patch,
  };
}

test('solo entrega avance con menos de cinco hogares válidos de campo',()=>{
  const local=visit(6,{'visita/tipo_unidad':'local','visita/id_unidad':'T001-P00006-L','visita/numero_hogar':''});
  const summary=summarizePaving([
    visit(1),visit(2),visit(3),visit(4),visit(5,{'visita/tipo_registro':'piloto'}),
    local,{...local,_id:7},visit(8,{'inicio/participa':'no'}),visit(9,{'visita/fecha':'2025-02-30'}),
    visit(10,{'visita/fecha':'2999-12-31'}),visit(11,{'visita/id_unidad':'T000-P00011-H1'}),
    visit(12,{'visita/numero_hogar':2}),visit(13,{_validation_status:{uid:'validation_status_not_approved'}}),
    visit(14,{_submission_time:'incorrecto'}),visit(15,{_id:0}),
  ]);
  assert.deepEqual(summary,{received:15,households:4,shops:1,pilots:1,duplicates:1,discarded:8,
    population:0,validHouseholds:0,withGps:0,coverage:[],questions:[],groups:[]});
  assert.equal(summarizePaving([]).questions.length,0);
});

test('conserva el último envío por unidad y desempata por id numérico independientemente del orden',()=>{
  const rows=[
    visit(1,{_id:101,_submission_time:'2025-04-01T04:00:00-05:00','informacion/q01_conoce':'no'}),
    visit(1,{_id:102,_submission_time:'2025-04-01T08:59:59Z'}), visit(2),
    visit(2,{_id:10,'informacion/q01_conoce':'no'}),visit(3),visit(4),visit(5),visit(6),
    visit(6,{_id:11,_validation_status:'validation_status_not_approved'}),
  ];
  const out=summarizePaving(rows);
  assert.deepEqual(summarizePaving(rows.reverse()),out);
  assert.equal(out.households,5);
  assert.equal(out.duplicates,3);
  assert.equal(out.discarded,1);
  assert.equal(out.questions.find(q=>q.label.startsWith('1.'))?.options.find(o=>o.label==='Sí')?.count,3);
  assert.equal(out.questions.find(q=>q.label.startsWith('2.'))?.base,3);
});

test('respeta los saltos del formulario y usa como base las respuestas válidas a cada pregunta',()=>{
  const out=summarizePaving([
    visit(1,{'informacion/q02_medios':['jac','radio'],'cierre/q10_conoce_entidad':'no','cierre/q10_categoria':'municipal'}),
    visit(2,{'informacion/q02_medios':'jac jac','accesos/q05_apoyo':'no'}),
    visit(3,{'informacion/q02_medios':'pnr radio','accesos/q05_medidas':'desconocida'}),
    visit(4,{'informacion/q02_medios':'ns','visita/numero_hogar':2,'visita/id_unidad':'T001-P00001-H2'}),
    visit(5,{'informacion/q01_conoce':'no','accesos/q05_medidas':'paso rampa'}),
  ]);
  const q=(prefix:string)=>out.questions.find(x=>x.label.startsWith(prefix))!;
  assert.equal(out.questions.length,21);
  assert.equal(q('2.').base,2);
  assert.equal(q('2.').multiple,true);
  assert.equal(q('2.').options.reduce((sum,item)=>sum+item.count,0),3);
  assert.match(q('3.').label,/principal problema/);
  assert.equal(q('3.').base,5);
  assert.equal(q('4a.').base,3);
  assert.equal(q('4a.').options.find(i=>i.label==='Rampa o paso sin escalones')?.count,3);
  assert.equal(q('9a.').base,0);
});

test('la pregunta retirada se excluye del tablero sin perder las visitas anteriores ni mezclar respuestas',()=>{
  const rows=[1,2,3,4,5].map(i=>visit(i,{'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98'}));
  const mixed=rows.map((r,i)=>i<3?{...r,'informacion/q03_acta':'si'}:r);
  assert(!PAVING_FIELDS.includes('informacion/q03_acta'));
  assert(!pavingQuestions.some(q=>/acta de vecindad/i.test(q.label)));
  const out=summarizePaving(mixed);
  assert.deepEqual(out,summarizePaving(rows));
  assert.equal(out.coverage[0].count,5);
  const problem=out.questions.find(q=>q.label.startsWith('3.'))!;
  assert.equal(problem.options.find(o=>o.label==='Polvo')?.count,5);
});

test('excluye del conteo de personas los hogares inconsistentes sin perder sus demás respuestas',()=>{
  const out=summarizePaving([
    visit(1),visit(2,{'poblacion/poblacion_m_1':0,'poblacion/poblacion_f_1':1}),
    visit(3,{'poblacion/total_hogar_declarado':5}),visit(4,{'poblacion/total_masculino':2}),
    visit(5,{'poblacion/grupos_edad_presentes':'edad_5'}),visit(6,{'poblacion/poblacion_m_1':1}),
    visit(7,{'poblacion/total_edad_1':2}),visit(8,{'poblacion/q09_informa':'no'}),
  ]);
  assert.equal(out.households,8);
  assert.equal(out.validHouseholds,2);
  assert.equal(out.population,6);
  assert.equal(out.groups.length,6);
  assert.deepEqual(out.groups[0],{label:'0 a 5 años',men:0,women:2});
  assert.deepEqual(out.groups[4],{label:'27 a 59 años',men:2,women:2});
  assert.equal(out.questions.find(q=>q.label.startsWith('10a.'))?.base,8);
});

test('la consulta omite textos y coordenadas exactas y la respuesta solo contiene agregados y etiquetas del formulario',()=>{
  const forbidden=/ubicacion_gps|_geolocation|latitud|longitud|observaciones|encuestador|localidad|predio|tramo|direccion/i;
  assert.equal(PAVING_FIELDS.some(field=>forbidden.test(field)),false);
  assert.equal(PAVING_FIELDS.length,new Set(PAVING_FIELDS).size);
  const out=summarizePaving([
    visit(1,{'visita/ubicacion_gps':'9.55555 -73.44444','visita/encuestador':'E888','cierre/q13_observaciones':'privado'}),
    visit(2,{'visita/precision_metros':'','cierre/q11_canal':'privado'}),
    visit(3,{'visita/precision_metros':-1}),visit(4,{'visita/precision_metros':null}),visit(5),
  ]);
  assert.equal(out.withGps,2);
  assert.deepEqual(out.coverage,[]);
  assert.doesNotMatch(JSON.stringify(out),/T001|P00001|E888|privado|9\.55555|_submission_time|2025-04-01/);
});

test('la pregunta 10 sobre el profesional y la 10a sobre el canal usan bases independientes',()=>{
  const out=summarizePaving([visit(1),visit(2,{'cierre/q11_profesional':'si'}),visit(3,{'cierre/q11_profesional':'no'}),
    visit(4,{'cierre/q11_profesional':'ns'}),visit(5,{'cierre/q11_profesional':'pnr'}),visit(6,{'cierre/q11_profesional':'nombre ajeno'})]);
  assert.equal(pavingQuestions.length,13);
  assert.equal(out.questions.length,22);
  const professional=out.questions.find(q=>q.label.startsWith('10.'))!;
  assert.match(professional.label,/profesional que formuló/);
  assert.equal(professional.base,4);
  assert.deepEqual(professional.options.map(o=>o.count),[1,1,1,1]);
  assert.equal(out.questions.find(q=>q.label.startsWith('10a.'))?.base,6);
  assert.doesNotMatch(JSON.stringify(out),/nombre ajeno/);
});

test('la cobertura empieza en la primera visita y agrupa hogares y locales por zona autorizada',()=>{
  const gps={'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98'};
  const one=summarizePaving([visit(1,gps)]);
  assert.deepEqual(one.coverage,[{latitude:9.5,longitude:-73.98,count:1}]);
  assert.deepEqual(one.questions,[]);
  const rows=[visit(1,gps),visit(2,{...gps,'visita/zona_gps':'9.49810 -73.97850'}),
    visit(3,{...gps,'visita/tipo_unidad':'local','visita/id_unidad':'T001-P00003-L','visita/numero_hogar':''}),
    visit(4,{...gps,'visita/zona_gps':'9.51 -73.97'})];
  const out=summarizePaving(rows);
  assert.equal(out.households,3);
  assert.equal(out.shops,1);
  assert.deepEqual(out.coverage,[{latitude:9.5,longitude:-73.98,count:3},{latitude:9.51,longitude:-73.97,count:1}]);
  assert.deepEqual(out.coverage,summarizePaving(rows.reverse()).coverage);
  assert.doesNotMatch(JSON.stringify(out),/9\.4981|73\.9785|P0000/);
});

test('ninguna posición cruda, ajena, de prueba, no autorizada o reemplazada entra en el mapa',()=>{
  const gps={'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98'};
  const attempts=[
    {'visita/autoriza_gps':'si','visita/ubicacion_gps':'9.50 -73.98 0 5','visita/latitud':9.5,'visita/longitud':-73.98},
    {'visita/zona_gps':'9.50 -73.98'}, {...gps,'visita/autoriza_gps':'no'}, {...gps,'visita/autoriza_gps':['si']},
    {...gps,'visita/tipo_registro':'piloto'}, {...gps,'inicio/participa':'no'}, {...gps,'visita/fecha':'2999-01-01'},
    {...gps,'visita/tipo_unidad':'local'}, {...gps,_validation_status:{uid:'validation_status_not_approved'}},
    ...['0 0','41.90 -74.10','9.50 -96.00','9.50 -73.98 0 5','9.50,-73.98','9.50 -73.98 comentario'].map(zone=>({...gps,'visita/zona_gps':zone})),
  ];
  assert.deepEqual(summarizePaving(attempts.map((patch,i)=>visit(i+1,patch))).coverage,[]);
  const older=visit(1,gps);
  for(const patch of [{'visita/autoriza_gps':'no'},{'inicio/participa':'no'},{_validation_status:'validation_status_not_approved'}]){
    assert.deepEqual(summarizePaving([older,visit(1,{...gps,...patch,_id:99})]).coverage,[]);
  }
});

test('solo se ofrecen a la comparación transitoria los envíos finales con GPS autorizado y zona válida',()=>{
  const gps={'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98'};
  const rows=[
    visit(1,gps),visit(2,gps),visit(2,{...gps,_id:99,'visita/autoriza_gps':'no'}),
    visit(3,{...gps,_validation_status:'validation_status_not_approved'}),
    visit(4,{...gps,'inicio/participa':'no'}),visit(5,{...gps,'visita/tipo_registro':'piloto'}),
    visit(6,{...gps,'visita/zona_gps':'0 0'}),visit(7,{...gps,'visita/id_unidad':'T001-P00007-L','visita/tipo_unidad':'local'}),
  ];
  const ids:string[]=[];
  const report=summarizePaving(rows,(_zone,id)=>ids.push(id));
  assert.deepEqual(ids,['1','7']);
  assert.deepEqual(report,summarizePaving(rows));
  assert.deepEqual(report.coverage,[{latitude:9.5,longitude:-73.98,count:2}]);
});

const printed=(id:number,patch:Record<string,unknown>={})=>({
  _id:id,_submission_time:'2025-03-21T04:12:11Z','visita/fecha':'2025-03-20','visita/formato_impreso':'papel11',
  'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98','visita/precision_metros':3,
  'visita/tenencia':'comerciante','informacion/q01_conoce':'no','informacion/q02_medios':'no_enterado',
  'accesos/q04_problema':'polvo','redes/q07_conexiones':'si',
  'poblacion/cantidad_m_1':1,'poblacion/cantidad_f_6':2,'poblacion/total_poblacion':3,
  'cierre/q10_con_dato':'si','cierre/q11_con_dato':'no','cierre/q13_con_dato':'no',
  'cierre/q11_profesional_texto':'reservado','visita/cedula':'privado',...patch,
});

test('la previa impresa sigue los once numerales del Word con población y cobertura de textos',()=>{
  assert.deepEqual(pavingQuestions.slice(2).map(q=>q.label.split('.')[0]),Array.from({length:11},(_,i)=>String(i+1)));
  assert.equal(pavingQuestions.find(q=>q.kind==='population')?.options.at(-1),'Mayor de 60 años');
  assert.equal(pavingQuestions.filter(q=>q.kind==='text').length,3);
  assert.doesNotMatch(JSON.stringify(pavingQuestions),/acta de vecindad|estado cree|puede informar|código/i);
  const out=summarizePaving([
    printed(1),printed(2,{'visita/autoriza_gps':['si']}),printed(3,{'visita/autoriza_gps':'no'}),
    printed(4,{'visita/autoriza_gps':'','poblacion/cantidad_f_6':-1}),printed(5,{'informacion/q02_medios':'jac reunion'}),
    printed(6,{'informacion/q02_medios':'no_enterado jac','poblacion/total_poblacion':7}),
    printed(7,{_validation_status:'validation_status_not_approved'}), printed(1),
  ]);
  assert.equal(out.paperRecords,6);
  assert.equal(out.households,6);
  assert.equal(out.duplicates,1);
  assert.equal(out.discarded,1);
  assert.equal(out.withGps,4);
  assert.deepEqual(out.coverage,[{latitude:9.5,longitude:-73.98,count:4}]);
  assert.equal(out.population,12);
  assert.equal(out.validHouseholds,4);
  assert.deepEqual(out.groups[5],{label:'Mayor de 60 años',men:0,women:8});
  const q=(num:number)=>out.questions.find(q=>q.label.startsWith(num+'.'))!;
  assert.equal(q(2).base,5);
  assert.equal(q(2).options.at(-1)?.count,4);
  assert.equal(q(3).options[0].count,6);
  assert.equal(q(6).options[1].count,6);
  assert.deepEqual(q(8).options.map(o=>o.count),[6,0]);
  assert.deepEqual(q(9).options.map(o=>o.count),[0,6]);
  assert.equal(q(11).base,6);
  assert.doesNotMatch(JSON.stringify(out),/reservado|privado|q11_profesional_texto|_id|papel11/);
});

test('un envío impreso nunca se combina por cercanía con otro ni se mezcla con respuestas antiguas',()=>{
  const old=visit(1,{'visita/autoriza_gps':'si','visita/zona_gps':'9.50 -73.98'});
  const rows=[printed(2),printed(3),printed(4),printed(5),old];
  const limited=summarizePaving(rows);
  assert.equal(limited.households,5);
  assert.equal(limited.paperRecords,4);
  assert.equal(limited.questions.length,0);
  assert.equal(limited.population,15);
  const out=summarizePaving([...rows,printed(6)]);
  assert.equal(out.questions.find(q=>q.label.startsWith('3.'))?.base,5);
  assert.equal(out.coverage[0].count,6);
});

test('la previa muestra la cantidad con GPS autorizado a partir de la primera visita sin abrir el detalle',()=>{
  for(const n of [1,2,4]){
    const visits=Array.from({length:n},(_,i)=>printed(i+1,{'visita/autoriza_gps':i%2?'si':['si']}));
    const summary=summarizePaving(visits);
    assert.equal(summary.withGps,n);
    assert.equal(summary.coverage.reduce((sum,c)=>sum+c.count,0),n);
    assert.equal(summary.households,n);
    assert.equal(summary.questions.length,0);
    assert.equal(summary.groups.length,0);
    assert.equal(summary.validHouseholds,0);
  }
});

test('la previa cuenta las ubicaciones visibles, sin confundir precisión con punto y respetando el permiso GPS',()=>{
  const visits=[
    printed(1,{'visita/precision_metros':'0'}),
    printed(2,{'visita/precision_metros':''}),
    printed(3,{'visita/zona_gps':''}),
    printed(4,{'visita/autoriza_gps':'no'}),
    printed(5,{'visita/zona_gps':'0 0'}),
    printed(6,{'visita/zona_gps':'9.48 -73.97'}),
    printed(7,{_validation_status:'validation_status_not_approved'}),
  ];
  const summary=summarizePaving(visits);
  assert.equal(summary.households,6);
  assert.equal(summary.withGps,3);
  assert.equal(summary.coverage.reduce((sum,c)=>sum+c.count,0),summary.withGps);
  assert.equal(summary.coverage.length,2);
});
