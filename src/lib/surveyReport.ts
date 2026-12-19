import {zipSync} from 'fflate';
import {createReportCharts, escapeText, rel, relationships, xml, type ChartPoint} from './surveyReportCharts';
import {
  CHANNELS, displayLabel, formatNumber as num, percent, positive, ratio,
  type Prepared, type SurveyAnalysis,
} from './surveyAnalytics';

// WordprocessingML. Solo se interpolan datos de la encuesta en nodos de texto.
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const run = (s:string|number, props='') => '<w:r>'+props+'<w:t xml:space="preserve">'+escapeText(s)+'</w:t></w:r>';
const p = (s:string, style='Normal',keepNext=false) => '<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'
  +(keepNext?'<w:keepNext/>':'')+'</w:pPr>'+run(s)+'</w:p>';
const heading = (s:string) => p(s,'Heading1');
const pct = (n:number,total:number) => percent(ratio(n,total)).replace(/\s+%/,'\u00a0%');
const day = (iso:string) => iso.split('-').reverse().join('/');

function style(id:string,name:string,size:number,color:string,before:number,after:number,headingLevel?:number){
  const title=headingLevel!==undefined;
  return '<w:style w:type="paragraph" w:styleId="'+id+'"'+(id==='Normal'?' w:default="1"':'')+'>'
    +'<w:name w:val="'+name+'"/>'+(id!=='Normal'?'<w:basedOn w:val="Normal"/>':'')+'<w:qFormat/><w:pPr>'
    +(title?'<w:keepNext/><w:keepLines/>':'')+'<w:spacing w:before="'+before+'" w:after="'+after+'" w:line="260" w:lineRule="auto"/>'
    +(title&&id!=='Title'?'<w:outlineLvl w:val="'+headingLevel+'"/>':'')+'</w:pPr>'
    +'<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>'+(title?'<w:b/>':'')
    +'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/><w:lang w:val="es-CO"/></w:rPr></w:style>';
}
const styles='<w:styles xmlns:w="'+word+'">'
  +style('Normal','Normal',24,'1C324A',0,110)+style('Title','Title',38,'113F70',0,80,-1)
  +style('Heading1','heading 1',30,'124F86',210,90,0)+style('Heading2','heading 2',23,'174671',160,80,1)
  +style('Note','Nota',21,'415A73',80,90)+style('Cell','Celda',20,'1C324A',0,0)+'</w:styles>';

const borders=['top','left','bottom','right','insideH','insideV'].map(edge=>{
  const inside=edge.startsWith('inside');
  return '<w:'+edge+' w:val="single" w:sz="'+(inside?6:8)+'" w:space="0" w:color="'+(inside?'91AAC1':'50779A')+'"/>';
}).join('');

// Ancho útil de una página carta con márgenes de 2,54 cm, en veinteavos de punto.
function table(widths:number[],head:string[],rows:(number|string)[][]){
  const grid=widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('');
  const margins=['top','left','bottom','right'].map(edge=>'<w:'+edge+' w:w="65" w:type="dxa"/>').join('');
  const body=[head,...rows].map((row,i)=>{
    const fill=i===0?'174F83':i%2?'EAF2FA':'F7FAFD';
    const keepNext=i===0||(rows.length<=8&&i<rows.length&&row.every(v=>String(v).length<=100));
    const cells=row.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:w="'+widths[j]+'" w:type="dxa"/>'
      +'<w:shd w:val="clear" w:fill="'+fill+'"/><w:vAlign w:val="center"/></w:tcPr>'
      +'<w:p><w:pPr><w:pStyle w:val="Cell"/>'+(keepNext?'<w:keepNext/>':'')
      +'<w:jc w:val="'+(j?'right':'left')+'"/></w:pPr>'
      +run(v,i?'':'<w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>')+'</w:p></w:tc>').join('');
    return '<w:tr><w:trPr><w:cantSplit/>'+(i===0?'<w:tblHeader/>':'')+'</w:trPr>'+cells+'</w:tr>';
  }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblLayout w:type="fixed"/>'
    +'<w:tblCellMar>'+margins+'</w:tblCellMar></w:tblPr><w:tblGrid>'+grid+'</w:tblGrid>'+body+'</w:tbl>';
}

function reportBody(base:Prepared,result:SurveyAnalysis,generatedAt:Date,charts:ReturnType<typeof createReportCharts>,organization?:string){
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
  const texts=result.stats.filter(q=>q.kind==='text'||q.kind==='date');
  if(texts.length)parts.push(heading('Cobertura de campos de texto y fecha'),
    table([5660,1900,1800],['Campo','Con respuesta','Cobertura'],texts.map(q=>[q.label,q.answered,pct(q.answered,count)])));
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
  const charts=createReportCharts();
  const body=reportBody(base,result,generatedAt,charts,organization);
  return zipSync({
    ...charts.parts,
    '[Content_Types].xml':xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      +'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      +'<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>'
      +charts.types.join('')
      +['document','styles','footer'].map(part=>'<Override PartName="/word/'+part+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'
        +(part==='document'?'document.main':part)+'+xml"/>').join('')+'</Types>'),
    '_rels/.rels':relationships([['rId1','officeDocument','word/document.xml']]),
    'word/_rels/document.xml.rels':relationships([['rId1','styles','styles.xml'],['rId2','footer','footer.xml'],...charts.links]),
    'word/styles.xml':xml(styles),
    'word/footer.xml':xml('<w:ftr xmlns:w="'+word+'"><w:p><w:pPr><w:pStyle w:val="Note"/><w:jc w:val="right"/></w:pPr>'
      +run('Astrea   /   Encuestas y sondeos      •      Página ')+'<w:fldSimple w:instr="PAGE"/>'+run(' de ')+'<w:fldSimple w:instr="NUMPAGES"/></w:p></w:ftr>'),
    'word/document.xml':xml('<w:document xmlns:w="'+word+'" xmlns:r="'+rel+'"><w:body>'+body
      +'<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/>'
      +'<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="720" w:gutter="0"/>'
      +'</w:sectPr></w:body></w:document>'),
  });
}
