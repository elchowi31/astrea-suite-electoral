import test from 'node:test';
import assert from 'node:assert/strict';
import {DOMParser, onWarningStopParsing} from '@xmldom/xmldom';
import {strFromU8, unzipSync} from 'fflate';
import * as XLSX from 'xlsx';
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
  const files=Object.fromEntries(Object.entries(parts).filter(([name])=>!name.endsWith('.xlsx')).map(([name,data])=>
    [name,parser.parseFromString(strFromU8(data),'application/xml')]));
  const all=Object.entries(parts).flatMap(([name,data])=>name.endsWith('.xlsx')
    ?Object.values(unzipSync(data)).map(file=>strFromU8(file)):[strFromU8(data)]).join('');
  assert.doesNotMatch(all,/TargetMode\s*=\s*["']External["']/i);
  assert.equal(files['[Content_Types].xml'].documentElement?.tagName,'Types');
  assert.equal(files['_rels/.rels'].getElementsByTagName('Relationship')[0].getAttribute('Target'),'word/document.xml');
  const links=Array.from(files['word/_rels/document.xml.rels'].getElementsByTagName('Relationship'));
  for(const link of links){
    assert.ok(files['word/'+link.getAttribute('Target')]);
  }
  assert.equal(files['word/footer.xml'].getElementsByTagName('w:fldSimple')[0].getAttribute('w:instr'),'PAGE');
  const doc=files['word/document.xml'];
  const charts=Array.from(doc.getElementsByTagName('c:chart')).map((ref,i)=>{
    const name='chart'+(i+1)+'.xml';
    const book='datos'+(i+1)+'.xlsx';
    const link=links.find(l=>l.getAttribute('Id')===ref.getAttribute('r:id'));
    assert.equal(link?.getAttribute('Target'),'charts/'+name);
    assert.ok(link?.getAttribute('Type')?.endsWith('/chart'));
    const chart=files['word/charts/'+name];
    const dataId=chart.getElementsByTagName('c:externalData')[0].getAttribute('r:id');
    const rels=files['word/charts/_rels/'+name+'.rels'];
    const target=Array.from(rels.getElementsByTagName('Relationship')).find(l=>l.getAttribute('Id')===dataId);
    assert.equal(target?.getAttribute('Target'),'../embeddings/'+book);
    assert.ok(target?.getAttribute('Type')?.endsWith('/package'));
    assert.equal(chart.getElementsByTagName('c:ser').length,1);
    const cache=(axis:string,type:string)=>{
      const node=chart.getElementsByTagName(axis)[0].getElementsByTagName(type)[0];
      const points=Array.from(node.getElementsByTagName('c:pt'));
      assert.equal(node.getElementsByTagName('c:ptCount')[0].getAttribute('val'),String(points.length));
      return points.map((pt,index)=>{
        assert.equal(pt.getAttribute('idx'),String(index));
        return pt.getElementsByTagName('c:v')[0].textContent!;
      });
    };
    const labels=cache('c:cat','c:strCache');
    const values=cache('c:val','c:numCache').map(Number);
    assert.equal(labels.length,values.length);
    assert.ok(values.length>0&&values.every(Number.isFinite));
    const workbook=XLSX.read(parts['word/embeddings/'+book],{type:'array'});
    assert.deepEqual(workbook.SheetNames,['Datos']);
    const rows=XLSX.utils.sheet_to_json(workbook.Sheets.Datos,{header:1,raw:true}).slice(1);
    assert.deepEqual(rows,labels.map((label,j)=>[label,values[j]]));
    return {labels,values};
  });
  assert.equal(charts.length,Object.keys(parts).filter(n=>n.endsWith('.xlsx')).length);
  const tables=Array.from(doc.getElementsByTagName('w:tbl')).map(table=>{
    const borders=table.getElementsByTagName('w:tblBorders')[0];
    for(const side of ['top','left','bottom','right','insideH','insideV']){
      const edge=borders.getElementsByTagName('w:'+side)[0];
      assert.equal(edge.getAttribute('w:val'),'single');
      assert.ok(Number(edge.getAttribute('w:sz'))>0);
    }
    const cols=Array.from(table.getElementsByTagName('w:gridCol'));
    assert.equal(cols.reduce((sum,c)=>sum+Number(c.getAttribute('w:w')),0),9360);
    assert.equal(table.getElementsByTagName('w:tblHeader').length,1);
    return Array.from(table.getElementsByTagName('w:tr')).map(tr=>{
      const cells=Array.from(tr.getElementsByTagName('w:tc'),cell=>cell.textContent);
      assert.equal(cells.length,cols.length);
      return cells;
    });
  });
  return {tables,charts,body:doc.documentElement!.textContent!,all};
}

test('Word usa el segmento, excluye datos privados y presenta los indicadores con sus bases válidas',()=>{
  const base=prepareSurvey(paving,[
    {...row('anterior',{q08_general:1},'hogar-privado'),submittedAt:'2026-12-17T15:00:00Z'},
    row('id-privado',{localidad:'Sector privado',direccion:'Calle privada',q08_general:5,q09_impacto:'si_poco',
      q14_continuidad:'si',total_hogar_declarado:3,cantidad_f_1:2,cantidad_m_1:1,q14_motivo:'Texto privado',
      ubicacion_gps:'10.12345,-73.98765'},'hogar-privado'),
    row('otro',{localidad:'Sector privado',q08_general:4,q01_calidad:3,cantidad_m_2:0,q14_continuidad:'no'}),
    row('fuera',{localidad:'Otro sector',q08_general:2}),
    row('prueba',{q08_general:1}),
  ],['prueba']);
  const result=analyzeSurvey(base,{...ALL_SEGMENTS,from:'2026-12-18',source:'app',
    answers:{localidad:['Sector privado'],q08_general:['4','5']}});
  const {body,all,tables,charts}=openWord(buildSurveyReport(base,result,now,'Grandes & <Soluciones>\u0001'));
  assert.match(body,/Grandes & <Soluciones>/);
  assert.match(body,/18 de diciembre de 2026/);
  assert.match(body,/Desde 2026-12-18.*Origen · Astrea.*filtro territorial activo.*4 — Satisfecho/);
  assert.match(body,/4,5 sobre 5.*100\s*% \(2 de 2\)/);
  assert.doesNotMatch(all,/privad|10\.12345|q08_general|householdKey|Otro sector|NaN|Infinity/i);
  assert.equal(charts.length,3);
  assert.deepEqual(charts[0].values,[0,0,0,1,1]);
  assert.deepEqual(charts[1].values.slice().sort((a,b)=>a-b),[3,4.5]);
  assert.deepEqual(charts[2].values,[3,0]);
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
  const {body,all,tables,charts}=openWord(buildSurveyReport(base,analyzeSurvey(base,ALL_SEGMENTS),now));
  assert.match(body,/Google Forms.*A pie.*2 de 2 respuestas válidas/);
  assert.doesNotMatch(all,/reservado|Calificaciones por aspecto|Población de los hogares/);
  assert.deepEqual(charts,[{labels:['A pie','Bus'],values:[2,1]}]);
  assert.ok(tables.flat().some(r=>r.join('|')==='Minutos|2|8|4'));
  assert.ok(tables.flat().some(r=>r[0]==='Bus'&&r[1]==='1'&&r[2]==='2'));
});

test('la gráfica de opciones numerosas incluye la más frecuente y la tabla conserva todas',()=>{
  const options=Array.from({length:12},(_,i)=>({value:String(i),label:'Opción '+i}));
  const survey:SurveyDefinition={...paving,questions:[
    {name:'opciones',type:'single',label:'Sector "A" & <B>',required:true,options},
  ]};
  const base=prepareSurvey(survey,[row('uno',{opciones:'11'})],[]);
  const result=analyzeSurvey(base,ALL_SEGMENTS);
  const {charts,tables}=openWord(buildSurveyReport(base,result,now));
  assert.equal(charts[0].labels.length,10);
  assert.equal(charts[0].labels[0],'Opción 11');
  assert.equal(charts[0].values[0],1);
  assert.equal(tables[0].length,13);
});

test('se omiten las gráficas sin datos válidos y no quedan libros innecesarios',()=>{
  const base=prepareSurvey(paving,[row('uno',{})],[]);
  const {charts}=openWord(buildSurveyReport(base,analyzeSurvey(base,ALL_SEGMENTS),now));
  assert.deepEqual(charts,[]);
});
