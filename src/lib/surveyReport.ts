import {wordDocument,type ReportWriter} from './reportDocument';
import type {ChartPoint} from './surveyReportCharts';
import {
  CHANNELS, displayLabel, formatNumber as num, percent, positive, ratio,
  type Prepared, type SurveyAnalysis,
} from './surveyAnalytics';

const pct = (n:number,total:number) => percent(ratio(n,total)).replace(/\s+%/,'\u00a0%');
const day = (iso:string) => iso.split('-').reverse().join('/');

export function surveyReportBody(base:Prepared,result:SurveyAnalysis,generatedAt:Date,charts:ReportWriter,organization?:string){
  const {p,table}=charts;
  const heading=(title:string)=>p(title,'Heading1');
  const {overall,ratings,choices,population:pop,timeline,count,reportFilters}=result;
  const stamp=generatedAt.toLocaleString('es-CO',{dateStyle:'long',timeStyle:'short',timeZone:'America/Bogota'});
  const period=timeline.length?[...new Set([timeline[0].date,timeline.at(-1)!.date])].map(day).join(' al '):'Sin fechas válidas';
  const parts=[
    p('Informe gerencial','Title'), p(base.def.title,'Heading2'),
    p([organization,CHANNELS[base.def.source],stamp+' (Bogotá)'].filter(Boolean).join('   ·   '),'Note'),
    p(reportFilters.length?'Filtros aplicados · '+reportFilters.join(' / '):'Todas las respuestas únicas, sin filtros.','Note'),
    heading('Resumen de resultados'),
    p('El análisis incluye '+num(count)+(count===1?' respuesta':' respuestas')+' de un total de '+num(base.kept.length)
      +(base.kept.length===1?' registro único.':' registros únicos.')+' Los resultados describen este grupo y no se pueden generalizar a toda la población.'),
  ];
  if(overall?.answered){
    const high=positive(overall);
    parts.push(p('La media de «'+displayLabel(overall)+'» fue de '+num(overall.average)+' sobre 5. '
      +'Las notas 4 y 5 representaron el '+pct(high,overall.answered)+' ('+high+' de '+overall.answered+').'));
    const aspects=ratings.filter(q=>q!==overall&&q.answered).sort((a,b)=>a.average-b.average);
    const low=aspects[0], top=aspects.at(-1);
    if(low&&top&&low.average<top.average){
      parts.push(p('Entre los demás aspectos, «'+displayLabel(top)+'» obtuvo la media más alta ('+num(top.average)
        +') y «'+displayLabel(low)+'» la más baja ('+num(low.average)+').'));
    }
  }
  if(result.indicators.length){
    parts.push(table([4260,1600,1500,2000],['Indicador','Casos','Base válida','Porcentaje'],
      result.indicators.map(i=>[i.label,i.count,i.choice.answered,pct(i.count,i.choice.answered)])));
    parts.push(p(result.indicators.map(i=>i.label+' incluye '+i.labels.map(s=>'«'+s+'»').join(' y ')+'.').join(' '),'Note'));
  }else if(!overall?.answered){
    const q=choices.find(c=>c.answered);
    if(q){
      const most=[...q.counts].sort((a,b)=>b.count-a.count)[0];
      parts.push(p('En «'+displayLabel(q)+'», la opción «'+most.label+'» registró '+most.count+' de '+q.answered
        +' respuestas válidas ('+pct(most.count,q.answered)+').'));
    }
  }
  const plot=(kind:Parameters<typeof charts.draw>[0],title:string,points:ChartPoint[])=>{
    // Limitar la altura y conservar todas las filas en las tablas de detalle.
    if(!points.length)return;
    if(points.length>10){
      title+=' · 10 valores más altos';
      points=points.slice().sort((a,b)=>b[1]-a[1]);
    }
    parts.push(p(title,'Heading2'),charts.draw(kind,title,points.slice(0,10)));
  };
  const measured=ratings.filter(q=>q.answered);
  const scale=overall?.answered?overall:measured[0];
  const choice=choices.find(q=>q.answered);
  if(scale){
    plot('grades',displayLabel(scale)+' · Respuestas por nota',
      ['1','2','3','4','5'].map(n=>['Nota '+n,scale.counts.find(c=>c.value===n)?.count??0]));
  }else if(choice){
    plot('counts',displayLabel(choice)+' · Respuestas por opción',choice.counts.map(c=>[c.label,c.count]));
  }else if(result.stats.some(q=>q.answered)){
    plot('counts','Respuestas válidas por pregunta',result.stats.filter(q=>q.answered).map(q=>[displayLabel(q),q.answered]));
  }
  const vote=result.vote;
  if(vote?.total){
    const title='Menciones de voto en las observaciones';
    parts.push(heading(title),
      p('Base global de '+num(vote.total)+' encuestas únicas, incluidos los registros sin observación. '
        +'Los filtros del informe no se aplican a este apartado.','Note',true),
      p('En '+num(vote.explicit)+' de esas encuestas ('+pct(vote.explicit,vote.total)+') se expresó una postura de voto. '
        +'El conteo automático se basa en el texto libre de «Observaciones generales». Las dudas y condiciones se incluyen en «Sin postura explícita». La continuidad de las obras se mide por separado.','Normal',true),
      p('Porcentaje del total global (%)','Heading2'),
      charts.draw('percentage',title+' · % del total global',
        vote.rows.map(row=>[row.label,Math.round(row.count*1000/vote.total)/10])),
      table([5440,1700,2220],['Clasificación','Cantidad','% del total global'],
        [...vote.rows.map(row=>[row.label,row.count,pct(row.count,vote.total)]),
          ['Total de encuestas únicas',vote.total,pct(vote.total,vote.total)]]),
      p('Cada encuesta figura en una sola categoría. Los porcentajes pueden diferir ligeramente del 100 % por redondeo.','Note'));
  }
  if(ratings.length){
    parts.push(heading('Calificaciones por aspecto'));
    if(measured.length>1)plot('means','Promedio por aspecto en la escala de 1 a 5',
      measured.map(q=>[displayLabel(q),q.average]));
    parts.push(
      table([3210,720,610,610,610,610,610,1030,1350],['Aspecto','Base','1','2','3','4','5','Media','% de 4 y 5'],
        ratings.map(q=>[displayLabel(q),q.answered,...['1','2','3','4','5'].map(n=>q.counts.find(c=>c.value===n)?.count??0),
          num(q.answered?q.average:null),pct(positive(q),q.answered)])),
      p('Las columnas 1 a 5 muestran cuántas veces se eligió cada nota. La media y el porcentaje usan solo las notas válidas de cada aspecto.','Note'));
  }
  if(pop.available||pop.rows.length){
    parts.push(heading('Población de los hogares'));
    if(pop.available)parts.push(p(pop.declared===null?'Ningún hogar informó su tamaño.':
      'Personas declaradas · '+num(pop.declared)+'     Hogares con dato · '+num(pop.households)
      +'     Media por hogar · '+num(ratio(pop.declared,pop.households)),'Normal',!!pop.rows.length));
    if(pop.rows.length){
      plot('ages','Personas registradas por grupo de edad',pop.rows.flatMap<ChartPoint>(r=>r.total===null?[]:[[r.name,r.total]]));
      parts.push(table([3600,1920,1920,1920],['Grupo de edad','Hombres','Mujeres','Total'],
        [...pop.rows.map(r=>[r.name,num(r.men),num(r.women),num(r.total)]),['Total registrado',num(pop.men),num(pop.women),num(pop.breakdown)]]),
        p('El desglose suma las cantidades registradas por edad y sexo. Puede diferir del total declarado. «Sin base» indica que faltan datos.','Note'));
    }
  }
  const numbers=result.numbers.filter(q=>q.name!=='total_hogar_declarado'&&!/^cantidad_[mf]_[1-6]$/.test(q.name));
  if(numbers.length)parts.push(heading('Otras medidas numéricas'),
    table([4260,1500,1800,1800],['Pregunta','Base válida','Suma','Media'],
      numbers.map(q=>[q.label,q.answered,num(q.answered?q.sum:null),num(q.answered?q.average:null)])));
  if(choices.length){
    parts.push(heading('Resultados por pregunta'),
      p('Cada porcentaje se calcula sobre las respuestas válidas de esa pregunta. Con selección múltiple, los porcentajes pueden sumar más del 100 %.','Note',true));
    for(const q of choices){
      parts.push(p(displayLabel(q)+(q.multiple?' · Selección múltiple':''),'Heading2'),
        table([4700,1460,1500,1700],['Opción','Frecuencia','Base válida','Porcentaje'],
          q.counts.map(c=>[c.label,c.count,q.answered,pct(c.count,q.answered)])));
    }
  }
  if(result.coverage?.length){
    parts.push(heading('Cobertura por sección'),
      p('La cobertura indica qué porcentaje de las '+num(count)+' encuestas del grupo seleccionado tiene un dato válido en cada campo. '
        +'Algunas preguntas se omiten por los saltos del formulario. «No importado» indica que el dato no está disponible para el análisis.','Note',true));
    const sections=new Map<string,SurveyAnalysis['coverage']>();
    for(const field of result.coverage){
      const section=field.section||'Datos generales';
      if(!sections.has(section))sections.set(section,[]);
      sections.get(section)!.push(field);
    }
    for(const [name,fields] of sections){
      parts.push(p(name,'Heading2'),
        table([5540,1970,1850],['Campo','Con dato','% del grupo'],
          fields.map(f=>[f.label,f.answered??'No importado',f.answered===null?'—':pct(f.answered,count)])));
    }
  }else{
    const texts=result.stats.filter(q=>q.kind==='text'||q.kind==='date');
    if(texts.length)parts.push(heading('Cobertura de campos de texto y fecha'),
      table([5660,1900,1800],['Campo','Con respuesta','Cobertura'],texts.map(q=>[q.label,q.answered,pct(q.answered,count)])));
  }
  parts.push(heading('Control de la base'),
    table([1860,1700,1700,2000,2100],['Recibidas','Pruebas','Repetidas','Fuera del filtro','Consideradas'],
      [[base.received,base.excluded,base.duplicates,result.outside,count]]),
    p('Se excluyen las pruebas y se conserva el último envío por clave de hogar. Cada envío sin clave cuenta por separado.','Note'),
    p('Período observado · '+period+'     Sin fecha válida · '+result.undated,'Note'),
    p((base.applicationDate?'Se usa la fecha de aplicación y, cuando falta o es inválida, la fecha de envío.':'Se usa la fecha de envío.')
      +' Las fechas de envío corresponden a la hora de Bogotá.','Note'));
  if(base.checks.length)parts.push(p('Respuestas con alertas de consistencia · '+result.inconsistent+' de '+count
    +'. Se mantienen en el análisis y se cuentan una sola vez.','Note'));
  return parts.join('');
}

export function buildSurveyReport(base:Prepared,result:SurveyAnalysis,generatedAt:Date,organization?:string):Uint8Array{
  return wordDocument({module:'Encuestas y sondeos',organization:organization||'',demo:false,now:generatedAt},
    writer=>surveyReportBody(base,result,generatedAt,writer,organization));
}
