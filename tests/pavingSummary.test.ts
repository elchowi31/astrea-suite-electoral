import test from 'node:test';
import assert from 'node:assert/strict';
import {PAVING_FIELDS,summarizePaving} from '../src/server/pavingSummary';

function visit(n:number, patch:Record<string,unknown>={}):Record<string,unknown>{
  return {
    _id:n,_submission_time:'2025-04-01T08:00:00', 'inicio/participa':'si','visita/tipo_registro':'campo',
    'visita/fecha':'2025-04-01','visita/tipo_unidad':'hogar','visita/numero_hogar':1,
    'visita/id_unidad':'T001-P'+String(n).padStart(5,'0')+'-H1','visita/precision_metros':'7.25',
    'informacion/q01_conoce':'si','informacion/q02_medios':'jac radio','informacion/q03_acta':'si',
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
    population:0,validHouseholds:0,withGps:0,questions:[],groups:[]});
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
  assert.equal(out.questions.length,22);
  assert.equal(q('2.').base,2);
  assert.equal(q('2.').multiple,true);
  assert.equal(q('2.').options.reduce((sum,item)=>sum+item.count,0),3);
  assert.equal(q('3.').base,4);
  assert.equal(q('5a.').base,3);
  assert.equal(q('5a.').options.find(i=>i.label==='Rampa o paso sin escalones')?.count,3);
  assert.equal(q('10a.').base,0);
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
  assert.equal(out.questions.find(q=>q.label.startsWith('11.'))?.base,8);
});

test('la consulta omite textos y coordenadas y la respuesta solo contiene agregados y etiquetas del formulario',()=>{
  const forbidden=/ubicacion_gps|_geolocation|latitud|longitud|observaciones|encuestador|localidad|predio|tramo|direccion/i;
  assert.equal(PAVING_FIELDS.some(field=>forbidden.test(field)),false);
  assert.equal(PAVING_FIELDS.length,new Set(PAVING_FIELDS).size);
  const out=summarizePaving([
    visit(1,{'visita/ubicacion_gps':'9.55555 -73.44444','visita/encuestador':'E888','cierre/q13_observaciones':'privado'}),
    visit(2,{'visita/precision_metros':'','cierre/q11_canal':'privado'}),
    visit(3,{'visita/precision_metros':-1}),visit(4,{'visita/precision_metros':null}),visit(5),
  ]);
  assert.equal(out.withGps,2);
  assert.doesNotMatch(JSON.stringify(out),/T001|P00001|E888|privado|9\.55555|_submission_time|2025-04-01/);
});
