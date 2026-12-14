import {calculations, positive, ratio, score, type Prepared, type SurveyAnalysis} from './surveyAnalytics';

type Cell = string | number;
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

export async function downloadSurvey(base:Prepared, result:SurveyAnalysis){
  const XLSX=await import('xlsx');
  const book=XLSX.utils.book_new();
  for(const {name,rows} of surveySheets(base,result)){
    const sheet=XLSX.utils.aoa_to_sheet(rows);
    sheet['!cols']=rows[0].map((_,i)=>({wch:rows.reduce((max,row)=>Math.min(85,Math.max(max,String(row[i]).length+3)),15)}));
    sheet['!autofilter']={ref:sheet['!ref']!};
    XLSX.utils.book_append_sheet(book,sheet,name);
  }
  XLSX.writeFile(book,'Resultados-encuesta.xlsx',{compression:true});
}
