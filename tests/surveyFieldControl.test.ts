// Control de campo de las encuestas. Solo datos ficticios.
import test from 'node:test';
import assert from 'node:assert/strict';
import {koboContentToSurvey,surveyToKoboContent,toSurveyResponse,sha256Hex,type SurveyDefinition} from '../src/lib/surveys';
import {
  DEFAULT_FIELD_CONTROL,auditFieldWork,captureFromRecord,cleanCapture,distanceMeters,fieldControlOf,parseGeopoint,
  validateFieldControl,zoneOutline,type FieldControl,type FieldRow,
} from '../src/lib/surveyFieldControl';
import {KOBO_PAVING_CONTENT,koboSubmission} from './fixtures/koboPavingForm';

const hash=(text:string)=>sha256Hex(`prueba:${text}`);
const withMeta=()=>({...KOBO_PAVING_CONTENT,survey:[
  {type:'start-geopoint',name:'gps_inicio'},{type:'deviceid',name:'dispositivo'},...KOBO_PAVING_CONTENT.survey]});

test('geopoints from Kobo are read to about 11 m and invalid ones are ignored',()=>{
  assert.deepEqual(parseGeopoint('10.0201234 -73.9876543 20 5'),{latitude:10.0201,longitude:-73.9877,accuracy:5});
  assert.deepEqual(parseGeopoint([10.5,-73.25]),{latitude:10.5,longitude:-73.25});
  for(const bad of ['', '0 0', '95 10', 'texto', null, undefined])assert.equal(parseGeopoint(bad),undefined,String(bad));
});

test('a Kobo submission yields its capture point, times, collector and a hashed device, and nothing personal',async()=>{
  const {survey}=koboContentToSurvey(withMeta());
  assert.deepEqual(survey.captureFields,{start:'inicio',end:'fin',startPoint:'gps_inicio',device:'dispositivo'});
  assert.equal(survey.questions.some(q=>['inicio','fin','gps_inicio','dispositivo'].includes(q.name)),false);
  const raw=koboSubmission(7,{inicio:'2026-12-01T09:00:00.000-05:00',fin:'2026-12-01T09:12:00.000-05:00',
    gps_inicio:'10.0200 -73.9870 0 8',dispositivo:'collect:FICTICIO123',_submitted_by:'encuestador_1'});
  const capture=(await captureFromRecord(raw,survey,hash))!;
  assert.equal(capture.latitude,10.0201);assert.equal(capture.longitude,-73.9877);assert.equal(capture.accuracy,5);
  assert.equal(capture.startLatitude,10.02);assert.equal(capture.startAccuracy,8);
  assert.equal(capture.startedAt,'2026-12-01T14:00:00.000Z');assert.equal(capture.endedAt,'2026-12-01T14:12:00.000Z');
  assert.equal(capture.collector,'encuestador_1');
  assert.match(capture.device!,/^[a-f0-9]{32}$/);
  assert.equal(JSON.stringify(capture).includes('FICTICIO123'),false);
  const response=(await toSurveyResponse(raw,survey,{source:'kobo',hash}))!;
  assert.deepEqual(response.capture,capture);
  assert.equal(response.answers.ubicacion_gps,'10.020 -73.988','the answer keeps the coarse point');
  assert.equal((await captureFromRecord(koboSubmission(8,{_submitted_by:'<script>'}),survey,hash))?.collector,undefined);
});

test('cleanCapture keeps only known, valid fields',()=>{
  const dirty={latitude:10.123456,longitude:-73.5,accuracy:4.44,collector:'ana.perez',device:'zz',startedAt:'no es fecha',extra:'x'} as never;
  assert.deepEqual(cleanCapture(dirty),{latitude:10.1235,longitude:-73.5,accuracy:4.4,collector:'ana.perez'});
  assert.equal(cleanCapture({latitude:200,longitude:5}),undefined);
});

test('forms deployed to Kobo with field control ask for a required, accurate GPS and the start point',()=>{
  const base:SurveyDefinition={title:'Prueba',sections:[],questions:[
    {name:'inicio',label:'Nombre que choca',type:'text'},{name:'ubicacion',label:'Ubicación',type:'geopoint'}]} as unknown as SurveyDefinition;
  const plain=surveyToKoboContent(base).survey;
  assert.deepEqual(plain.filter(r=>['start','end'].includes(String(r.type))).map(r=>r.name),['inicio_2','fin']);
  assert.equal(plain.some(r=>r.type==='start-geopoint'),false);
  const controlled=surveyToKoboContent({...base,fieldControl:{...DEFAULT_FIELD_CONTROL,maxAccuracyMeters:30}}).survey;
  const gps=controlled.find(r=>r.name==='ubicacion')!;
  assert.equal(gps.required,true);assert.equal(gps.parameters,'capture-accuracy=20 warning-accuracy=30');
  assert.equal(gps.constraint,'number(selected-at(., 3)) > 0');assert.ok(String(gps.constraint_message).includes('a mano'));
  assert.equal(plain.find(r=>r.name==='ubicacion')!.constraint,undefined);
  assert.ok(controlled.some(r=>r.type==='start-geopoint'&&r.name==='gps_inicio'));
  assert.ok(controlled.some(r=>r.type==='deviceid'&&r.name==='dispositivo'));
});

test('field control settings are validated',()=>{
  const survey={title:'P',sections:[],questions:[{name:'barrio',label:'Barrio',type:'text'}]} as unknown as SurveyDefinition;
  assert.equal(fieldControlOf({}),null);
  assert.equal(fieldControlOf({fieldControl:{...DEFAULT_FIELD_CONTROL,enabled:false}}),null);
  assert.deepEqual(validateFieldControl({...DEFAULT_FIELD_CONTROL,zoneQuestion:'barrio',zones:[{name:'Centro',latitude:10,longitude:-73,radiusMeters:500}]},survey),[]);
  const errors=validateFieldControl({...DEFAULT_FIELD_CONTROL,maxAccuracyMeters:1,zoneQuestion:'otra',zones:[{name:'',latitude:NaN,longitude:0,radiusMeters:5}]},survey);
  assert.equal(errors.length,5);
});

const ZONE={name:'Barrio Ficticio',latitude:10,longitude:-74,radiusMeters:500};
const control:FieldControl={...DEFAULT_FIELD_CONTROL,zones:[ZONE,{name:'Otro barrio',latitude:10.1,longitude:-74,radiusMeters:500}],zoneQuestion:'localidad'};
const survey={title:'P',sections:[],questions:[{name:'localidad',label:'Localidad',type:'text'}]} as unknown as SurveyDefinition;
const at=(minute:number)=>new Date(Date.UTC(2026,11,1,14,minute)).toISOString();
const row=(id:string,lat:number,lon:number,start:number,end:number,extra:Partial<FieldRow['capture']>={},localidad='Barrio Ficticio'):FieldRow=>({
  id,submittedAt:at(end),answers:{localidad},capture:{latitude:lat,longitude:lon,accuracy:5,startedAt:at(start),endedAt:at(end),collector:'encuestador_1',...extra}});

test('honest field work raises no alerts',()=>{
  const audit=auditFieldWork([row('a',10,-74,0,10),row('b',10.001,-74.001,15,25),row('c',10.002,-74,30,42)],control,survey,()=>'kobo');
  assert.equal(audit.flagged,0);assert.equal(audit.withGps,3);assert.equal(audit.anonymous,0);
  assert.deepEqual(audit.collectors.map(c=>[c.label,c.total,c.flagged]),[['encuestador_1',3,0]]);
});

test('surveys filled from one spot far from the study area, too fast and back to back are flagged',()=>{
  const home={lat:10.05,lon:-74.05};
  const rows=[row('a',home.lat,home.lon,0,2),row('b',home.lat,home.lon+0.0001,2,4),row('c',home.lat,home.lon,4,6),
    row('d',10,-74,6,20,{accuracy:300}),row('e',NaN,NaN,40,50,{latitude:undefined,longitude:undefined})];
  const audit=auditFieldWork(rows,control,survey,()=>'kobo');
  const by=Object.fromEntries(audit.rows.map(r=>[r.id,r]));
  for(const id of ['a','b','c']){
    assert.ok(by[id].flags.includes('fuera_de_zona'),id);
    assert.ok(by[id].flags.includes('mismo_punto'),id);
    assert.ok(by[id].flags.includes('muy_rapida'),id);
    assert.ok(by[id].flags.includes('seguidas'),id);
  }
  assert.equal(by.a.zone,'Barrio Ficticio');assert.ok(by.a.zoneDistance!>6000);
  assert.ok(by.d.flags.includes('baja_precision'));
  assert.ok(by.d.flags.includes('traslado_imposible'),'7 km in 0 minutes');
  assert.deepEqual(by.e.flags,['sin_gps']);
  assert.equal(audit.collectors[0].flagged,5);
});

test('the zone is chosen by the answered locality, so a survey in the wrong neighbourhood is flagged',()=>{
  const audit=auditFieldWork([row('a',10,-74,0,10,{}, 'Otro barrio')],control,survey,()=>'kobo');
  assert.deepEqual(audit.rows[0].flags,['fuera_de_zona']);assert.equal(audit.rows[0].zone,'Otro barrio');
});

test('without a collector, rows are counted as anonymous and grouped by device when there is one',()=>{
  const rows=[row('a',10,-74,0,10,{collector:undefined}),row('b',10,-74,20,30,{collector:undefined,device:'ab'.repeat(16)})];
  const audit=auditFieldWork(rows,control,survey,()=>'app');
  assert.equal(audit.anonymous,1);assert.equal(audit.collectors[0].label,'Equipo ···'+'ab'.repeat(3));
});

test('zone outlines stay on the circle',()=>{
  const outline=zoneOutline(ZONE,12);
  assert.equal(outline.length,13);
  for(const point of outline)assert.ok(Math.abs(distanceMeters(point,ZONE)-500)<2);
});

test('a point marked by hand (Kobo accuracy 0, no submitter) is flagged even inside the zone',()=>{
  const point=parseGeopoint('10.0001 -74.0001 0 0');
  assert.equal(point?.accuracy,undefined);
  const audit=auditFieldWork([row('m',10.0001,-74.0001,0,10,{accuracy:undefined,collector:undefined}),row('g',10,-74,20,30)],control,survey,()=>'kobo');
  const by=Object.fromEntries(audit.rows.map(r=>[r.id,r]));
  assert.deepEqual(by.m.flags,['punto_manual']);
  assert.deepEqual(by.g.flags,[]);
  assert.equal(audit.anonymous,1);
});
