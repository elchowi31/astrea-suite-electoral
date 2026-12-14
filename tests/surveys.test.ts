import test from 'node:test';
import assert from 'node:assert/strict';
import {applySavedPrivacy,optionsFromLabels,koboContentToSurvey,surveyToKoboContent,toSurveyResponse,summarizeSurvey,dedupeResponses,failedChecks,validateSurveyDefinition,validateAnswers,isQuestionVisible,googleFormToSurvey,googleResponseRecord,recordFromExportRow,sha256Hex,type SurveyResponse} from '../src/lib/surveys';
import {PAVING_SATISFACTION_TEMPLATE,SURVEY_TEMPLATES} from '../src/lib/surveyTemplates';
import {KOBO_PAVING_CONTENT,koboSubmission} from './fixtures/koboPavingForm';

const hash=(text:string)=>sha256Hex(`prueba:${text}`);

test('a Kobo form with nested groups becomes an in-app survey without personal or technical fields',()=>{
  const {survey,warnings}=koboContentToSurvey(KOBO_PAVING_CONTENT);
  assert.equal(survey.title,'Encuesta de satisfacción — Obra vial de prueba');
  assert.deepEqual(survey.sections.map(s=>s.id),['seccion_identificacion','seccion_satisfaccion','seccion_poblacion','seccion_cierre']);
  const byName=Object.fromEntries(survey.questions.map(q=>[q.name,q]));
  assert.equal(byName.q01_calidad.type,'rating');
  assert.equal(byName.perfil_encuestado.type,'multiple');
  assert.equal(byName.grupos_edad_presentes.type,'multiple');
  assert.equal(byName.localidad.path,'seccion_identificacion/tramo_sector/localidad');
  assert.equal(byName.cantidad_m_1.group,'0 a 5 años');
  assert.deepEqual(byName.cantidad_m_1.showIf,{question:'grupos_edad_presentes',equals:'edad_1'});
  assert.equal(byName.numero_hogar_vivienda.min,1);
  for(const name of ['direccion','nombre_encuestado','telefono_encuestado'])assert.equal(byName[name].personal,true,name);
  assert.equal(byName.firma_encuestado,undefined);assert.equal(byName.inicio,undefined);
  assert.deepEqual(survey.dedupeKeys,['localidad','direccion','numero_hogar_vivienda']);
  assert.equal(survey.checks?.[0].total,'total_poblacion');
  assert.ok(warnings.some(w=>w.includes('no se copian')));
  assert.deepEqual(validateSurveyDefinition(survey),[]);
});

test('Kobo submissions keep answers, drop personal data and round GPS to about 100 m',async()=>{
  const {survey}=koboContentToSurvey(KOBO_PAVING_CONTENT);
  const response=(await toSurveyResponse(koboSubmission(41),survey,{source:'kobo',hash}))!;
  assert.equal(response.id,'41');
  assert.equal(response.submittedAt,'2026-12-01T15:00:00.000Z');
  assert.equal(response.answers.localidad,'Barrio Ficticio');
  assert.equal(response.answers.q01_calidad,5);
  assert.deepEqual(response.answers.perfil_encuestado,['residente','comerciante']);
  assert.equal(response.answers.ubicacion_gps,'10.020 -73.988');
  assert.equal(response.answers.total_poblacion,3);
  const stored=JSON.stringify(response);
  for(const secret of ['Calle 1','Persona Ficticia','3000000000','firma'])assert.equal(stored.includes(secret),false,secret);
  assert.match(response.householdKey!,/^[0-9a-f]{64}$/);
  const sameHome=(await toSurveyResponse(koboSubmission(42,{'seccion_identificacion/tramo_sector/direccion':'  CALLE 1 #2-3 '}),survey,{source:'kobo',hash}))!;
  assert.equal(sameHome.householdKey,response.householdKey);
});

test('the dashboard keeps the latest submission per household, excludes tests and flags inconsistent totals',async()=>{
  const {survey}=koboContentToSurvey(KOBO_PAVING_CONTENT);
  const convert=(raw:Record<string,unknown>)=>toSurveyResponse(raw,survey,{source:'kobo',hash}) as Promise<SurveyResponse>;
  const responses=await Promise.all([
    convert(koboSubmission(1,{'seccion_satisfaccion/q08_general':'2'})),
    convert(koboSubmission(2,{_submission_time:'2026-12-02T10:00:00'})),
    convert(koboSubmission(3,{'seccion_identificacion/tramo_sector/numero_hogar_vivienda':'2','seccion_poblacion/total_poblacion':'4','seccion_satisfaccion/q01_calidad':'3'})),
    convert(koboSubmission(4,{'seccion_identificacion/tramo_sector/localidad':'Prueba'})),
  ]);
  const summary=summarizeSurvey(survey,responses,['4']);
  assert.equal(summary.received,4);assert.equal(summary.excluded,1);assert.equal(summary.duplicates,1);assert.equal(summary.considered,2);
  assert.equal(summary.inconsistent,1);
  const general=summary.questions.find(q=>q.name==='q08_general');
  assert.equal(general?.kind,'rating');
  if(general?.kind==='rating'){assert.equal(general.average,4);assert.equal(general.satisfied,1);}
  const quality=summary.questions.find(q=>q.name==='q01_calidad');
  if(quality?.kind==='rating'){assert.equal(quality.average,4);assert.equal(quality.satisfied,0.5);}
  const total=summary.questions.find(q=>q.name==='total_hogar_declarado');
  assert.equal(total?.kind,'number');if(total?.kind==='number')assert.equal(total.sum,6);
  const women=summary.questions.find(q=>q.name==='cantidad_f_6');
  assert.equal(women?.label,'60 años o más · Mujeres');
  assert.equal(summary.questions.some(q=>q.name==='direccion'),false);
});

test('ties between submissions of the same household keep the larger identifier',()=>{
  const at='2026-12-01T00:00:00.000Z';
  const r=(id:string):SurveyResponse=>({id,externalId:id,submittedAt:at,answers:{},source:'kobo',householdKey:'h'});
  assert.deepEqual(dedupeResponses([r('9'),r('10')]).kept.map(x=>x.id),['10']);
});

test('the paving template is valid, sums age groups and is deployable to Kobo',()=>{
  assert.deepEqual(validateSurveyDefinition(PAVING_SATISFACTION_TEMPLATE),[]);
  for(const template of SURVEY_TEMPLATES.filter(t=>t.id!=='blank'))assert.deepEqual(validateSurveyDefinition(template.definition),[]);
  const answers={total_hogar_declarado:3,cantidad_m_1:1,cantidad_f_1:1,cantidad_f_6:2};
  assert.deepEqual(failedChecks(PAVING_SATISFACTION_TEMPLATE,{id:'x',submittedAt:'',source:'app',answers}),['La suma por edades coincide con el total del hogar']);
  assert.deepEqual(failedChecks(PAVING_SATISFACTION_TEMPLATE,{id:'x',submittedAt:'',source:'app',answers:{...answers,cantidad_f_6:1}}),[]);
  const content=surveyToKoboContent(PAVING_SATISFACTION_TEMPLATE);
  assert.equal(content.survey.filter(r=>r.type==='begin_group').length,6);
  assert.ok(content.choices.some(c=>c.list_name==='escala_1_5'&&c.name==='5'));
  const back=koboContentToSurvey(content).survey;
  assert.equal(back.questions.find(q=>q.name==='q01_calidad')?.type,'rating');
  assert.deepEqual(back.questions.find(q=>q.name==='cantidad_m_1')?.showIf,{question:'grupos_edad_presentes',equals:'edad_1'});
});

test('in-app answers respect conditions, required fields, ranges and options',()=>{
  const survey=PAVING_SATISFACTION_TEMPLATE;
  const cantidad=survey.questions.find(q=>q.name==='cantidad_m_1')!;
  assert.equal(isQuestionVisible(cantidad,{grupos_edad_presentes:['edad_6']}),false);
  assert.equal(isQuestionVisible(cantidad,{grupos_edad_presentes:['edad_1']}),true);
  const errors=validateAnswers(survey,{numero_hogar_vivienda:0,q01_calidad:7,grupos_edad_presentes:['edad_1']});
  assert.ok(errors.some(e=>e.includes('Localidad')));
  assert.ok(errors.some(e=>e.includes('mayor o igual a 1')));
  assert.ok(errors.some(e=>e.includes('entre 1 y 5')));
  assert.ok(errors.some(e=>e.includes('0 a 5')===false&&e.includes('Hombres')));
});

test('Google Forms definitions and responses use the same dashboard',async()=>{
  const {survey}=googleFormToSurvey({formId:'abc',info:{title:'Sondeo interno'},items:[
    {title:'¿Cómo califica la jornada?',questionItem:{question:{questionId:'11aa',required:true,scaleQuestion:{low:1,high:5}}}},
    {title:'Temas',questionItem:{question:{questionId:'22bb',choiceQuestion:{type:'CHECKBOX',options:[{value:'Vías'},{value:'Agua'},{isOther:true}]}}}},
    {title:'Su teléfono',questionItem:{question:{questionId:'33cc',textQuestion:{}}}},
  ]});
  assert.deepEqual(survey.questions.map(q=>[q.name,q.type,!!q.personal]),[['g_11aa','rating',false],['g_22bb','multiple',false],['g_33cc','text',true]]);
  const record=googleResponseRecord({responseId:'r1',lastSubmittedTime:'2026-12-05T12:00:00Z',answers:{'11aa':{textAnswers:{answers:[{value:'4'}]}},'22bb':{textAnswers:{answers:[{value:'Vías'},{value:'Agua'}]}},'33cc':{textAnswers:{answers:[{value:'3001112233'}]}}}});
  const response=(await toSurveyResponse(record,survey,{source:'google-forms',hash}))!;
  assert.deepEqual(response.answers,{g_11aa:4,g_22bb:['Vías','Agua']});
});

test('Kobo Excel exports with group headers or labels are read the same way',async()=>{
  const {survey}=koboContentToSurvey(KOBO_PAVING_CONTENT);
  const record=recordFromExportRow(survey,{_id:'7',_submission_time:'2026-12-03T09:00:00','seccion_identificacion/tramo_sector/localidad':'Centro','Satisfacción general':'5 — Muy satisfecho','seccion_satisfaccion/q01_calidad':'3','seccion_poblacion/total_hogar_declarado':'2'});
  const response=(await toSurveyResponse(record,survey,{source:'file',hash}))!;
  assert.equal(response.answers.localidad,'Centro');
  assert.equal(response.answers.q08_general,5);
  assert.equal(response.answers.q01_calidad,3);
  assert.equal(response.answers.total_hogar_declarado,2);
});

test('invalid survey definitions are explained in plain Spanish',()=>{
  const errors=validateSurveyDefinition({title:'',description:'',source:'app',sections:[],questions:[{name:'1x',label:'',type:'single',required:true,options:[{value:'a',label:'A'}]}],dedupeKeys:['nada']});
  assert.ok(errors.some(e=>e.includes('título')));
  assert.ok(errors.some(e=>e.includes('nombre interno')));
  assert.ok(errors.some(e=>e.includes('entre 2 y 100 opciones')));
  assert.ok(errors.some(e=>e.includes('clave de hogar')));
});

test('Google checkbox answers with a single option keep the whole option',async()=>{
  const {survey}=googleFormToSurvey({formId:'f1',info:{title:'Servicios'},items:[{title:'Servicios',questionItem:{question:{questionId:'aa11',choiceQuestion:{type:'CHECKBOX',options:[{value:'Agua potable'},{value:'Vías'}]}}}},{title:'Barrio',questionItem:{question:{questionId:'bb22',choiceQuestion:{type:'RADIO',options:[{value:'Centro'},{value:'Norte'}]}}}}]});
  const record=googleResponseRecord({responseId:'r9',answers:{aa11:{textAnswers:{answers:[{value:'Agua potable'}]}},bb22:{textAnswers:{answers:[{value:'Centro'}]}}}});
  const response=await toSurveyResponse(record,survey,{source:'google-forms',hash:sha256Hex});
  assert.deepEqual(response?.answers,{g_aa11:['Agua potable'],g_bb22:'Centro'});
});

test('questions marked personal in the platform are dropped from imported answers',()=>{
  const survey={title:'T',description:'',sections:[],source:'kobo' as const,questions:[{name:'barrio',label:'Barrio',type:'text' as const,required:false},{name:'apodo',label:'Cómo le dicen',type:'text' as const,required:false,personal:true}]};
  const result=applySavedPrivacy(survey,{id:'1',submittedAt:'2026-12-01T00:00:00Z',source:'kobo',answers:{barrio:'Centro',apodo:'Dato privado'}});
  assert.deepEqual(result.answers,{barrio:'Centro'});
});

test('editing option labels keeps existing option codes',()=>{
  const previous=[{value:'Sí',label:'Sí'},{value:'No',label:'No'},{value:'nsnr',label:'No sabe'}];
  assert.deepEqual(optionsFromLabels(['Sí','No','No sabe / no responde','Tal vez'],previous),[{value:'Sí',label:'Sí'},{value:'No',label:'No'},{value:'nsnr',label:'No sabe / no responde'},{value:'tal_vez',label:'Tal vez'}]);
});
