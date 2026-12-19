import test from 'node:test';
import assert from 'node:assert/strict';
import {googleFormToSurvey,koboContentToSurvey,type SurveyResponse,type SurveyDefinition} from '../src/lib/surveys';
import {PAVING_SATISFACTION_TEMPLATE as paving} from '../src/lib/surveyTemplates';
import {KOBO_PAVING_CONTENT} from './fixtures/koboPavingForm';
import {databaseSheets,surveySheets} from '../src/lib/surveyExport';
import {
  ALL_SEGMENTS, analyzeSurvey, calculations, compareGroups, formatNumber, percent, positive, prepareSurvey,
  ratio, score, surveyDay,
} from '../src/lib/surveyAnalytics';

const row=(id:string,answers:SurveyResponse['answers'],extra:Partial<SurveyResponse>={}):SurveyResponse=>({
  id,answers,source:'kobo',submittedAt:'2026-12-06T18:00:00Z',...extra,
});
const sample=[
  row('old',{localidad:'Sur',q08_general:1},{householdKey:'A',submittedAt:'2026-12-05T16:00:00Z'}),
  row('new',{localidad:'Norte',tramo_vial:'Uno',perfil_encuestado:['residente','residente','comerciante'],
    q08_general:5,q01_calidad:3,q09_impacto:'si_mucho',q14_continuidad:'si',total_hogar_declarado:4,
    cantidad_m_1:0,cantidad_f_1:1,cantidad_m_5:1,cantidad_f_5:2},{householdKey:'A'}),
  row('other',{localidad:'Sur',tramo_vial:'Dos',perfil_encuestado:['comerciante'],q08_general:'3',
    q01_calidad:4,q09_impacto:'si_poco',q14_continuidad:'no',total_hogar_declarado:2,cantidad_m_5:2},{source:'app'}),
  row('test',{q08_general:2},{householdKey:'A',externalId:'external',submittedAt:'2026-12-07T17:00:00Z'}),
];

test('pavimentación usa la nota general y las bases y operaciones del segmento',()=>{
  const base=prepareSurvey(paving,sample,['external']);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.deepEqual([base.received,base.excluded,base.duplicates,m.count],[4,1,1,2]);
  assert.equal(m.ratings.length,8);
  assert.equal(m.overall.name,'q08_general');
  assert.deepEqual([score(m.overall),m.overall.average,m.overall.satisfied],[8,4,.5]);
  assert.equal(m.ratings[0].average,3.5);
  assert.deepEqual(m.indicators.map(i=>[i.count,i.choice.answered]),[[2,2],[1,2]]);
  assert.deepEqual([m.population.households,m.population.declared,m.population.breakdown],[2,6,6]);
  const math=calculations(base,m).map(l=>l.math).join(' ');
  assert.match(math,/4 recibidas − 1 de prueba − 1 repetida = 2/);
  assert.match(math,/8 puntos ÷ 2 calificaciones = 4/);
  assert.match(math,/1 ÷ 2 × 100 = 50\s*%/);
  assert.match(math,/2 hogares = 6 personas/);
  assert.equal(m.inconsistent,0);
});

test('se excluye por marca, ID interno o externo antes de deduplicar y luego se combinan filtros',()=>{
  const base=prepareSurvey(paving,[...sample,row('marked',{},{excluded:true}),row('internal',{})],['external','internal']);
  assert.equal(base.excluded,3);
  assert.equal(analyzeSurvey(base,{...ALL_SEGMENTS,to:'2026-12-05'}).count,0);
  assert.equal(analyzeSurvey(base,{...ALL_SEGMENTS,answers:{localidad:['Sur']},source:'kobo'}).count,0);
  const m=analyzeSurvey(base,{from:'2026-12-06',to:'2026-12-06',source:'kobo',
    answers:{localidad:['Sur','Norte'],tramo_vial:['Uno'],perfil_encuestado:['comerciante'],q08_general:['5']}});
  assert.deepEqual(m.selected.map(r=>r.id),['new']);
  assert.equal(m.outside,1);
  assert.ok(m.descriptions.includes('Perfil de la persona encuestada · Comerciante'));
  assert.equal(analyzeSurvey(base,ALL_SEGMENTS).count,2);
});

test('la última fecha compara instantes y los envíos sin clave se conservan',()=>{
  const base=prepareSurvey(paving,[
    row('a',{},{householdKey:'A',submittedAt:'2026-12-04T20:00:00-05:00'}),
    row('b',{},{householdKey:'A',submittedAt:'2026-12-05T00:45:00Z'}),
    row('c',{},{householdKey:'A',submittedAt:'inválida'}),
    row('d',{}),row('e',{},{householdKey:' '}),
  ],[]);
  assert.deepEqual(base.kept.map(r=>r.id),['a','d','e']);
});

test('fecha de aplicación estricta, medianoche en Bogotá, extremos inclusivos y sin fecha',()=>{
  const rows=[
    row('a',{fecha_aplicacion:'2026-12-13'}),
    row('b',{fecha_aplicacion:'2026-02-30'},{submittedAt:'2026-12-14T04:59:59Z'}),
    row('c',{},{submittedAt:'2026-12-14T05:00:00Z'}),
    row('d',{},{submittedAt:'1970-01-01T00:00:00Z'}),row('e',{},{submittedAt:'sin datos'}),
  ];
  const base=prepareSurvey(paving,rows,[]);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.equal(surveyDay(rows[0],false),'2026-12-06');
  assert.equal(m.undated,2);
  assert.deepEqual(m.timeline,[{date:'2026-12-13',count:2,cumulative:2},{date:'2026-12-14',count:1,cumulative:3}]);
  assert.equal(analyzeSurvey(base,{...ALL_SEGMENTS,from:'2026-12-13',to:'2026-12-13'}).count,2);
});

test('cada escala y cada indicador descarta sus propios vacíos, notas imposibles y opciones desconocidas',()=>{
  const rows=[0,6,3.5,'4.0',null,['5'],'',4,'1'].map((v,i)=>row(String(i),{q08_general:v}));
  Object.assign(rows[0].answers,{q01_calidad:5,q09_impacto:'Sí, un poco',q14_continuidad:'no'});
  rows[1].answers.q09_impacto='sin_cambio';
  rows[2].answers.q09_impacto='texto sin opción';
  const base=prepareSurvey(paving,rows,[]);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.deepEqual([m.overall.answered,m.overall.average,positive(m.overall)],[2,2.5,1]);
  assert.equal(m.ratings[0].answered,1);
  assert.deepEqual(m.indicators.map(i=>[i.count,i.choice.answered]),[[1,2],[0,1]]);
  assert.equal(compareGroups(m,undefined,m.overall)[0].answered,2);
  assert.deepEqual(base.dimensions.find(d=>d.q.name==='q08_general')?.options.map(o=>o.value),['1','4']);
  assert.equal(analyzeSurvey(base,{...ALL_SEGMENTS,answers:{q09_impacto:['si_poco']}}).count,1);
});

test('selección múltiple con solapamiento y cruces por etiqueta sin duplicar la misma opción',()=>{
  const base=prepareSurvey(paving,sample,['test']);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  const profile=base.dimensions.find(d=>d.q.name==='perfil_encuestado')!;
  const freq=m.choices.find(c=>c.name===profile.q.name)!;
  assert.equal(freq.answered,2);
  assert.deepEqual(freq.counts.map(c=>c.count),[1,2,0]);
  assert.deepEqual(compareGroups(m,profile.q,m.overall),[
    {label:'Comerciante',count:2,answered:2,sum:8,positive:1},
    {label:'Residente',count:1,answered:1,sum:5,positive:1},
  ]);
});

test('demografía diferencia cero de ausencia, ignora subtotales y detecta diferencias por hogar aunque se compensen',()=>{
  const {survey}=koboContentToSurvey(KOBO_PAVING_CONTENT);
  const base=prepareSurvey(survey,[
    row('a',{total_hogar_declarado:2,cantidad_m_1:0,cantidad_f_1:1,total_poblacion:2}),
    row('b',{total_hogar_declarado:2,cantidad_f_6:3,total_poblacion:4}),
    row('c',{total_hogar_declarado:'2',cantidad_m_1:NaN}),row('d',{total_hogar_declarado:1.5}),
  ],[]);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.deepEqual([m.count,m.inconsistent,m.population.households,m.population.declared,m.population.breakdown],[4,2,2,4,4]);
  assert.deepEqual(m.population.rows.map(r=>[r.men,r.women]),[[0,1],[null,3]]);
  assert.ok(!m.numbers.some(q=>q.name==='total_poblacion'));
});

test('sin base se mantienen todos los registros para poder rehabilitar pruebas',()=>{
  const base=prepareSurvey(paving,sample,sample.map(r=>r.id));
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.equal(base.records.length,4);
  assert.ok(base.records.every(base.isTest));
  assert.deepEqual([m.count,m.population.declared,m.population.breakdown],[0,null,null]);
  assert.equal(percent(ratio(0,0)),'Sin base');
  assert.equal(formatNumber(null),'Sin base');
  assert.equal(formatNumber(0),'0');
  assert.doesNotMatch(JSON.stringify(calculations(base,m)),/NaN|Infinity|÷ 0/);
});

test('los filtros y resúmenes no publican texto libre, datos personales, coordenadas ni valores técnicos',()=>{
  const survey:SurveyDefinition={...paving,questions:[...paving.questions,
    {type:'text',name:'comentario_sector',label:'Opinión del sector',required:false},
    {type:'integer',name:'cedula',label:'Documento',required:false},
    {type:'single',name:'area',label:'Zona',required:false,personal:true},
  ]};
  const base=prepareSurvey(survey,[row('a',{comentario_sector:'privado',area:'privado',q14_motivo:'privado',
    q14_continuidad:'privado',numero_hogar_vivienda:12345,cedula:12345,direccion:'privado',
    localidad:'10.12345 -73.98765',ubicacion_gps:'privado',tramo_vial:'privado@example.invalid'})],[]);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.doesNotMatch(JSON.stringify([base.dimensions,m.stats,calculations(base,m)]),/privado|12345|cedula|numero_hogar|ubicacion_gps/);
});

test('Google Forms sin escala conserva etiquetas de varias palabras y omite opciones de texto libre',()=>{
  const {survey}=googleFormToSurvey({items:[{title:'Prioridades',questionItem:{question:{questionId:'test',
    choiceQuestion:{type:'CHECKBOX',options:[{value:'Agua potable'},{value:'Transporte'},{isOther:true}]}}}}]});
  const base=prepareSurvey(survey,[row('g',{g_test:['Agua potable','Agua potable','Otro escrito']},{source:'google-forms'})],[]);
  const m=analyzeSurvey(base,{...ALL_SEGMENTS,answers:{g_test:['Agua potable']}});
  assert.equal(m.overall,undefined);
  assert.equal(m.indicators.length,0);
  assert.deepEqual(m.choices[0].counts.map(c=>c.count),[1,0]);
  assert.equal(compareGroups(m)[0].label,'Google Forms');
  assert.equal(m.population.available,false);
});

test('la alternativa a la escala general se identifica y calcula con su propio nombre',()=>{
  const survey={...paving,questions:paving.questions.filter(q=>q.name==='q01_calidad')};
  const base=prepareSurvey(survey,sample,['test']);
  const m=analyzeSurvey(base,ALL_SEGMENTS);
  assert.ok(calculations(base,m).some(l=>l.title==='Promedio · Calidad de la calle'));
  assert.equal(m.overall.average,3.5);
});

test('Excel usa el segmento activo y excluye identificadores, texto libre y filtros territoriales',()=>{
  const base=prepareSurvey(paving,[...sample,row('identificador-privado',{q14_motivo:'texto-privado',localidad:'Localidad reservada',q08_general:2})],['test']);
  const m=analyzeSurvey(base,{...ALL_SEGMENTS,answers:{localidad:['Localidad reservada']}});
  const sheets=surveySheets(base,m);
  assert.doesNotMatch(JSON.stringify(sheets),/privado|Localidad reservada|q08_general|householdKey/);
  assert.deepEqual(sheets.find(s=>s.name==='Calificaciones')?.rows.at(-1),['Satisfacción general',1,2,2,0,0]);
});

test('la base Excel coincide con las filas del segmento, conserva ceros y distingue grupos de edad',()=>{
  const base=prepareSurvey(paving,sample,['external']);
  const result=analyzeSurvey(base,{...ALL_SEGMENTS,answers:{q08_general:['4','5']}});
  const [data,scope,fields]=databaseSheets(base,result,'Organización A');
  assert.deepEqual([data.name,scope.name,fields.name],['Respuestas','Corte','Diccionario']);
  assert.equal(data.rows.length,2);
  assert.equal(fields.rows.length,data.rows[0].length+1);
  assert.equal(new Set(data.rows[0]).size,data.rows[0].length);
  const answer=(key:string)=>data.rows[1][fields.rows.findIndex(r=>r[2]===key)-1];
  assert.deepEqual(data.rows[1].slice(0,4),[1,'2026-12-06','KoboToolbox','No']);
  assert.equal(answer('q08_general'),5);
  assert.equal(answer('cantidad_m_1'),0);
  assert.equal(answer('cantidad_m_2'),null);
  assert.equal(answer('localidad'),'Norte');
  assert.equal(answer('perfil_encuestado'),'Residente | Comerciante');
  assert.deepEqual(scope.rows.slice(2,9).map(r=>r[1]),['Organización A',4,1,1,2,1,1]);
  assert.equal(databaseSheets(base,analyzeSurvey(base,ALL_SEGMENTS),'Organización A')[0].rows.length,3);
});

test('la base de respuestas no copia identificadores, GPS, texto libre ni opciones y números inválidos',()=>{
  const def:SurveyDefinition={...paving,questions:[...paving.questions,
    {type:'integer',name:'secreto',personal:true,label:'Interno',required:false},
    {type:'integer',name:'documento',label:'Identidad',required:false},
    {type:'text',name:'nota',label:'Texto corto',required:false},
  ]};
  const base=prepareSurvey(def,[row('id-privado',{secreto:12345678,documento:12345678,direccion:'privada',
    ubicacion_gps:'10.12345 -73.90000',localidad:'10.12345 -73.90000',nota:'privado',q14_motivo:'privado',
    q14_continuidad:'privado',q08_general:9,cantidad_m_1:-5,total_hogar_declarado:2.5,
    fecha_aplicacion:'2026-02-30',numero_hogar_vivienda:12345678,otro:'privado'},
    {externalId:'externo-privado',householdKey:'hogar-privado'})],[]);
  const sheets=databaseSheets(base,analyzeSurvey(base,ALL_SEGMENTS),'Organización A');
  assert.doesNotMatch(JSON.stringify(sheets),/privad|12345678|10\.12345|2026-02-30|secreto|numero_hogar_vivienda/);
  assert.ok(sheets[0].rows[1].slice(4).every(v=>v===null));
});
