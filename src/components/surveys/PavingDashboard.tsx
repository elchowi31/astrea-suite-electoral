import React,{useState} from 'react';
import {ClipboardCheck,House,MapPin,RefreshCw,Store,Users} from 'lucide-react';
import {usePavingLive,type PavingReport} from './usePavingLive';
import {formatNumber as num,percent,ratio} from '../../lib/surveyAnalytics';
import {pavingQuestions, type PavingSummary} from '../../server/pavingSummary';
import {usePageReport,type PageReport} from '../PageReports';
import './survey-dashboard.css';

type Props={tenantId:string;organization:string;onMap?:()=>void};
type Reading=PavingReport;
type Question=PavingSummary['questions'][number];
const title='Encuesta previa a la pavimentación · Astrea, Cesar';
const dateLabel=(iso:string)=>new Date(iso).toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
const pct=(part:number,base:number)=>percent(ratio(part,base));
const width=(part:number,base:number)=>100*(ratio(part,base)??0)+'%';
const limited='El detalle de respuestas y población se mostrará a partir de cinco registros válidos.';
const fewNew='El detalle por pregunta se mostrará al reunir cinco registros válidos del formulario actual.';
const multiple='Se podían elegir varias opciones. Los porcentajes pueden sumar más del 100 %.';
const scope=(s:PavingSummary)=>{
  if(!s.received)return '';
  if(!s.paperRecords)return 'Los resultados corresponden a la versión anterior. Los locales independientes se cuentan por separado.';
  if(s.paperRecords===s.households)return 'Cada envío válido de la encuesta actual cuenta como un registro.';
  return 'Las respuestas por pregunta corresponden a la versión actual. El total de registros y la población incluyen los hogares de la versión anterior.';
};

function indicators(s:PavingSummary,gps:boolean,local=false){
  const items=[
    {label:'Envíos recibidos',value:s.received,detail:local?'En el archivo':'Total en Kobo',icon:ClipboardCheck},
    {label:'Registros válidos',value:s.households,detail:'Entrevistas de campo',icon:House},
  ];
  if(s.shops)items.push({label:'Locales únicos',value:s.shops,detail:'Sin residentes',icon:Store});
  if(s.households>=5){
    if(s.validHouseholds)items.push({label:'Personas registradas',value:s.population,icon:Users,
      detail:'Registros con conteo válido · '+num(s.validHouseholds)});
  }
  if((gps||s.withGps)&&(s.paperRecords||s.households>=5))items.push({
    label:'Registros con GPS',value:s.withGps,icon:MapPin,
    detail:pct(s.withGps,s.households)+' de '+num(s.households)+' registros válidos',
  });
  return items;
}

function report(data:Reading,organization:string,q?:Question):PageReport{
  const s=data.summary;
  const out:PageReport & Required<Pick<PageReport,'charts'>>={
    title,organization,demo:false,
    note:(data.local?'Exportación de Kobo leída en el dispositivo · ':'KoboToolbox · ')+dateLabel(data.asOf)+' (Bogotá). '+scope(s)+' '+(s.households<5?limited:(s.paperRecords??s.households)<5?fewNew:q?.multiple?multiple:''),
    metrics:indicators(s,data.gps,data.local).map(({label,value,detail})=>({label,value,detail})),
    charts:[],tables:[{title:'Control de envíos',columns:['Motivo de exclusión','Envíos'],
      rows:[['Pruebas',s.pilots],['Repeticiones',s.duplicates],['Otros descartes',s.discarded]]}],
  };
  if(s.households<5)return out;
  if(q){
    out.filters=[q.label];
    if(q.base){
      out.charts.push({title:'Registros por respuesta',points:q.options.map(o=>[o.label,o.count])});
      out.tables.push({title:'Respuestas por opción',columns:['Opción','Registros','Base válida','Porcentaje (%)'],
        rows:q.options.map(o=>[o.label,o.count,q.base,Math.round(o.count*1000/q.base)/10])});
    }else out.note+=' La pregunta seleccionada aún no tiene respuestas válidas.';
  }
  if(s.validHouseholds&&s.groups.length){
    out.charts.push({title:'Personas por edad',points:s.groups.map(g=>[g.label,g.men+g.women])});
    out.tables.push({title:'Personas por edad y sexo',columns:['Edad','Hombres','Mujeres','Total'],
      rows:s.groups.map(g=>[g.label,g.men,g.women,g.men+g.women])});
  }
  return out;
}

function Population({summary:s}:{summary:PavingSummary}){
  const max=Math.max(...s.groups.map(g=>g.men+g.women),1);
  return <section className="manager-panel" aria-label="Personas por edad y sexo">
    <h2>{s.paperRecords?'7. Población beneficiaria por edad y sexo':'Personas por edad y sexo'}</h2>
    {!s.validHouseholds?<p>Aún no hay registros con un conteo de población válido.</p>:<>
      <p>{num(s.population)} personas · Registros con conteo válido {num(s.validHouseholds)} de {num(s.households)}</p>
      <ul className="survey-bars">{s.groups.map(g=><li key={g.label}>
        <div className="survey-line"><strong>{g.label}</strong><strong>{num(g.men+g.women)}</strong></div>
        <div className="manager-bar-track" aria-hidden>
          <span style={{width:width(g.men,max),background:'#22d3ee'}}/>
          <span style={{width:width(g.women,max),background:'#a78bfa'}}/>
        </div>
        <p className="mt-1 flex flex-wrap gap-x-4">
          <span className="text-cyan-300">Hombres {num(g.men)}</span>
          <span className="text-violet-300">Mujeres {num(g.women)}</span>
        </p>
      </li>)}</ul>
    </>}
  </section>;
}

function Results({data,organization}:{data:Reading;organization:string}){
  const [chosen,setChosen]=useState('');
  const s=data.summary;
  const questionBase=s.paperRecords??s.households;
  const q=s.questions.find(item=>item.label===chosen)??s.questions.find(item=>item.base>0)??s.questions[0];
  usePageReport(()=>report(data,organization,q),true,20);
  return <>
    <section className="manager-kpis" aria-label="Avance de la encuesta">
      {indicators(s,data.gps,data.local).map(({label,value,detail,icon:Icon})=><div className="manager-kpi" key={label}>
        <span className="manager-kpi-title">{label}<Icon size={17} color="#67e8f9" aria-hidden/></span>
        <strong className="manager-kpi-value">{num(value)}</strong><span className="survey-detail">{detail}</span>
      </div>)}
    </section>
    <div className="survey-line survey-method">
      <span>Envíos excluidos · Pruebas {num(s.pilots)} · Repeticiones {num(s.duplicates)} · Otros descartes {num(s.discarded)}</span>
    </div>
    {s.households<5?<p className="manager-notice">{!s.received&&'Kobo aún no ha recibido envíos. '}{limited}</p>:<>
      <div className="survey-grid">
        <section className="manager-panel" aria-label="Resultados por pregunta">
          <h2>{s.paperRecords?'Resultados por pregunta':'Resultados de la versión anterior'}</h2>
          {q?<><label className="grid min-w-0 mt-2">Pregunta
            <select className="compact-input w-full min-w-0" value={q.label} onChange={e=>setChosen(e.target.value)}>
              {s.questions.map(item=><option key={item.label} value={item.label}>{item.label}</option>)}
            </select>
          </label>
          {!!s.paperRecords&&<p>La pregunta 7 se muestra en el gráfico de población.</p>}
          <div aria-live="polite">
            <h3>{q.label}</h3>
            {!q.base?<p>Aún no hay respuestas válidas a esta pregunta.</p>:<>
              <p>Base de cálculo · {num(q.base)} de {num(questionBase)} registros</p>
              <ul className="survey-bars">{q.options.map(o=><li key={o.label}>
                <div className="survey-line"><span>{o.label}</span><strong>{num(o.count)} · {pct(o.count,q.base)}</strong></div>
                <div className="manager-bar-track" aria-hidden><span style={{width:width(o.count,q.base),background:'#22d3ee'}}/></div>
              </li>)}</ul>
              {q.multiple&&<p>{multiple}</p>}
            </>}
          </div></>:<p>{questionBase<5?fewNew:'Aún no hay preguntas con resultados.'}</p>}
        </section>
        <Population summary={s}/>
      </div>
      <p>{scope(s)} En <strong>Informes</strong> puede descargar o imprimir el resumen con la pregunta seleccionada.</p>
    </>}
  </>;
}

// El cambio de organización descarta los datos, la selección y cualquier consulta pendiente.
export function PavingDashboard(props:Props){
  return <React.Fragment key={props.tenantId}><Dashboard {...props}/></React.Fragment>;
}

function Questionnaire(){
  const heading=pavingQuestions.filter(item=>!/^\d+\./.test(item.label));
  const numbered=pavingQuestions.filter(item=>/^\d+\./.test(item.label));
  const renderField=(item:typeof pavingQuestions[number])=><details className="rounded-lg border border-slate-700 p-2" key={item.label}>
    <summary className="cursor-pointer">{item.label}</summary>
    <p className="py-1 text-xs text-cyan-300">{item.kind==='population'?'Cantidad de hombres y mujeres por rango de edad':
      item.kind==='text'?'Respuesta abierta':item.multiple?'Selección múltiple':'Una respuesta'}</p>
    {!!item.options.length&&<ul className="list-disc pl-5">{item.options.map(o=><li key={o}>{o}</li>)}</ul>}
  </details>;
  return <details className="compact-disclosure">
    <summary>Ver cuestionario · {numbered.length} preguntas</summary>
    <div className="grid gap-3 py-3 text-sm">
      <h3>Datos del predio y del encuestado</h3>
      <p>Barrio, encuestador, fecha, número de encuesta, nombre completo, teléfono, dirección y cédula.
        La ubicación GPS es opcional y se registra junto a la dirección con autorización.</p>
      {heading.map(renderField)}
      <h3>Preguntas de la encuesta</h3>
      {numbered.map(renderField)}
      <p>Firma del encuestado al final del formulario.</p>
      <p>Los datos personales y las respuestas abiertas se guardan en Kobo. El tablero muestra cifras agregadas y cobertura geográfica aproximada.</p>
    </div>
  </details>;
}

function Dashboard({tenantId,organization,onMap}:Props){
  const [local,setLocal]=useState<Reading|null>(null);
  const [opening,setOpening]=useState(false);
  const [fileError,setFileError]=useState('');
  const live=usePavingLive(tenantId,!local);
  const loading=opening||live.loading,error=live.error,data=local||live.report;
  function refresh(version?:string){
    setFileError('');
    if(local)setLocal(null);
    else live.refresh(version);
  }
  async function openFile(file:File){
    if(loading)return;
    setOpening(true);setFileError('');
    try{
      const {readPavingFile}=await import('../../lib/pavingFile');
      setLocal(await readPavingFile(file));
    }catch(err){
      setFileError(err instanceof Error?err.message:'No se pudo leer la exportación.');
    }finally{setOpening(false);}
  }
  return <div className="module-view survey-view">
    <div className="module-heading flex-wrap">
      <div className="min-w-0"><strong className="survey-org">{organization}</strong><h2>{title}</h2>
        <p className="text-sm text-slate-400" role="status">{data?(data.local?'Exportación leída · ':'KoboToolbox · ')+dateLabel(data.asOf)+' (Bogotá)':'KoboToolbox'}
          {loading?' · Procesando…':data?.local?' · Solo en este dispositivo':data?' · Actualización automática':''}</p>
      </div>
      <button type="button" className="compact-button" disabled={loading} onClick={()=>refresh()}>
        <RefreshCw size={16} aria-hidden/>{loading?'Procesando…':data?.local?'Volver a Kobo':error?'Reintentar':'Actualizar'}
      </button>
    </div>
    {!local&&(onMap||data?.collectUrl)&&<div className="flex flex-wrap gap-2">
      {onMap&&<button type="button" className="compact-button" onClick={onMap}>
        <MapPin size={16} aria-hidden/>Ver cobertura en el mapa
      </button>}
      {data?.collectUrl&&<a className="compact-button" href={data.collectUrl} target="_blank" rel="noopener noreferrer">
        <ClipboardCheck size={16} aria-hidden/>Abrir formulario en Kobo
      </a>}
    </div>}
    {error&&<p className="compact-alert" role="alert">{error}</p>}
    <Questionnaire/>
    <details className="compact-disclosure" open={error?true:undefined}>
      <summary>Analizar una exportación de Kobo</summary>
      <p className="py-2 text-sm">Seleccione el archivo de respuestas en Excel o CSV con nombres y valores XML. El análisis se realiza en este dispositivo. El archivo no se envía al servidor y los resultados se descartan al salir.</p>
      <input type="file" accept=".xlsx,.csv" aria-label="Exportación de respuestas de Kobo" className="block w-full min-w-0 text-sm"
        disabled={loading} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value='';if(file)void openFile(file);}}/>
      {fileError&&<p role="alert" className="compact-alert">{fileError}</p>}
    </details>
    {data&&<div className="manager-dashboard survey-dashboard">
      {!data.local&&<>
        {!data.deployed&&<p className="survey-scope">La recolección está inactiva en Kobo. Revise la publicación del formulario.</p>}
        {data.draft?<p>Hay cambios pendientes en Kobo. Revise el borrador antes de actualizar el GPS.</p>:
          data.deployed&&<p>Formulario de Kobo · {data.gps?'Campo GPS disponible':'Sin campo GPS'}</p>}
        {data.updateVersion&&<button type="button" className="compact-button" disabled={loading} onClick={()=>{
          if(window.confirm('¿Agregar el GPS opcional y volver a publicar la encuesta previa en Kobo?'))refresh(data.updateVersion);
        }}><MapPin size={16} aria-hidden/>Activar GPS en Kobo</button>}
      </>}
      <React.Fragment key={data.local?'file':'kobo'}><Results data={data} organization={organization}/></React.Fragment>
    </div>}
  </div>;
}
