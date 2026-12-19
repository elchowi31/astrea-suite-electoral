import assert from 'node:assert/strict';
import test from 'node:test';
import {read,utils,write} from 'xlsx';
import {strFromU8,unzipSync} from 'fflate';
import {pageWord,pageWorkbook,printMarkup} from '../src/lib/pageReportExport';
import {PLATFORM,paperTables,reportCharts,reportWidths,type ReportContext,type PageReport} from '../src/lib/pageReportModel';
import {ALL_SEGMENTS,analyzeSurvey,prepareSurvey} from '../src/lib/surveyAnalytics';
import {PAVING_SATISFACTION_TEMPLATE as paving} from '../src/lib/surveyTemplates';

const ctx:ReportContext={module:'Transporte',organization:'Equipo & Norte',now:new Date('2026-12-19T03:40:00Z'),demo:true};
const report:PageReport={
  title:'Transporte <selección>',filters:['Astrea','Buses'],
  metrics:[{label:'Capacidad',value:0,detail:'Plazas'}],
  tables:[{title:'Flota / Datos',columns:['Vehículo','Tipo','Municipio','Costo','Plazas','Estado','Combustible'],
    rows:Array.from({length:135},(_,i)=>['Vehículo '+i,i%2?'Bus':'Auto','Astrea',i,0,'Disponible',null])},
  {title:'Flota : Datos',columns:['Categoría','Cantidad'],rows:[['=1+1',3],['<script>alert(1)</script>',0]]}],
};

test('Excel mantiene todos los registros, tipos y encabezados, sin convertir texto en fórmulas',()=>{
  const book=read(write(pageWorkbook(report,ctx),{type:'array',bookType:'xlsx'}),{type:'array'});
  assert.equal(new Set(book.SheetNames).size,4);
  const data=book.Sheets[book.SheetNames[1]];
  assert.equal(data.A136.v,'Vehículo 134');
  assert.equal(data.E2.v,0);
  assert.equal(data.G2,undefined);
  assert.equal(data['!autofilter']?.ref,'A1:G136');
  const text=book.Sheets[book.SheetNames[2]].A2;
  assert.equal(text.v,'=1+1');
  assert.equal(text.f,undefined);
  const stamp=JSON.stringify(utils.sheet_to_json(book.Sheets['Firma de la plataforma'],{header:1}));
  for(const value of [PLATFORM,ctx.organization,'18 de diciembre','Datos de prueba','Astrea','Buses'])assert.ok(stamp.includes(value));
});

test('Word e impresión comparten organización, segmento, gráficas, bordes y detalle sin HTML activo',()=>{
  const parts=unzipSync(pageWord(report,ctx));
  const footer=strFromU8(parts['word/footer.xml']),body=strFromU8(parts['word/document.xml']);
  const html=printMarkup(report,ctx);
  for(const v of [PLATFORM,'18 de diciembre','Datos de prueba','Equipo &amp; Norte']){
    assert.ok(footer.includes(v));assert.ok(html.includes(v));
  }
  for(const s of [body,html]){
    assert.match(s,/Astrea.*Buses/);
    assert.match(s,/Vehículo 134/);
    assert.doesNotMatch(s,/<script>/);
    assert.match(s,/&lt;script&gt;/);
  }
  assert.match(body,/w:insideV/);
  assert.equal((body.match(/<w:tbl>/g)||[]).length,4);
  assert.equal((html.match(/<table>/g)||[]).length,4);
  assert.ok(parts['word/embeddings/datos1.xlsx']);
  assert.match(html,/<figure /);
  assert.deepEqual(reportCharts(report)[0].points,[['Auto',68],['Bus',67]]);
});

test('tablas de más de seis columnas conservan referencia y ancho de la página',()=>{
  const [a,b]=paperTables(report.tables[0]);
  assert.equal(a.columns.length,6);
  assert.deepEqual(b.columns,['Vehículo','Combustible']);
  assert.deepEqual(b.rows[124],['Vehículo 124',null]);
  assert.equal(reportWidths(a.columns,[a.rows[0].map(String)]).reduce((a,b)=>a+b),9360);
  assert.deepEqual(reportCharts({...report,charts:[{title:'Valores',points:[['Válido',2.25],['Sin valor',NaN]]} ]})[0].points,[['Válido',2.25]]);
});

test('Encuestas conserva sus tres descargas y la firma. La impresión omite las fichas individuales',()=>{
  const base=prepareSurvey(paving,[{id:'privado',source:'app',submittedAt:'2026-12-18T15:00:00Z',answers:{
    q08_general:5,q14_motivo:'comentario reservado',nombre_encuestado:'nombre reservado',ubicacion_gps:'10.178 -73.300'
  }}],[]);
  const data:PageReport={title:'Encuesta',tables:[],survey:{base,result:analyzeSurvey(base,ALL_SEGMENTS)}};
  for(const aggregate of [true,false]){
    const book=pageWorkbook(data,ctx,aggregate);
    assert.equal(book.SheetNames[0],aggregate?'Indicadores':'Respuestas');
    assert.equal(book.Sheets['Firma de la plataforma'].B1.v,PLATFORM);
    assert.doesNotMatch(JSON.stringify(book.Sheets),/reservado|10\.178/);
  }
  const html=printMarkup(data,ctx);
  assert.match(html,/Respuestas por nota/);
  assert.doesNotMatch(html,/reservado|10\.178/);
});
