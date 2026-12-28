import {fileScope} from './fileDelivery';
import {calculations, CHANNELS, positive, ratio, score, type Prepared, type SurveyAnalysis} from './surveyAnalytics';
import {
  choiceReader, fullLabel, questionOptions, SURVEY_TYPE_LABELS, validRating, validSurveyDate, validSurveyNumber,
  type SurveyQuestion, type SurveyQuestionType, type SurveyResponse,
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
    ['Alcance',result.descriptions.length+' filtros activos',result.vote?.total
      ?'La hoja de menciones de voto usa la base global, sin filtros.'
      :'Las cifras describen solo las respuestas consideradas. Se omiten los valores de los filtros.'],
  ]}];
  const vote=result.vote;
  if(vote?.total){
    sheets[0].rows.push(
      ['Menciones de voto','Fuente · observaciones de la encuesta','Son comentarios espontáneos, separados de la pregunta de continuidad.'],
      ['Postura explícita',vote.explicit+' de '+vote.total+' encuestas únicas','Se incluyen todas las encuestas en la base, aun sin observación.']);
    sheets.push({name:'Menciones de voto',rows:[
      ['Observaciones · base global sin filtros','Cantidad','Base global','% del total global'],
      ...vote.rows.map(row=>[row.label,row.count,vote.total,percentage(row.count,vote.total)]),
      ['Total de encuestas únicas',vote.total,vote.total,100],
    ]});
  }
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
  if(result.coverage?.length){
    sheets[0].rows.push(['Cobertura por sección','Encuestas con dato ÷ base filtrada × 100',
      'Los campos sin importar se identifican por separado.']);
    sheets.push({name:'Cobertura por sección',rows:[
      ['Sección','Campo','Tipo','Con dato','Base filtrada','% de la base filtrada'],
      ...result.coverage.map(f=>[f.section||'Datos generales',f.label,SURVEY_TYPE_LABELS[f.type as SurveyQuestionType]??f.type,
        f.answered??'No importado',result.count,f.answered===null?null:percentage(f.answered,result.count)]),
    ]});
  }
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
export async function downloadSurvey(base:Prepared,result:SurveyAnalysis,kind:SurveyDownload,organization:string){
  if(!result.count)throw new Error('No hay respuestas para descargar.');
  const scope=fileScope();
  const {runPageReport}=await import('./pageReportExport');
  await runPageReport(kind==='report'?'word':'excel',{title:base.def.title,tables:[],survey:{base,result}},
    {organization,module:'Encuestas y sondeos',now:new Date(),demo:false},kind==='summary',scope);
}
