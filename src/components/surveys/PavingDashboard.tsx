import React,{useEffect,useRef,useState} from 'react';
import {ClipboardCheck,House,MapPin,RefreshCw,Store,Users} from 'lucide-react';
import {pavingReport} from '../../lib/koboApi';
import {formatNumber as num,percent,ratio} from '../../lib/surveyAnalytics';
import {pavingQuestions, type PavingSummary} from '../../server/pavingSummary';
import {usePageReport,type PageReport} from '../PageReports';
import './survey-dashboard.css';

type Props={tenantId:string;organization:string};
type Reading=Awaited<ReturnType<typeof pavingReport>>;
type Question=PavingSummary['questions'][number];
const title='Encuesta previa a la pavimentación · Astrea, Cesar';
const interval=15*60*1000;
const dateLabel=(iso:string)=>new Date(iso).toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'});
const pct=(part:number,base:number)=>percent(ratio(part,base));
const width=(part:number,base:number)=>100*(ratio(part,base)??0)+'%';
const limited='El detalle de respuestas y población se mostrará a partir de cinco hogares únicos.';
const scope='Los resultados describen a los hogares encuestados. Los locales independientes se cuentan por separado.';
const multiple='Cada hogar pudo elegir varias opciones. Los porcentajes pueden sumar más del 100 %.';

function indicators(s:PavingSummary,gps:boolean,local=false){
  const items=[
    {label:'Envíos recibidos',value:s.received,detail:local?'En el archivo':'Total en Kobo',icon:ClipboardCheck},
    {label:'Hogares únicos',value:s.households,detail:'Entrevistas de campo',icon:House},
    {label:'Locales únicos',value:s.shops,detail:'Sin residentes',icon:Store},
  ];
  if(s.households>=5){
    if(s.validHouseholds)items.push({label:'Personas registradas',value:s.population,icon:Users,
      detail:'Hogares con conteo válido · '+num(s.validHouseholds)});
    if(gps||s.withGps)items.push({label:'Hogares con GPS',value:s.withGps,icon:MapPin,
      detail:pct(s.withGps,s.households)+' con dato de precisión'});
  }
  return items;
}

function report(data:Reading,organization:string,q?:Question):PageReport{
  const s=data.summary;
  const out:PageReport & Required<Pick<PageReport,'charts'>>={
    title,organization,demo:false,
    note:(data.local?'Exportación de Kobo leída en el dispositivo · ':'KoboToolbox · ')+dateLabel(data.asOf)+' (Bogotá). '+scope+' '+(s.households<5?limited:q?.multiple?multiple:''),
    metrics:indicators(s,data.gps,data.local).map(({label,value,detail})=>({label,value,detail})),
    charts:[],tables:[{title:'Control de envíos',columns:['Motivo de exclusión','Envíos'],
      rows:[['Pruebas',s.pilots],['Repeticiones',s.duplicates],['Otros descartes',s.discarded]]}],
  };
  if(s.households<5)return out;
  if(q){
    out.filters=[q.label];
    if(q.base){
      out.charts.push({title:'Hogares por respuesta',points:q.options.map(o=>[o.label,o.count])});
      out.tables.push({title:'Respuestas por opción',columns:['Opción','Hogares','Base válida','Porcentaje (%)'],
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
    <h2>Personas por edad y sexo</h2>
    {!s.validHouseholds?<p>Aún no hay hogares con un conteo de población válido.</p>:<>
      <p>{num(s.population)} personas · Hogares con conteo válido {num(s.validHouseholds)} de {num(s.households)}</p>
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
          <h2>Resultados por pregunta</h2>
          {q?<><label className="grid min-w-0 mt-2">Pregunta
            <select className="compact-input w-full min-w-0" value={q.label} onChange={e=>setChosen(e.target.value)}>
              {s.questions.map(item=><option key={item.label} value={item.label}>{item.label}</option>)}
            </select>
          </label>
          <div aria-live="polite">
            <h3>{q.label}</h3>
            {!q.base?<p>Aún no hay respuestas válidas a esta pregunta.</p>:<>
              <p>Hogares que respondieron · {num(q.base)} de {num(s.households)}</p>
              <ul className="survey-bars">{q.options.map(o=><li key={o.label}>
                <div className="survey-line"><span>{o.label}</span><strong>{num(o.count)} · {pct(o.count,q.base)}</strong></div>
                <div className="manager-bar-track" aria-hidden><span style={{width:width(o.count,q.base),background:'#22d3ee'}}/></div>
              </li>)}</ul>
              {q.multiple&&<p>{multiple}</p>}
            </>}
          </div></>:<p>Aún no hay preguntas con resultados.</p>}
        </section>
        <Population summary={s}/>
      </div>
      <p>{scope} En <strong>Informes</strong> puede descargar o imprimir el resumen con la pregunta seleccionada.</p>
    </>}
  </>;
}

// El cambio de organización descarta los datos, la selección y cualquier consulta pendiente.
export function PavingDashboard(props:Props){
  return <React.Fragment key={props.tenantId}><Dashboard {...props}/></React.Fragment>;
}

function Questionnaire(){
  return <details className="compact-disclosure">
    <summary>Ver cuestionario · 22 preguntas cerradas y una abierta</summary>
    <div className="grid gap-3 py-3 text-sm">
      <p>La entrevista es voluntaria. La visita se identifica por tramo, localidad y código del predio.
        El conteo de personas por edad y sexo se realiza en los hogares que aceptan informarlo.</p>
      {pavingQuestions.map(item=><details className="rounded-lg border border-slate-700 p-2" key={item.label}>
        <summary className="cursor-pointer">{item.label}</summary>
        <p className="py-1 text-xs text-cyan-300">{item.multiple?'Selección múltiple':'Una respuesta'}</p>
        <ul className="list-disc pl-5">{item.options.map(o=><li key={o}>{o}</li>)}</ul>
      </details>)}
      <p>13. ¿Qué inquietud o sugerencia quiere compartir antes del inicio de los trabajos?</p>
      <p>Las respuestas abiertas y las coordenadas quedan reservadas al equipo de obra.</p>
    </div>
  </details>;
}

function Dashboard({tenantId,organization}:Props){
  const [data,setData]=useState<Reading|null>(null);
  const [error,setError]=useState('');
  const [loading,setLoading]=useState(true);
  const refresh=useRef<(version?:string)=>void>(()=>{});
  const localRef=useRef(false);
  const [fileError,setFileError]=useState('');
  async function openFile(file:File){
    if(loading)return;
    localRef.current=true;setLoading(true);setFileError('');
    try{
      const {readPavingFile}=await import('../../lib/pavingFile');
      setData(await readPavingFile(file));setError('');
    }catch(err){
      localRef.current=!!data?.local;
      setFileError(err instanceof Error?err.message:'No se pudo leer la exportación.');
    }finally{setLoading(false);}
  }
  useEffect(()=>{
    let live=true,busy=false,last=-Infinity,timer:number;
    const read=async(version?:string)=>{
      if(!live||busy)return;
      window.clearTimeout(timer);
      busy=true;localRef.current=false;setLoading(true);setError('');setFileError('');
      try{
        const reply=await pavingReport(tenantId,version);
        if(!reply?.summary||!Number.isFinite(Date.parse(reply.asOf)))throw new Error('Kobo no devolvió un resumen válido.');
        if(live)setData(reply);
      }catch(e){
        if(live){setData(null);setError(e instanceof Error&&e.message?e.message:'No fue posible consultar la encuesta en Kobo.');}
      }finally{
        busy=false;last=Date.now();
        if(live){setLoading(false);timer=window.setTimeout(check,interval);}
      }
    };
    const check=()=>{if(!localRef.current&&!document.hidden&&Date.now()-last>=interval)void read();};
    refresh.current=read;
    queueMicrotask(check);
    document.addEventListener('visibilitychange',check);
    return ()=>{live=false;window.clearTimeout(timer);document.removeEventListener('visibilitychange',check);};
  },[tenantId]);
  return <div className="module-view survey-view">
    <div className="module-heading flex-wrap">
      <div className="min-w-0"><strong className="survey-org">{organization}</strong><h2>{title}</h2>
        <p className="text-sm text-slate-400" role="status">{data?(data.local?'Exportación leída · ':'KoboToolbox · ')+dateLabel(data.asOf)+' (Bogotá)':'KoboToolbox'}
          {loading?' · Procesando…':data?.local?' · Solo en este dispositivo':data?' · Actualización cada 15 minutos':''}</p>
      </div>
      <button type="button" className="compact-button" disabled={loading} onClick={()=>refresh.current()}>
        <RefreshCw size={16} aria-hidden/>{loading?'Procesando…':data?.local?'Volver a Kobo':error?'Reintentar':'Actualizar'}
      </button>
    </div>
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
          if(window.confirm('¿Agregar el GPS opcional después del código de predio y volver a publicar la encuesta previa en Kobo?'))refresh.current(data.updateVersion);
        }}><MapPin size={16} aria-hidden/>Activar GPS en Kobo</button>}
      </>}
      <React.Fragment key={data.local?'file':'kobo'}><Results data={data} organization={organization}/></React.Fragment>
    </div>}
  </div>;
}
