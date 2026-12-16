import test from 'node:test';
import assert from 'node:assert/strict';
import {PAVING_SATISFACTION_TEMPLATE as def} from '../src/lib/surveyTemplates';
import {applyCorrections, correctedFields, editableQuestions, keepCorrections, relocationEdits, CORRECTIONS_FIELD} from '../src/lib/surveyCorrections';

// Datos ficticios.
const answers={localidad:'Norte',ubicacion_gps:'9.498 -73.979',q08_general:5};

test('corrige ubicación y respuestas con la misma normalización del formulario',()=>{
  const result=applyCorrections(def,answers,{ubicacion_gps:'9.51234 -73.98765',q08_general:'2'});
  assert.equal(result.answers.ubicacion_gps,'9.512 -73.988');
  assert.equal(result.answers.q08_general,2);
  assert.deepEqual(result.changed.sort(),['q08_general','ubicacion_gps']);
  assert.deepEqual(correctedFields(result.answers),['q08_general','ubicacion_gps']);
  assert.equal(answers.q08_general,5,'no modifica el envío original');
});

test('sin cambios no marca correcciones; valores inválidos y datos personales se rechazan',()=>{
  assert.deepEqual(applyCorrections(def,answers,{localidad:'Norte'}).changed,[]);
  assert.throws(()=>applyCorrections(def,answers,{ubicacion_gps:'sin gps'}),/Revise el valor/);
  const personal=def.questions.find(q=>q.personal);
  if(personal)assert.throws(()=>applyCorrections(def,answers,{[personal.name]:'Ana'}),/no se puede corregir/);
  assert.ok(editableQuestions(def).every(q=>!q.personal&&q.type!=='note'));
});

test('una nueva sincronización conserva lo corregido a mano y actualiza lo demás',()=>{
  const corrected=applyCorrections(def,answers,{ubicacion_gps:'9.6 -73.9'}).answers;
  const incoming={localidad:'Sur',ubicacion_gps:'9.498 -73.979',q08_general:4};
  const merged=keepCorrections(corrected,incoming);
  assert.equal(merged.ubicacion_gps,'9.600 -73.900');
  assert.equal(merged.localidad,'Sur');
  assert.equal(merged.q08_general,4);
  assert.deepEqual(merged[CORRECTIONS_FIELD],['ubicacion_gps']);
  assert.equal(keepCorrections(undefined,incoming),incoming);
  // Borrar una respuesta a mano también se conserva.
  const cleared=applyCorrections(def,answers,{localidad:''}).answers;
  assert.equal('localidad' in keepCorrections(cleared,incoming),false);
});

test('mover un envío corrige todas sus preguntas de ubicación que marcaban el mismo lugar',()=>{
  const twoPoints={...def,questions:[...def.questions,{name:'inicio_gps',label:'Ubicación al iniciar',type:'geopoint' as const,required:false},{name:'otro_sitio',label:'Otro sitio',type:'geopoint' as const,required:false}]};
  const row={...answers,inicio_gps:'9.4982 -73.9791 12 5',otro_sitio:'9.7 -73.5'};
  const edits=relocationEdits(twoPoints,row,'ubicacion_gps',9.6,-73.9);
  assert.deepEqual(Object.keys(edits).sort(),['inicio_gps','ubicacion_gps']);
  const moved=applyCorrections(twoPoints,row,edits).answers;
  assert.equal(moved.ubicacion_gps,'9.600 -73.900');
  assert.equal(moved.inicio_gps,'9.600 -73.900');
  assert.equal(moved.otro_sitio,row.otro_sitio,'una ubicación distinta no se toca');
});
