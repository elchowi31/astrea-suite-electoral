import assert from 'node:assert/strict';
import test from 'node:test';
import {PAVING_SATISFACTION_TEMPLATE as form} from '../src/lib/surveyTemplates.js';
import {analyzeSurvey, ALL_SEGMENTS, calculations, prepareSurvey} from '../src/lib/surveyAnalytics.js';
import type {SurveyAnswer,SurveyResponse} from '../src/lib/surveys.js';

const records=(...texts:SurveyAnswer[]):SurveyResponse[]=>texts.map((text,i)=>({
  id:'id-'+i,submittedAt:new Date(Date.UTC(2026,9,1+i)).toISOString(),source:'kobo',
  answers:{observaciones_generales:text,q14_continuidad:'si',q08_general:'5'},
}));
const totals=(...texts:SurveyAnswer[])=>prepareSurvey(form,records(...texts),[]).vote!.rows.map(r=>r.count);

test('Las menciones son excluyentes y no se infieren de una buena calificación o del apoyo a la obra',()=>{
  assert.deepEqual(totals('SÍ, VOTARÍA.', 'Yo sí votaría', 'Votaría', 'Sí volvería a votar',
    'NO VOTARIA', 'No volvería a votar', 'Nunca votaría', 'No voy a votar',
    'Me encanta este proyecto', 'Que continúen', 'Sí','No','',null,'   '),[4,4,4,3]);
  assert.deepEqual(totals('No sabe si votaría', 'No sé si votaría', 'No ha decidido si votaría',
    'No votaría o sí votaría','Sí votaría, pero luego dice que no', 'Votaría si cumple', '¿Votaría?',
    'Tal vez sí votaría','Depende', 'No dijo que no votaría'),[0,0,10,0]);
});

test('La base global conserva el último envío por hogar y excluye pruebas antes del conteo',()=>{
  const rows=records('Sí votaría','No votaría','No votaría','Sí votaría','Texto reservado',null);
  rows[0].householdKey=rows[1].householdKey='hogar';
  rows[3].answers.q14_continuidad='no';
  const base=prepareSurvey(form,rows,[rows[2].id]);
  const selected=analyzeSurvey(base,{...ALL_SEGMENTS,answers:{q14_continuidad:['no']}});
  assert.equal(base.duplicates,1);
  assert.equal(base.excluded,1);
  assert.equal(selected.count,1);
  const math=calculations(base,selected).filter(x=>x.title.startsWith('Observaciones · '));
  assert.equal(math.length,4);
  assert(math.every(item=>item.math.startsWith('1 ÷ 4 × 100 = 25')));
  assert.equal(selected.vote!.total,4);
  assert.equal(selected.vote!.explicit,2);
  assert.deepEqual(selected.vote!.rows.map(r=>r.count),[1,1,1,1]);
  assert.deepEqual(selected.vote,analyzeSurvey(base,ALL_SEGMENTS).vote);
  assert.doesNotMatch(JSON.stringify(selected.vote),/id-|reservado|hogar/i);
  assert(!rows.some(r=>'vote' in r||'vote' in r.answers));
});

test('Cobertura de todos los campos y textos del primer formulario sin valores individuales',()=>{
  const rows=records('Dato privado',' ');
  rows[0].answers.ubicacion_gps='0.123456 0.234567';
  const {coverage}=analyzeSurvey(prepareSurvey(form,rows,[]),ALL_SEGMENTS);
  assert.deepEqual(coverage.map(c=>c.name),form.questions.filter(q=>q.type!=='note').map(q=>q.name));
  assert.equal(coverage.find(c=>c.name==='observaciones_generales')!.answered,1);
  assert.equal(coverage.find(c=>c.name==='direccion')!.answered,null);
  assert.equal(coverage.find(c=>c.name==='ubicacion_gps')!.answered,1);
  assert.equal(coverage.find(c=>c.name==='q11_gusta')!.answered,0);
  assert.doesNotMatch(JSON.stringify(coverage),/Dato privado|0\.123456/);
});

test('Sin registros no se inventan porcentajes y otras encuestas no reciben este indicador',()=>{
  assert.equal(prepareSurvey(form,[],[]).vote!.total,0);
  const other={...form,questions:form.questions.filter(q=>q.name!=='q08_general')};
  const masked={...form,questions:form.questions.map(q=>q.name==='observaciones_generales'?{...q,personal:true}:q)};
  for(const def of [other,masked]){
    const result=analyzeSurvey(prepareSurvey(def,records('Sí votaría'),[]),ALL_SEGMENTS);
    assert.equal(result.vote,null);
    assert.deepEqual(result.coverage,[]);
  }
});
