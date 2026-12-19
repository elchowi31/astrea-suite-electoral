import {utils,writeFile} from 'xlsx';
import {paperTables,PLATFORM,reportCharts,reportFilename,reportWidths,signature,
  type PageReport,type ReportAction,type ReportCell,type ReportContext} from './pageReportModel';
import {wordDocument,type ReportWriter} from './reportDocument';
import {escapeText} from './surveyReportCharts';
import {surveyReportBody} from './surveyReport';
import {databaseSheets,surveySheets} from './surveyExport';

const display=(v:ReportCell)=>v==null?'—':typeof v==='number'
  ?Number.isFinite(v)?v.toLocaleString('es-CO',{maximumFractionDigits:4}):'—':v;
const filterText=(data:PageReport)=>data.filters?.filter(Boolean).join('   ·   ')||'';
function compose(data:PageReport,context:ReportContext,writer:ReportWriter){
  if(data.survey)return surveyReportBody(data.survey.base,data.survey.result,context.now,writer,context.organization);
  const {p,table,draw}=writer;
  const parts=[p('Informe gerencial','Title'),p(data.title,'Heading1'),p(signature(context),'Note')];
  const filters=filterText(data);
  if(filters)parts.push(p('Filtros aplicados · '+filters,'Note'));
  if(data.note)parts.push(p(data.note,'Note'));
  if(data.metrics?.length){
    const detail=data.metrics.some(m=>m.detail);
    parts.push(p('Indicadores principales','Heading2'),
      table(detail?[3500,2300,3560]:[5600,3760],detail?['Indicador','Valor','Detalle']:['Indicador','Valor'],
        data.metrics.map(m=>[m.label,display(m.value),...(detail?[m.detail||'']:[])])));
  }
  for(const c of reportCharts(data))parts.push(p(c.title,'Heading2'),draw('measure',c.title,c.points));
  for(const t of data.tables){
    if(!t.columns.length||!t.rows.length)continue;
    for(const block of paperTables(t)){
      const rows=block.rows.map(row=>block.columns.map((_,i)=>display(row[i])));
      parts.push(p(block.title,'Heading2'),table(reportWidths(block.columns,rows),block.columns,rows));
    }
  }
  return parts.join('');
}

export const pageWord=(data:PageReport,context:ReportContext)=>
  wordDocument(context,writer=>compose(data,context,writer));

const printable:ReportWriter={
  p(text,style){
    const tag=style==='Title'?'h1':style==='Heading1'?'h2':style==='Heading2'?'h3':'p';
    return '<'+tag+(style==='Note'?' class="Note"':'')+'>'+escapeText(text)+'</'+tag+'>';
  },
  table(widths,head,rows){
    const grid=widths.map(w=>'<col style="width:'+w/93.6+'%">').join('');
    const header=head.map(title=>'<th scope="col">'+escapeText(title)+'</th>').join('');
    const body=rows.map(row=>'<tr>'+row.map(v=>'<td>'+escapeText(v)+'</td>').join('')+'</tr>').join('');
    return '<table><colgroup>'+grid+'</colgroup><thead><tr>'+header+'</tr></thead><tbody>'+body+'</tbody></table>';
  },
  draw(kind,title,points){
    const max=kind==='means'?5:Math.max(1,...points.map(p=>p[1]));
    return '<figure aria-label="'+escapeText(title)+'">'+points.map(([label,n])=>'<div><span>'+escapeText(label)
      +'</span><i style="width:'+Math.max(0,100*n/max)+'%"></i><b>'+escapeText(display(n))+'</b></div>').join('')+'</figure>';
  },
};
export function printMarkup(data:PageReport,context:ReportContext){
  return compose(data,context,printable)+'<footer><b>'+PLATFORM+'</b>'+escapeText(signature(context))+'</footer>';
}

function printReport(data:PageReport,context:ReportContext){
  // Solo el informe se muestra en el medio impreso. Ningún menú, diálogo o formulario de la aplicación.
  const report=document.createElement('article');
  report.id='astrea-print-report';
  report.innerHTML=printMarkup(data,context);
  const cleanup=()=>{
    window.removeEventListener('afterprint',cleanup);
    report.remove();
    document.body.classList.remove('astrea-printing');
  };
  document.body.append(report);
  document.body.classList.add('astrea-printing');
  window.addEventListener('afterprint',cleanup,{once:true});
  try{window.print();}finally{cleanup();}
}

export function pageWorkbook(data:PageReport,context:ReportContext,aggregate=false){
  const book=utils.book_new();
  book.Props={Author:PLATFORM,Title:data.title,CreatedDate:context.now};
  const names=new Set<string>();
  function append(name:string,rows:ReportCell[][]){
    const base=name.replace(/[\\/?*:\[\]]/g,' ').replace(/^'+|'+$/g,'').trim().slice(0,28)||'Datos';
    let label=base;
    for(let i=2;names.has(label.toLowerCase());i++)label=base.slice(0,26)+' '+i;
    names.add(label.toLowerCase());
    // Los campos de texto se escriben como cadenas, nunca como fórmulas o hipervínculos.
    const sheet=utils.aoa_to_sheet(rows.map(row=>row.map(v=>{
      if(typeof v==='number')return Number.isFinite(v)?v:null;
      return v==null?null:String(v);
    })));
    sheet['!cols']=rows[0].map((_,i)=>({wch:rows.reduce((n,row)=>Math.min(75,Math.max(n,String(row[i]??'').length+4)),13)}));
    if(sheet['!ref']&&rows.length>1)sheet['!autofilter']={ref:sheet['!ref']};
    utils.book_append_sheet(book,sheet,label);
  }
  if(data.survey){
    const {base,result}=data.survey;
    const sheets=aggregate?surveySheets(base,result):databaseSheets(base,result,context.organization);
    for(const sheet of sheets)append(sheet.name,sheet.rows);
  }else{
    const summary:ReportCell[][]=[['Indicador','Valor','Detalle']];
    for(const m of data.metrics||[])summary.push([m.label,m.value,m.detail||'']);
    for(const t of data.tables)summary.push(['Filas · '+t.title,t.rows.length,'']);
    if(data.note)summary.push(['Alcance',data.note,'']);
    append('Resumen',summary);
    for(const t of data.tables)if(t.columns.length)append(t.title,[t.columns,...t.rows]);
    if(data.charts?.length)append('Gráficas',[['Serie','Categoría','Valor'],...data.charts.flatMap(c=>c.points.map(([k,v])=>[c.title,k,v]))]);
  }
  append('Firma de la plataforma',[
    ['Generado por',PLATFORM],['Organización',context.organization],['Sección',context.module],['Informe',data.title],
    ['Emisión',signature(context)],['Filtros',data.survey?.result.reportFilters.join(' · ')||filterText(data)||'Sin filtros adicionales'],
  ]);
  return book;
}

export function runPageReport(action:ReportAction,data:PageReport,context:ReportContext,aggregate=false){
  if(action==='print')return printReport(data,context);
  const name=reportFilename(action==='word'?'Informe-gerencial':aggregate?'Resultados-agregados':'Base-de-datos',
    (context.demo?'Prueba-':'')+data.title,data.survey?.result.count,context.now);
  if(action==='excel'){
    writeFile(pageWorkbook(data,context,aggregate),name+'.xlsx',{compression:true});
    return;
  }
  const blob=new Blob([new Uint8Array(pageWord(data,context))],{type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name+'.docx';
  document.body.append(link);
  try{link.click();}finally{link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),30000);}
}
