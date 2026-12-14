import test from 'node:test';
import assert from 'node:assert/strict';
import type {SurveyResponse} from '../src/lib/surveys';
import {PAVING_SATISFACTION_TEMPLATE as paving} from '../src/lib/surveyTemplates';
import {ALL_SEGMENTS, analyzeSurvey, prepareSurvey} from '../src/lib/surveyAnalytics';
import {
  SURVEY_POINT_COLOR, locationQuestions, parseSurveyLocation, pointsAtSameLocation, submissionFields, surveyMapPoints,
} from '../src/lib/surveyMap';

// Datos ficticios.
const row=(id:string,answers:SurveyResponse['answers'],extra:Partial<SurveyResponse>={}):SurveyResponse=>({
  id,answers,source:'kobo',submittedAt:'2026-12-06T18:00:00Z',...extra,
});
const survey={id:'t1--enc-demo',title:'Satisfacción pavimentación',definition:paving};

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
