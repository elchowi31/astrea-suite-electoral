import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSurveyNames,surveyNamePage} from '../src/lib/mapSurveyNames';

type Source=Parameters<typeof surveyNamePage>[0];
function source():Source{
  return {
    enabled:true,paving:false,tenantId:'t1',
    user:{uid:'u1',tenantId:'t1',role:'AdminTenant',active:true},
    entryFor(pointId){
      if(!pointId.includes(':'))return;
      const [form,externalId]=pointId.split(':');
      const id='t1--enc-'+form;
      return {
        survey:{id,source:'kobo',tenantId:'t1',ownerId:'owner',externalId:form,revision:1,
          definition:{source:'kobo',title:form,description:'',sections:[],questions:[
            {name:'nombre_encuestado',label:'Nombre',type:'text',required:false,personal:true},
            {name:'ubicacion_gps',label:'GPS',type:'geopoint',required:false},
          ]}},
        response:{id:id+'--kobo-'+externalId,source:'kobo',externalId,submittedAt:'2026-12-21T10:00:00Z'},
        field:'ubicacion_gps',
      };
    },
  };
}

test('la lista solo solicita los envíos visibles de cada encuesta aunque compartan identificador Kobo',async()=>{
  const layer=source();
  const page=surveyNamePage(layer,['A:1','A:2','B:1','A:1']);
  assert.equal(page?.key,surveyNamePage(layer,['A:1','A:2','B:1'])?.key);
  assert.notEqual(page?.key,surveyNamePage(layer,['A:1','B:1'])?.key);
  const calls:string[]=[];
  const {names,failed}=await loadSurveyNames(page,async (tenant,survey,input)=>{
    assert.equal(tenant,'t1');
    assert.equal(input.action,'list');
    calls.push(survey+' '+input.ids.join(','));
    return input.ids.map(id=>({id,revision:1,state:'active',visitAllowed:true,name:'Persona '+survey+id}));
  });
  assert.deepEqual(calls,['t1--enc-A 1,2','t1--enc-B 1']);
  assert.deepEqual(names,new Map([['A:1','Persona t1--enc-A1'],['A:2','Persona t1--enc-A2'],['B:1','Persona t1--enc-B1']]));
  assert.equal(failed,false);
});

test('no consulta en pavimentación, modo inactivo, fuera de alcance o página de más de seis',()=>{
  const layer=source();
  const ids=['A:1'];
  assert.equal(surveyNamePage({...layer,paving:true},ids),undefined);
  assert.equal(surveyNamePage({...layer,enabled:false},ids),undefined);
  assert.equal(surveyNamePage({...layer,tenantId:'t2'},ids),undefined);
  assert.equal(surveyNamePage({...layer,user:{...layer.user,role:'Supervisor'}},ids),undefined);
  assert.equal(surveyNamePage({...layer,user:{...layer.user,role:'Concejal'}},ids),undefined);
  assert.ok(surveyNamePage({...layer,user:{...layer.user,role:'Concejal',uid:'owner'}},ids));
  assert.equal(surveyNamePage({...layer,user:{...layer.user,active:false}},ids),undefined);
  assert.equal(surveyNamePage(layer,['A:abc','sin datos']),undefined);
  assert.equal(surveyNamePage(layer,Array.from({length:7},(_,i)=>'A:'+i)),undefined);
  const entry=layer.entryFor(ids[0])!;
  assert.equal(surveyNamePage({...layer,entryFor:()=>({...entry,field:'otra_posicion'})},ids),undefined);
  assert.equal(surveyNamePage({...layer,entryFor:()=>({...entry,response:{...entry.response,source:'file'}})},ids),undefined);
  entry.survey.definition.questions.shift();
  assert.equal(surveyNamePage({...layer,entryFor:()=>entry},ids),undefined);
});

test('solo expone el nombre de una constancia activa con visita autorizada',async()=>{
  const page=surveyNamePage(source(),['A:1','A:2','A:3','A:4','A:5','A:6']);
  const base={name:'Prueba',revision:1,visitAllowed:true,phoneAllowed:true,phone:'reservado'};
  const result=await loadSurveyNames(page,async()=>[
    {...base,id:'1',state:'revoked'}, {...base,id:'2',state:'pending'},
    {...base,id:'3',state:'active',visitAllowed:false}, {...base,id:'4',state:'active',problem:'problema'},
    {...base,id:'5',state:'active',name:'  '}, {...base,id:'6',state:'active'},
  ]);
  assert.deepEqual(result,{names:new Map([['A:6','Prueba']]),failed:false});
});

test('las respuestas incompletas, cruzadas o rechazadas conservan las fichas sin revelar nombres',async()=>{
  const page=surveyNamePage(source(),['A:1','B:2','C:3']);
  const result=await loadSurveyNames(page,async(_,form)=>{
    if(form.endsWith('A'))throw new Error('Información privada');
    if(form.endsWith('B'))return [];
    return [{id:'1',state:'active',visitAllowed:true,revision:1,name:'Otra persona'}];
  });
  assert.deepEqual(result,{names:new Map(),failed:true});
});
