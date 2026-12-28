import test from 'node:test';
import assert from 'node:assert/strict';
import type {SurveyResponse} from '../src/lib/surveys';
import {PAVING_SATISFACTION_TEMPLATE as paving} from '../src/lib/surveyTemplates';
import {ALL_SEGMENTS, analyzeSurvey, prepareSurvey} from '../src/lib/surveyAnalytics';
import {
  ALL_SURVEYS, PAVING_MAP_ID, PAVING_MAP_TITLE, pavingCoverage, SURVEY_POINT_COLOR, surveyMapScope, locationQuestions, matchesMapSurvey, parseSurveyLocation, pointsAtSameLocation, submissionFields, surveyMapPoints, surveyMarkers,
} from '../src/lib/surveyMap';

// Datos ficticios.
const row=(id:string,answers:SurveyResponse['answers'],extra:Partial<SurveyResponse>={}):SurveyResponse=>({
  id,answers,source:'kobo',submittedAt:'2026-12-06T18:00:00Z',...extra,
});
const survey={id:'t1--enc-demo',title:'Satisfacción pavimentación',definition:paving};

test('la encuesta previa se reconoce por título y su primera visita encuadra una zona completa',()=>{
  assert.notEqual(PAVING_MAP_ID,ALL_SURVEYS);
  assert.ok(matchesMapSurvey(PAVING_MAP_TITLE,'Astrea','pavimentacion previa'));
  assert.equal(matchesMapSurvey(PAVING_MAP_TITLE,'Astrea','satisfacción'),false);
  assert.deepEqual(pavingCoverage([]),{markers:[],labels:{},count:0,bounds:[],zones:0,unverified:0});
  const {markers,labels,bounds,count}=pavingCoverage([{latitude:9.50,longitude:-73.98,count:1}]);
  assert.equal(count,1);
  assert.equal(markers.length,1);
  assert.equal(labels[markers[0].id],'1');
  assert.equal(markers[0].recordId,'');
  assert.equal(bounds.length,2);
  assert.ok(Math.abs(bounds[1].latitude-bounds[0].latitude-0.01)<1e-6);
  assert.ok(Math.abs(bounds[1].longitude-bounds[0].longitude-0.01)<1e-6);
});

test('la cobertura descarta ubicaciones inválidas y representa conteos sin identificar envíos',()=>{
  const extra={latitude:9.49961,longitude:-73.97802,count:2,recordId:'secreto',name:'texto privado'};
  const result=pavingCoverage([extra,{latitude:9.5,longitude:-73.98,count:1},{latitude:9.51,longitude:-73.98,count:8},
    {latitude:0,longitude:0,count:1},{latitude:91,longitude:4,count:3},{latitude:9,longitude:-74,count:-10},
    {latitude:9,longitude:-74,count:1.3}]);
  assert.equal(result.count,11);
  assert.equal(result.zones,2);
  assert.equal(result.markers.length,11);
  assert.equal(result.unverified,10);
  assert(result.markers.every(p=>result.labels[p.id]==='1'));
  const split=pavingCoverage([{latitude:9.5,longitude:-73.98,count:4,pointCounts:[2,1,1]}]);
  assert.equal(split.zones,1);
  assert.equal(split.count,4);
  assert.deepEqual(split.markers.map(p=>split.labels[p.id]),['2','1','1']);
  assert.equal(split.unverified,0);
  assert.doesNotMatch(JSON.stringify(result),/secreto|texto privado|9\.49961|73\.97802/);
});

test('el mapa elige una organización con GPS para la cuenta global sin cambiar la del archivo',()=>{
  const home={tenantId:'archivo',definition:{...paving,questions:[]}};
  const remote={tenantId:'encuestas',definition:paving};
  const forms=[home,remote];
  assert.equal(surveyMapScope(forms,'archivo','',true),'encuestas');
  assert.equal(surveyMapScope(forms,'archivo','archivo',true),'archivo');
  assert.equal(surveyMapScope(forms,'archivo','encuestas',false),'archivo');
  assert.equal(surveyMapScope([remote,{...home,definition:paving}],'archivo','',true),'archivo');
  assert.equal(surveyMapScope([],'archivo','',true),'archivo');
});

test('búsqueda de encuesta por fragmentos del título y de la organización sin exigir tildes ni orden',()=>{
  const matches=(query:string)=>matchesMapSurvey(survey.title,'Organización de prueba',query);
  assert.ok(matches('   PAVIMENTACION  '));
  assert.ok(matches('organizacion satis'));
  assert.ok(matches(''));
  assert.equal(matches('pavimentación ajena'),false);
});

test('una ubicación compartida muestra su cantidad y conserva cada ficha al filtrar o recibir envíos',()=>{
  const a=row('1',{ubicacion_gps:'9.498 -73.979'});
  const b=row('2',{ubicacion_gps:'9.498 -73.979'});
  const c=row('3',{ubicacion_gps:'9.499 -73.979'});
  const {points}=surveyMapPoints(survey,[a,b,c]);
  const {markers,labels}=surveyMarkers(points,points[1].id);
  assert.equal(markers.length,2);
  assert.equal(markers[0].id,points[1].id);
  assert.equal(labels[markers[0].id],'2');
  assert.match(markers[0].name,/^2 envíos en este punto/);
  assert.deepEqual(pointsAtSameLocation(points,markers[0]).map(p=>p.recordId),['1','2']);
  assert.equal(markers[1].latitude,9.499);
  assert.deepEqual(surveyMarkers(points.slice(1)).labels,{[points[1].id]:'1',[points[2].id]:'1'});
  assert.deepEqual(surveyMarkers([]).markers,[]);
  assert.equal(points[1].name,survey.title);
});

test('lee la ubicación guardada y descarta valores inválidos',()=>{
  assert.deepEqual(parseSurveyLocation('9.498 -73.979'),{latitude:9.498,longitude:-73.979});
  assert.deepEqual(parseSurveyLocation('9.498,-73.979'),{latitude:9.498,longitude:-73.979});
  for(const value of [null,undefined,'',  'sin gps','0 0','95 10',12,['9','-73']])
    assert.equal(parseSurveyLocation(value as any),null);
  assert.deepEqual(locationQuestions(paving).map(q=>q.name),['ubicacion_gps']);
});

test('cada envío filtrado con ubicación es un punto; los demás se cuentan aparte',()=>{
  const rows=[
    row('a',{localidad:'Norte',ubicacion_gps:'9.498 -73.979',q08_general:5}),
    row('b',{localidad:'Sur',ubicacion_gps:'9.498 -73.979',q08_general:2},{source:'app'}),
    row('c',{localidad:'Sur',q08_general:4}),
    row('prueba',{localidad:'Sur',ubicacion_gps:'9.5 -73.9'}),
  ];
  const base=prepareSurvey(paving,rows,['prueba']);
  const all=surveyMapPoints(survey,analyzeSurvey(base,ALL_SEGMENTS).selected);
  assert.equal(all.points.length,2);
  assert.equal(all.missing,1);
  assert.equal(all.field,'ubicacion_gps');
  const first=all.points.find(p=>p.recordId==='a')!;
  assert.equal(first.type,'survey');
  assert.equal(first.color,SURVEY_POINT_COLOR);
  assert.equal(first.municipality,'Norte');
  assert.match(first.name,/Satisfacción pavimentación · Norte/);
  assert.match(first.subtitle,/^KoboToolbox · /);
  assert.equal(pointsAtSameLocation(all.points,first).length,2);

  const sur=surveyMapPoints(survey,analyzeSurvey(base,{...ALL_SEGMENTS,answers:{localidad:['Sur']}}).selected);
  assert.deepEqual(sur.points.map(p=>p.recordId),['b']);
  const app=surveyMapPoints(survey,analyzeSurvey(base,{...ALL_SEGMENTS,source:'app'}).selected);
  assert.deepEqual(app.points.map(p=>p.recordId),['b']);
});

test('la ficha muestra etiquetas legibles y nunca datos personales ni coordenadas',()=>{
  const response=row('a',{localidad:'Norte',direccion:'Calle ficticia 1',ubicacion_gps:'9.498 -73.979',
    perfil_encuestado:['residente','comerciante'],q08_general:5,total_hogar_declarado:4,encuestador:'Persona'});
  const fields=submissionFields(paving,response);
  const byName=Object.fromEntries(fields.map(f=>[f.name,f.value]));
  assert.equal(byName.localidad,'Norte');
  assert.equal(byName.perfil_encuestado,'Residente, Comerciante');
  assert.equal(byName.q08_general,'5 — Muy satisfecho');
  assert.equal(byName.total_hogar_declarado,'4');
  for(const hidden of ['direccion','ubicacion_gps','encuestador'])assert.equal(byName[hidden],undefined);
  assert.ok(fields.every(f=>typeof f.section==='string'));
});

test('la ubicación de Kobo llega al mapa aunque su etiqueta diga «dirección» o sea automática',async()=>{
  const {koboContentToSurvey,toSurveyResponse}=await import('../src/lib/surveys');
  const {survey:def}=koboContentToSurvey({survey:[
    {type:'start-geopoint',name:'inicio_gps',label:['Ubicación automática']},
    {type:'begin_group',name:'hogar',label:['Hogar']},
    {type:'geopoint',name:'punto',label:['Ubicación de la dirección']},
    {type:'text',name:'direccion',label:['Dirección']},
    {type:'end_group'},
  ]} as any,'Demo');
  assert.deepEqual(locationQuestions(def).map(q=>q.name),['inicio_gps','punto']);
  assert.equal(def.questions.find(q=>q.name==='direccion')?.personal,true);
  const response=(await toSurveyResponse({_id:7,inicio_gps:'9.4981 -73.9792 0 5','hogar/punto':'9.49812 -73.97923 100 4','hogar/direccion':'Calle 1'},def,{source:'kobo',hash:t=>t}))!;
  assert.equal(response.answers.punto,'9.498 -73.979');
  assert.equal(response.answers.direccion,undefined);
  const located=surveyMapPoints({id:'t1--enc-x',title:'Demo',definition:def},[response],'punto');
  assert.deepEqual(located.points.map(p=>[p.latitude,p.longitude]),[[9.498,-73.979]]);
});

test('una pregunta GPS marcada como dato personal no va al mapa y se informa',async()=>{
  const {hiddenLocationQuestions}=await import('../src/lib/surveyMap');
  const def={...paving,questions:paving.questions.map(q=>q.type==='geopoint'?{...q,personal:true}:q)};
  assert.deepEqual(locationQuestions(def),[]);
  assert.deepEqual(hiddenLocationQuestions(def).map(q=>q.name),['ubicacion_gps']);
  assert.deepEqual(hiddenLocationQuestions(paving),[]);
});

test('todas las encuestas a la vez: un color por encuesta y la ficha encuentra su envío',async()=>{
  const {combineSurveyPoints,SURVEY_PALETTE}=await import('../src/lib/surveyMap');
  const a=[row('1',{localidad:'Norte',ubicacion_gps:'9.498 -73.979'})],b=[row('1',{localidad:'Sur',ubicacion_gps:'9.5 -73.9'}),row('2',{localidad:'Sur'})];
  const sources=[{...survey,responses:a},{...survey,id:'t1--enc-otra',title:'Otra',responses:b}].map(item=>({...item,points:surveyMapPoints(item,item.responses).points}));
  const combined=combineSurveyPoints(sources);
  assert.equal(combined.points.length,2);
  assert.deepEqual(combined.points.map(p=>p.color),[SURVEY_PALETTE[0],SURVEY_PALETTE[1]]);
  assert.deepEqual(combined.legend.map(item=>[item.title,item.count]),[['Satisfacción pavimentación',1],['Otra',1]]);
  // El mismo identificador de envío en dos encuestas no se confunde.
  const second=combined.points[1];
  assert.equal(combined.entries.get(second.id)?.surveyId,'t1--enc-otra');
  assert.equal(combined.entries.get(combined.points[0].id)?.response.answers.localidad,'Norte');
});

test('la igualdad del GPS se evalúa antes de reducir la precisión para mostrarlo',()=>{
  const sample=['a','b','c','d','e'].map(id=>row(id,{ubicacion_gps:'9.498 -73.979'}));
  const {points}=surveyMapPoints(survey,sample);
  const mapped=points.map((p,i)=>({...p,gpsKey:['A','A','B','individual:d','individual:e'][i]}));
  const {markers,labels}=surveyMarkers(mapped,mapped[1].id);
  assert.deepEqual(markers.map(m=>labels[m.id]),['2','1','1','1']);
  assert.equal(markers[0].recordId,'b');
  assert.deepEqual(pointsAtSameLocation(mapped,markers[0]).map(p=>p.recordId),['a','b']);
  assert.deepEqual(pointsAtSameLocation(mapped,markers[3]).map(p=>p.recordId),['e']);
  assert.equal(surveyMarkers(mapped.slice(1)).markers.length,4);
});

test('la app y las correcciones conservan la igualdad original sin almacenar la posición fina',async()=>{
  const {toSurveyResponse,gpsMeta,applySavedPrivacy}=await import('../src/lib/surveys');
  const {correctMappedAnswers,keepCorrections}=await import('../src/lib/surveyCorrections');
  const prepare=async (raw:string,scope='A')=>(await toSurveyResponse({_id:2,ubicacion_gps:raw},paving,
    {source:'app',hash:async()=>'',gpsScope:scope}))!.answers;
  const a=await prepare('9.498111 -73.979123 0 12');
  const b=await prepare('9.4981110 -73.9791230 100 9');
  const c=await prepare('9.498112 -73.979123');
  const meta=gpsMeta('ubicacion_gps');
  assert.equal(a.ubicacion_gps,c.ubicacion_gps);
  assert.equal(a[meta],b[meta]);
  assert.notEqual(a[meta],c[meta]);
  assert.notEqual(a[meta],(await prepare('9.498111 -73.979123','B'))[meta]);
  assert.doesNotMatch(JSON.stringify(a),/9\.498111|73\.979123/);
  const corrected=await correctMappedAnswers(paving,a,{ubicacion_gps:'9.498112 -73.979123'},'A');
  assert.deepEqual(corrected.changed,['ubicacion_gps']);
  assert.equal(keepCorrections(corrected.answers,b)[meta],c[meta]);
  const hidden={...paving,questions:paving.questions.map(q=>q.type==='geopoint'?{...q,personal:true}:q)};
  assert.equal(applySavedPrivacy(hidden,row('3',a)).answers[meta],undefined);
});
