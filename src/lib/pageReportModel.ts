import type {Prepared,SurveyAnalysis} from './surveyAnalytics';

export type ReportAction='word'|'excel'|'print';
export type ReportCell=string|number|null;
export type ReportTable={title:string;columns:string[];rows:ReportCell[][]};
export type ReportChart={title:string;points:[string,number][]};
export type PageReport={
  title:string;
  organization?:string;
  demo?:boolean;
  filters?:string[];
  note?:string;
  metrics?:{label:string;value:string|number;detail?:string}[];
  charts?:ReportChart[];
  tables:ReportTable[];
  survey?:{base:Prepared;result:SurveyAnalysis};
};
export type ReportContext={module:string;organization:string;now:Date;demo:boolean};

export const PLATFORM='Astrea Suite Electoral';
export function reportDate(at:Date){
  return at.toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'long',timeStyle:'short'})+' (Bogotá)';
}
export function signature(context:ReportContext){
  return [context.organization,reportDate(context.now),context.demo?'Datos de prueba':''].filter(Boolean).join('   ·   ');
}
export function reportFilename(prefix:string,title:string,count:number|undefined,now:Date){
  const day=now.toLocaleDateString('sv-SE',{timeZone:'America/Bogota'});
  const safe=title.replace(/[^\p{L}\p{N}]+/gu,'-').slice(0,70).replace(/^-|-$/g,'')||'Astrea';
  return [prefix,safe,day,count].filter(v=>v!==undefined).join('-');
}

// Las comparaciones explícitas del módulo tienen prioridad. No mezclar cantidades,
// dinero y porcentajes en una gráfica inferida ni agrupar por nombres de personas.
export function reportCharts(report:PageReport):ReportChart[]{
  const charts:ReportChart[]=[];
  for(const chart of report.charts||[]){
    const points=chart.points.filter(([key,n])=>key&&Number.isFinite(n)&&n>=0);
    if(points.length)charts.push({...chart,points});
  }
  if(!charts.length){
    for(const table of report.tables){
      const col=table.columns.findIndex(c=>/^(estado|tipo|categoría|zona|municipio|departamento|sector|barrio|rol|localidad|origen|modalidad|clase|grupo)$/i.test(c.trim()));
      if(col<0||!table.rows.length)continue;
      const byGroup=new Map<string,number>();
      for(const row of table.rows){
        const key=String(row[col]??'').trim()||'Sin dato';
        byGroup.set(key,(byGroup.get(key)||0)+1);
      }
      if(byGroup.size>1){
        charts.push({title:table.title+' · Registros por '+table.columns[col].toLocaleLowerCase('es'),points:[...byGroup]});
        break;
      }
    }
  }
  return charts.map(({title,points})=>points.length<=10?{title,points}:{
    title:title+' · 10 valores más altos',points:points.slice().sort((a,b)=>b[1]-a[1]).slice(0,10)
  });
}

// El Excel conserva las columnas originales. En papel se repite la primera columna
// al dividir tablas anchas para que se pueda seguir una fila entre bloques.
export function paperTables(table:ReportTable):ReportTable[]{
  if(table.columns.length<=6)return [table];
  const blocks:ReportTable[]=[];
  for(let start=1;start<table.columns.length;start+=5){
    const select=<T,>(values:T[])=>[values[0],...values.slice(start,start+5)];
    blocks.push({title:table.title+' · '+(blocks.length+1)+' de '+Math.ceil((table.columns.length-1)/5),
      columns:select(table.columns),rows:table.rows.map(select)});
  }
  return blocks;
}
export function reportWidths(head:string[],rows:string[][]){
  const weights=head.map((label,i)=>Math.min(36,Math.max(10,label.length+1,...rows.slice(0,75).map(r=>r[i]?.length||0))));
  const sum=weights.reduce((a,b)=>a+b,0);
  const widths=weights.map(n=>Math.round(9360*n/sum));
  widths[0]+=9360-widths.reduce((a,b)=>a+b,0);
  return widths;
}
