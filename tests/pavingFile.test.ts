import test from 'node:test';
import assert from 'node:assert/strict';
import {utils,write} from 'xlsx';
import {readPavingFile} from '../src/lib/pavingFile';

const header=['_id','_submission_time','inicio/participa','visita/tipo_registro','visita/fecha','visita/tipo_unidad',
  'visita/id_unidad','visita/precision_metros','informacion/q01_conoce','informacion/q02_medios/jac','informacion/q02_medios/radio',
  '_validation_status','cierre/q13_observaciones','visita/ubicacion_gps'];
const visit=(id:number,status='')=>[id,'2025-02-01T10:01:19Z','si','campo','2025-02-01','hogar','T001-P0000'+id+'-H1',
  3.5,'si',1,1,status,'Confidencial','9.55555 -73.44444 1 3.5'];
const csv=(rows:(number|string)[][],separator=';')=>new File(['\uFEFF'+rows.map(r=>r.join(separator)).join('\r\n')],'kobo.csv');
function workbook(table:(number|string)[][],name='Datos',twice=false){
  const book=utils.book_new();
  utils.book_append_sheet(book,utils.aoa_to_sheet(table),name);
  if(twice)utils.book_append_sheet(book,utils.aoa_to_sheet(table),'Copia');
  return new File([write(book,{type:'array',bookType:'xlsx'})],'kobo.xlsx');
}

test('exportación CSV con grupos XML, opciones separadas y valores reservados',async()=>{
  const rows=[header,visit(1),visit(2),visit(3),visit(4),visit(5),visit(6,'No aprobado'),visit(7,'validation_status_not_approved')];
  const out=await readPavingFile(csv(rows));
  assert.equal(out.local,true);
  assert.equal(out.deployed,false);
  assert.equal(out.gps,true);
  assert.equal(out.summary.households,5);
  assert.equal(out.summary.withGps,5);
  assert.deepEqual(out.summary.coverage,[]);
  assert.equal(out.summary.discarded,2);
  const q=out.summary.questions.find(q=>q.label.startsWith('2.'))!;
  assert.equal(q.base,5);
  assert.equal(q.options.reduce((total,o)=>total+o.count,0),10);
  assert.doesNotMatch(JSON.stringify(out),/Confidencial|9\.55555|P00001/);
});

test('CSV y Excel leen zona, autorización y profesional tanto con rutas XML como con variables solas',async()=>{
  const names=[...header,'visita/autoriza_gps','visita/zona_gps','cierre/q11_profesional'];
  const rows=[1,2,3,4,5].map(id=>[...visit(id),id===1?'si':'no','9.50 -73.98','si']);
  for(const file of [csv([names,...rows]),workbook([names.map((v,i)=>i===9||i===10?v:v.split('/').at(-1)!),...rows])]){
    const {summary}=await readPavingFile(file);
    assert.deepEqual(summary.coverage,[{latitude:9.5,longitude:-73.98,count:1}]);
    assert.equal(summary.questions.find(q=>q.label.startsWith('10.'))?.base,5);
    assert.equal(summary.withGps,1);
    assert.doesNotMatch(JSON.stringify(summary),/9\.55555|73\.44444|Confidencial/);
  }
});

test('XLSX con fechas numéricas de Excel y un envío repetido se ordena por fecha, no por posición',async()=>{
  const rows=[1,2,3,4,5].map(id=>visit(id,'Aprobado'));
  const later=visit(1,'Approved');
  later[0]=8;later[1]=45689.875;later[4]=45689;later[8]='no';
  for(const row of rows){row[1]=45689.375;row[4]=45689;}
  const out=await readPavingFile(workbook([header,later,...rows]));
  assert.equal(out.summary.households,5);
  assert.equal(out.summary.duplicates,1);
  assert.equal(out.summary.questions.find(q=>q.label.startsWith('2.'))?.base,4);
});

test('CSV con encabezados sin ruta, delimitador coma y fecha local',async()=>{
  const row=visit(1);
  row[4]='01/02/2025';row[1]='01/02/2025 19:02';
  const names=header.map((v,i)=>i===9||i===10?v:v.split('/').at(-1)!);
  const out=await readPavingFile(csv([names,row],','));
  assert.equal(out.summary.households,1);
  assert.equal(out.summary.questions.length,0);
});

test('rechaza diseños, formatos incorrectos, columnas ambiguas, archivos vacíos y libros con dos encuestas',async()=>{
  await assert.rejects(readPavingFile(workbook([['type','name','label'],['text','ejemplo','Pregunta']],'survey')),/diseño/);
  await assert.rejects(readPavingFile(csv([['edad','sexo'],['20','M']])),/XML/);
  await assert.rejects(readPavingFile(csv([[...header,'participa'],[...visit(1),'si']])),/repetidas/);
  await assert.rejects(readPavingFile(csv([header])),/no tiene envíos/);
  await assert.rejects(readPavingFile(workbook([header,visit(1)],'Datos',true)),/varias hojas/);
  await assert.rejects(readPavingFile(new File(['inválido'],'prueba.xlsx')),/abrir/);
  await assert.rejects(readPavingFile(new File(['inválido'],'prueba.txt')),/XML/);
  await assert.rejects(readPavingFile({name:'x.csv',size:11000000,arrayBuffer:()=>{throw new Error('No leer');}}),/10 MB/);
});

test('el formato impreso por envío admite Excel y CSV sin códigos ni nombres en el resumen',async()=>{
  const labels=['_id','_submission_time','visita/fecha','visita/formato_impreso','informacion/q01_conoce',
    'accesos/q04_problema','visita/autoriza_gps/si','visita/zona_gps','poblacion/cantidad_f_2',
    'cierre/q10_entidad_texto','visita/nombre_completo','cierre/q10_con_dato'];
  const rows=[1,2,3,4,5].map(id=>[id,'2025-02-01T10:01:19Z','2025-02-01','papel11','si','barro',1,
    '9.50 -73.98',2,'Texto reservado','Nombre privado','si']);
  for(const file of [csv([labels,...rows]),workbook([labels,...rows])]){
    const {summary}=await readPavingFile(file);
    assert.equal(summary.population,10);
    assert.equal(summary.questions.find(q=>q.label.startsWith('8.'))?.options[0].count,5);
    assert.equal(summary.coverage[0].count,5);
    assert.doesNotMatch(JSON.stringify(summary),/Texto reservado|Nombre privado/);
  }
});
