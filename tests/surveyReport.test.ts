import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser, onWarningStopParsing} from '@xmldom/xmldom';
import {strFromU8, unzipSync} from 'fflate';
import {ALL_SEGMENTS, analyzeSurvey, prepareSurvey} from '../src/lib/surveyAnalytics';
import {buildSurveyReport} from '../src/lib/surveyReport';
import {PAVING_SATISFACTION_TEMPLATE as paving} from '../src/lib/surveyTemplates';
import type {SurveyDefinition, SurveyResponse} from '../src/lib/surveys';

const now=new Date('2026-12-19T04:55:00Z');
const row=(id:string,answers:SurveyResponse['answers'],householdKey?:string):SurveyResponse=>({
  id,source:'app',submittedAt:'2026-12-18T18:00:00Z',answers,householdKey,
});

function openWord(bytes:Uint8Array){
  const parts=unzipSync(bytes);
  const parser=new DOMParser({onError:onWarningStopParsing});
  const files=Object.fromEntries(Object.entries(parts).map(([name,data])=>
    [name,parser.parseFromString(strFromU8(data),'application/xml')]));
  assert.equal(files['[Content_Types].xml'].documentElement?.tagName,'Types');
  assert.equal(files['_rels/.rels'].getElementsByTagName('Relationship')[0].getAttribute('Target'),'word/document.xml');
  for(const link of Array.from(files['word/_rels/document.xml.rels'].getElementsByTagName('Relationship'))){
    assert.ok(files['word/'+link.getAttribute('Target')]);
  }
  assert.equal(files['word/footer.xml'].getElementsByTagName('w:fldSimple')[0].getAttribute('w:instr'),'PAGE');
  const doc=files['word/document.xml'];
  const tables=Array.from(doc.getElementsByTagName('w:tbl')).map(table=>{
    const cols=Array.from(table.getElementsByTagName('w:gridCol'));
    assert.equal(cols.reduce((sum,c)=>sum+Number(c.getAttribute('w:w')),0),9360);
    assert.equal(table.getElementsByTagName('w:tblHeader').length,1);
    return Array.from(table.getElementsByTagName('w:tr')).map(tr=>{
      const cells=Array.from(tr.getElementsByTagName('w:tc'),cell=>cell.textContent);
      assert.equal(cells.length,cols.length);
      return cells;
    });
  });
  return {tables,body:doc.documentElement!.textContent!,all:Object.values(parts).map(file=>strFromU8(file)).join('')};
}

test('Word usa el segmento, excluye datos privados y presenta los indicadores con sus bases válidas',()=>{
  const base=prepareSurvey(paving,[
    {...row('anterior',{q08_general:1},'hogar-privado'),submittedAt:'2026-12-17T15:00:00Z'},
    row('id-privado',{localidad:'Sector privado',direccion:'Calle privada',q08_general:5,q09_impacto:'si_poco',
      q14_continuidad:'si',total_hogar_declarado:3,cantidad_f_1:2,cantidad_m_1:1,q14_motivo:'Texto privado',
      ubicacion_gps:'10.12345,-73.98765'},'hogar-privado'),
    row('otro',{localidad:'Sector privado',q08_general:4,q14_continuidad:'no'}),
    row('fuera',{localidad:'Otro sector',q08_general:2}),
    row('prueba',{q08_general:1}),
  ],['prueba']);
  const result=analyzeSurvey(base,{...ALL_SEGMENTS,from:'2026-12-18',source:'app',
    answers:{localidad:['Sector privado'],q08_general:['4','5']}});
  const {body,all,tables}=openWord(buildSurveyReport(base,result,now,'Grandes & <Soluciones>\u0001'));
  assert.match(body,/Grandes & <Soluciones>/);
  assert.match(body,/18 de diciembre de 2026/);
  assert.match(body,/Desde 2026-12-18.*Origen · Astrea.*filtro territorial activo.*4 — Satisfecho/);
  assert.match(body,/4,5 sobre 5.*100\s*% \(2 de 2\)/);
  assert.doesNotMatch(all,/privad|10\.12345|q08_general|householdKey|Otro sector|NaN|Infinity/i);
  assert.deepEqual(tables[0].slice(1).map(r=>r.slice(0,3)),[['Impacto positivo','1','1'],['Continuidad','1','2']]);
  assert.ok(tables.flat().some(r=>r.join('|')==='Total registrado|1|2|3'));
  assert.deepEqual(tables.at(-1)![1],['5','1','1','1','2']);
});

test('Word presenta una encuesta sin escalas, respeta la selección múltiple y omite textos escritos',()=>{
  const survey:SurveyDefinition={title:'Movilidad',source:'google-forms',sections:[],description:'',questions:[
    {name:'acceso',type:'multiple',label:'Transporte',required:false,
      options:[{value:'a',label:'A pie'},{value:'b',label:'Bus'}]},
    {name:'minutos',type:'decimal',label:'Minutos',required:false},
    {name:'comentario',type:'paragraph',label:'Comentarios',required:false},
  ]};
  const base=prepareSurvey(survey,[row('uno',{acceso:['a','a','b'],minutos:3,comentario:'Contenido reservado'}),
    row('dos',{acceso:['a'],minutos:5})],[]);
  const {body,tables}=openWord(buildSurveyReport(base,analyzeSurvey(base,ALL_SEGMENTS),now));
  assert.match(body,/Google Forms.*A pie.*2 de 2 respuestas válidas/);
  assert.doesNotMatch(body,/reservado|Calificaciones por aspecto|Población de los hogares/);
  assert.ok(tables.flat().some(r=>r.join('|')==='Minutos|2|8|4'));
  assert.ok(tables.flat().some(r=>r[0]==='Bus'&&r[1]==='1'&&r[2]==='2'));
});
