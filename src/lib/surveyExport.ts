import {calculations, CHANNELS, positive, ratio, score, type Prepared, type SurveyAnalysis} from './surveyAnalytics';
import {
  choiceReader, fullLabel, questionOptions, SURVEY_TYPE_LABELS, validRating, validSurveyDate, validSurveyNumber,
  type SurveyQuestion, type SurveyResponse,
} from './surveys';

type Cell = string | number | null;
type Sheet = {name:string; rows:Cell[][]};
const missing = 'Sin base';
const percentage = (count:number, base:number) => base ? Math.round(count * 1000 / base) / 10 : missing;

/** Solo agregados y etiquetas del formulario. Los filtros territoriales pueden contener texto escrito en campo. */
export function surveySheets(base:Prepared, result:SurveyAnalysis):Sheet[] {
  const sheets:Sheet[]=[{name:'Indicadores',rows:[
    ['Indicador','Operación','Criterio'],
    ...calculations(base,result).map(l=>[l.title,l.math,l.note]),
    ['Alcance',result.descriptions.length+' filtros activos','Las cifras describen solo las respuestas consideradas. Se omiten los valores de los filtros.'],
  ]}];
  if(result.ratings.length)sheets.push({name:'Calificaciones',rows:[
    ['Aspecto','Base','Puntos','Promedio','Notas 4 y 5','Porcentaje 4 y 5'],
    ...result.ratings.map(q=>[q.label,q.answered,score(q),ratio(score(q),q.answered)??missing,positive(q),percentage(positive(q),q.answered)]),
  ]});
  const questions=[...result.choices,...result.ratings];
  if(questions.length)sheets.push({name:'Frecuencias',rows:[
    ['Pregunta','Opción','Frecuencia','Base','Porcentaje'],
    ...questions.flatMap(q=>q.counts.map(c=>[q.label,c.label,c.count,q.answered,percentage(c.count,q.answered)])),
  ]});
  if(result.population.rows.length)sheets.push({name:'Población',rows:[
    ['Edad','Hombres','Mujeres','Total registrado'],
    ...result.population.rows.map(r=>[r.name,r.men??missing,r.women??missing,r.total??missing]),
  ]});
  if(result.timeline.length)sheets.push({name:'Evolución',rows:[
    ['Día','Respuestas','Acumuladas'],...result.timeline.map(t=>[t.date,t.count,t.cumulative]),
  ]});
  return sheets;
}

type Column = {title:string; type:string; description:string; read:(row:SurveyResponse,index:number)=>Cell};

/** Nunca volcar answers, claves de hogar ni las fichas de seguimiento al archivo. */
function answerColumn(q:SurveyQuestion,base:Prepared):Column | undefined {
  const title=fullLabel(q);
  const field={title,type:SURVEY_TYPE_LABELS[q.type],description:q.name};
  switch(q.type){
    case 'rating': return {...field,read:row=>{
      const v=row.answers[q.name];
      return validRating(v)?Number(v):null;
    }};
    case 'integer': case 'decimal': return {...field,read:row=>{
      const v=row.answers[q.name];
      return validSurveyNumber(q,v)?v:null;
    }};
    case 'date': return {...field,read:row=>{
      const v=row.answers[q.name];
      return validSurveyDate(v)?v:null;
    }};
    case 'single': case 'dropdown': case 'multiple': {
      const read=choiceReader(q);
      const labels=new Map(questionOptions(q).map(o=>[o.value,o.label]));
      return {...field,read:row=>read(row.answers[q.name]).map(v=>labels.get(v)).join(' | ')||null};
    }
    case 'text': {
      // Solo se admiten las dimensiones territoriales validadas por el tablero.
      const area=base.dimensions.find(d=>d.q.name===q.name);
      if(area)return {...field,type:'Territorio',read:row=>area.read(row)[0]||null};
    }
  }
}

export function databaseSheets(base:Prepared,result:SurveyAnalysis,organization:string):Sheet[]{
  const columns:Column[]=[
    {title:'N.º',type:'Consecutivo',description:'Posición en esta descarga',read:(_,i)=>i+1},
    {title:'Fecha de análisis',type:'Fecha',description:'Fecha usada por el tablero (AAAA-MM-DD)',read:r=>base.days.get(r.id)||null},
    {title:'Origen',type:'Categoría',description:'Canal de recepción',read:r=>CHANNELS[r.source]},
    {title:'Revisar consistencia',type:'Control',description:'Aviso del tablero. La respuesta se incluye en los cálculos.',read:r=>base.flagged.has(r.id)?'Sí':'No'},
  ];
  const used=new Set(columns.map(c=>c.title.toLowerCase()));
  for(const q of base.questions){
    const column=answerColumn(q,base);
    if(!column)continue;
    let name=column.title;
    for(let n=2;used.has(name.toLowerCase());n++)name=column.title+' ('+n+')';
    used.add(name.toLowerCase());
    columns.push({...column,title:name});
  }
  return [
    {name:'Respuestas',rows:[columns.map(c=>c.title),...result.selected.map((r,i)=>columns.map(c=>c.read(r,i)))]},
    {name:'Corte',rows:[
      ['Concepto','Detalle'],['Encuesta',base.def.title],['Organización',organization],
      ['Recibidas',base.received],['De prueba',base.excluded],['Repetidas',base.duplicates],
      ['Únicas',base.kept.length],['Fuera del filtro',result.outside],['En esta descarga',result.count],
      ['Con aviso de consistencia',result.inconsistent],
      ['Filtros',result.reportFilters.join(' / ')||'Sin filtros'],
      ['Celdas vacías','Sin dato válido o pregunta que no aplica. El cero se conserva.'],
      ['Selección múltiple','Las opciones se separan con una barra vertical ( | ).'],
      ['Alcance','Uso interno. No incluye datos de contacto, identificadores, GPS ni comentarios.'],
    ]},
    {name:'Diccionario',rows:[['Columna','Tipo','Campo o definición'],...columns.map(c=>[c.title,c.type,c.description])]},
  ];
}

export type SurveyDownload='report'|'database'|'summary';
const prefixes={report:'Informe-gerencial',database:'Base-de-datos',summary:'Resultados-agregados'};

export async function downloadSurvey(base:Prepared,result:SurveyAnalysis,kind:SurveyDownload,organization:string){
  if(!result.count)throw new Error('No hay respuestas para descargar.');
  const now=new Date();
  const day=now.toLocaleDateString('sv-SE',{timeZone:'America/Bogota'});
  const title=base.def.title.replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,70).replace(/^-|-$/g,'')||'Encuesta';
  const filename=[prefixes[kind],title,day,result.count].join('-');
  if(kind==='report'){
    const {buildSurveyReport}=await import('./surveyReport');
    const bytes=buildSurveyReport(base,result,now,organization);
    const blob=new Blob([new Uint8Array(bytes)],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
    const link=document.createElement('a');
    link.href=URL.createObjectURL(blob);
    link.download=filename+'.docx';
    document.body.append(link);
    try{link.click();}
    finally{link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000);}
    return;
  }
  const XLSX=await import('xlsx');
  const book=XLSX.utils.book_new();
  const sheets=kind==='database'?databaseSheets(base,result,organization):surveySheets(base,result);
  for(const {name,rows} of sheets){
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=rows[0].map((_,i)=>({wch:rows.reduce((max,row)=>Math.min(name==='Respuestas'?45:85,Math.max(max,String(row[i]??'').length+4)),12)}));
    sheet['!autofilter']={ref:sheet['!ref']!};
    XLSX.utils.book_append_sheet(book,sheet,name);
  }
  XLSX.writeFile(book,filename+'.xlsx',{compression:true});
}
