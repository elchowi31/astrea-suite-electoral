import React, {useMemo, useState} from 'react';
import {ArrowRight, Calculator, ClipboardCheck, Download, FileSpreadsheet, FileText, Filter, RotateCcw, Star, ThumbsUp, TrendingUp, Users, X, type LucideIcon} from 'lucide-react';
import {downloadSurvey, type SurveyDownload} from '../../lib/surveyExport';
import type {StoredSurvey} from '../../lib/surveyStore';
import type {SurveyResponse} from '../../lib/surveys';
import {
  ALL_SEGMENTS, CHANNELS, analyzeSurvey, calculations, displayLabel, formatNumber, percent, positive,
  prepareSurvey, ratio, score, type Prepared, type Segments, type SurveyAnalysis,
} from '../../lib/surveyAnalytics';
import {SurveyCharts} from './SurveyCharts';
import {SurveyFollowUp} from './SurveyFollowUp';
import {usePageReport} from '../PageReports';
import {SATISFACTION} from '../../lib/surveyFollowUp';
import './survey-dashboard.css';

type DashboardProps = {
  survey: StoredSurvey;
  organization: string;
  responses: SurveyResponse[];
  busy: boolean;
  canFollowUp: boolean;
  canEdit: boolean;
  supervisor: boolean;
  onToggleExcluded: (row: SurveyResponse) => void;
};
type ResultProps = {base: Prepared; result: SurveyAnalysis};

function Filters({base,result,filters,change}: ResultProps & {filters: Segments; change: (next: Segments) => void}) {
  const [field,setField]=useState('');
  const dimension=base.dimensions.find(d=>d.q.name===field) ?? base.dimensions[0];
  const key=dimension?.q.name;
  const chosen=filters.answers[key] || [];
  const active=Object.entries(filters.answers).filter(([,items])=>items.length);
  const overall=result.overall;
  const satisfaction=overall&&(overall.name==='q08_general'||/satisfacci[oó]n general/i.test(overall.label))?overall.name:'';
  const grades=filters.answers[satisfaction]||[];
  const clear=[
    ...(filters.from?[{from:''}]:[]), ...(filters.to?[{to:''}]:[]), ...(filters.source?[{source:'' as const}]:[]),
    ...active.map(([name])=>({answers:{...filters.answers,[name]:[]}})),
  ];
  return <div className="survey-filters">
    <div className="survey-line">
      <strong role="status">{result.count} de {base.kept.length} {base.kept.length===1?'respuesta única':'respuestas únicas'}</strong>
      <button className="manager-link" type="button" disabled={!clear.length} onClick={()=>change(ALL_SEGMENTS)}><RotateCcw size={15}/>Limpiar filtros</button>
    </div>
    {satisfaction&&<div className="survey-grades" role="group" aria-label="Filtrar por satisfacción general">
      <strong>Satisfacción general</strong>
      {SATISFACTION.map(({label,values})=><button type="button" key={label}
        aria-pressed={grades.length===values.length&&values.every(v=>grades.includes(v))}
        onClick={()=>change({...filters,answers:{...filters.answers,[satisfaction]:values}})}>{label}</button>)}
    </div>}
    <details>
      <summary><Filter size={16}/>Segmentar por fecha, origen o respuesta</summary>
      <div className="survey-fields">
        <label>Desde<input className="compact-input" type="date" value={filters.from} onChange={e=>change({...filters,from:e.target.value})}/></label>
        <label>Hasta<input className="compact-input" type="date" value={filters.to} onChange={e=>change({...filters,to:e.target.value})}/></label>
        <label>Origen<select className="compact-input" value={filters.source} onChange={e=>change({...filters,source:e.target.value as Segments['source']})}>
          <option value="">Todos los orígenes</option>{base.channels.map(c=><option key={c} value={c}>{CHANNELS[c]}</option>)}
        </select></label>
        {dimension&&<label>Segmentar por<select className="compact-input" value={key} onChange={e=>setField(e.target.value)}>
          {base.dimensions.map(({q})=><option key={q.name} value={q.name}>{displayLabel(q)}</option>)}
        </select></label>}
      </div>
      {dimension&&<fieldset>
        <legend>{displayLabel(dimension.q)}</legend>
        <div className="survey-options">{dimension.options.map(o=><label key={o.value}>
          <input type="checkbox" checked={chosen.includes(o.value)} onChange={e=>change({...filters,answers:{...filters.answers,
            [key]:e.target.checked?[...chosen,o.value]:chosen.filter(v=>v!==o.value)}})}/>{o.label}
        </label>)}</div>
        <p>Elija una o varias opciones. Cambie de pregunta para combinar filtros. Basta una coincidencia por pregunta.</p>
      </fieldset>}
    </details>
    {!!clear.length&&<div className="survey-tags">{result.descriptions.map((label,i)=>
      <button type="button" key={i} aria-label={'Quitar filtro '+label} onClick={()=>change({...filters,...clear[i]})}>{label}<X size={15}/></button>)}</div>}
    {filters.from && filters.to && filters.to<filters.from && <p className="compact-alert" role="alert">La fecha final debe ser igual o posterior al inicio.</p>}
  </div>;
}

const downloads: {kind:SurveyDownload; label:string; format:string; icon:LucideIcon}[]=[
  {kind:'report',label:'Informe gerencial',format:'Word',icon:FileText},
  {kind:'database',label:'Base de datos',format:'Excel',icon:FileSpreadsheet},
  {kind:'summary',label:'Excel agregado',format:'',icon:Download},
];
function SurveyDownloads({base,result,organization,busy}:ResultProps & Pick<DashboardProps,'organization'|'busy'>){
  const [exporting,setExporting]=useState<SurveyDownload|null>(null);
  const [error,setError]=useState('');
  async function save(kind:SurveyDownload){
    setError('');
    setExporting(kind);
    try { await downloadSurvey(base,result,kind,organization); }
    catch { setError('No se pudo generar el archivo. Vuelva a intentarlo.'); }
    finally { setExporting(null); }
  }
  return <section className="survey-downloads" aria-label="Descargas de la encuesta">
    <div>
      <strong><Download size={16} aria-hidden/>Descargar</strong>
      <p>{formatNumber(result.count)} {result.count===1?'respuesta considerada':'respuestas consideradas'} · Sin datos de contacto ni GPS</p>
    </div>
    <div className="survey-files" role="group" aria-label="Archivos del segmento">
      {downloads.map(({kind,label,format,icon:Icon})=><button key={kind} type="button" className="manager-link"
        disabled={!result.count||busy||!!exporting} onClick={()=>save(kind)} aria-busy={exporting===kind}>
        <Icon size={17} aria-hidden/>{exporting===kind?'Preparando…':label}
        {format&&<span>{format}</span>}
      </button>)}
    </div>
    {error&&<p role="alert" className="compact-alert">{error}</p>}
  </section>;
}

type Card = {title: string; value: string; detail: string; icon: LucideIcon; color: string; formula: string};
function Indicators({base,result}:ResultProps) {
  const [show,setShow]=useState('');
  const {overall:r,population:pop}=result;
  const cards:Card[]=[
    {title:'Consideradas',value:formatNumber(result.count),detail:'Total recibido · '+base.received,icon:ClipboardCheck,color:'#67e8f9',formula:'Respuestas del segmento'},
  ];
  if(r){
    cards.push({title:'Promedio',value:r.answered?formatNumber(r.average)+' / 5':'Sin base',detail:displayLabel(r),icon:Star,color:'#fbbf24',formula:'Promedio · '+r.label},
      {title:'Notas 4 y 5',value:percent(ratio(positive(r),r.answered)),detail:positive(r)+' de '+r.answered+(r.answered===1?' calificación':' calificaciones'),icon:ThumbsUp,color:'#34d399',formula:'Calificaciones de 4 o 5'});
  }
  for(const item of result.indicators)cards.push({title:item.label,value:percent(ratio(item.count,item.choice.answered)),detail:item.count+' de '+item.choice.answered+(item.choice.answered===1?' respuesta':' respuestas'),
    icon:item.name==='q09_impacto'?TrendingUp:ArrowRight,color:item.name==='q09_impacto'?'#60a5fa':'#c4b5fd',formula:item.label});
  if(pop.available)cards.push({title:'Población declarada',value:formatNumber(pop.declared),detail:'Personas en '+pop.households+(pop.households===1?' hogar':' hogares'),icon:Users,color:'#fda4af',formula:'Población declarada'});
  const lines=calculations(base,result);
  const toggle=(key:string)=>setShow(show===key?'':key);
  return <>
    <section className="manager-kpis" aria-label="Indicadores de la encuesta">
      {cards.map(({title,value,detail,icon:Icon,color,formula})=>
        <button type="button" className="manager-kpi" key={title} aria-expanded={show===formula} aria-controls="survey-math" onClick={()=>toggle(formula)}>
          <span className="manager-kpi-title"><span>{title}</span><Icon size={17} color={color}/></span>
          <strong className="manager-kpi-value">{value}</strong><span className="survey-detail">{detail}</span>
        </button>)}
    </section>
    <div className="survey-method">
      <div className="survey-line">
        <span>Recibidas {base.received} · De prueba {base.excluded} · Repetidas {base.duplicates} · Fuera del filtro {result.outside}</span>
        <button type="button" className="manager-link" aria-controls="survey-math" aria-expanded={show==='all'} onClick={()=>toggle('all')}>
          <Calculator size={16}/>{show==='all'?'Ocultar cálculos':'Ver todos los cálculos'}
        </button>
      </div>
      <div id="survey-math" hidden={!show}>
        {lines.filter(l=>show==='all'||l.title===show||(show==='Respuestas del segmento'&&l.title==='Base única')).map(line=>
          <div className="survey-formula" key={line.title}><h3>{line.title}</h3><strong>{line.math}</strong><p>{line.note}</p></div>)}
        {show==='all'&&r&&<div className="survey-formula"><h3>Cálculo por aspecto</h3>
          {result.ratings.map(q=><p key={q.name}><b>{displayLabel(q)}</b> · {q.answered?
            score(q)+' ÷ '+q.answered+' = '+formatNumber(q.average)+' de 5 · '+positive(q)+' ÷ '+q.answered+' × 100 = '+percent(ratio(positive(q),q.answered))+' con nota 4 o 5':'Sin base'}</p>)}
        </div>}
      </div>
      {result.inconsistent>0&&<p className="compact-alert">Respuestas con avisos de consistencia · {result.inconsistent}. Se incluyen en los resultados y se señalan en «Respuestas recibidas».</p>}
    </div>
  </>;
}

const voteColors:Record<string,string>={yes:'#2dd4bf',no:'#fb923c',unclear:'#a5b4fc',blank:'#94a3b8'};

function VoteSummary({vote}:{vote:NonNullable<SurveyAnalysis['vote']>}) {
  const {total,explicit,rows}=vote;
  if(!total)return null;
  return <section id="survey-vote-summary" className="manager-panel survey-vote" aria-labelledby="survey-vote-title" tabIndex={-1}>
    <div className="survey-vote-intro">
      <span className="survey-vote-scope">Total de la encuesta · Sin filtros</span>
      <h2 id="survey-vote-title">Menciones de voto en «Observaciones generales»</h2>
      <p><strong>{formatNumber(explicit)} de {formatNumber(total)}</strong> encuestas únicas contienen un «sí votaría» o «no votaría» explícito.</p>
      <p>El conteo automático deja las dudas y respuestas condicionales en «Sin postura explícita». El apoyo a la continuidad de las obras se mide aparte.</p>
    </div>
    <div>
      <div className="survey-vote-line survey-vote-head" aria-hidden="true">
        <span>Observación</span><span>Casos</span><span>% del total</span>
      </div>
      <ul aria-label={'Distribución sobre '+formatNumber(total)+' encuestas únicas'}>
        {rows.map(row=><li key={row.key} className="survey-vote-line">
          <span>{row.label}</span>
          <strong>{formatNumber(row.count)}<span className="sr-only"> casos</span></strong>
          <b>{percent(ratio(row.count,total))}</b>
          <span className="survey-vote-track" aria-hidden="true">
            <span style={{width:(row.count/total*100)+'%',backgroundColor:voteColors[row.key]}}/>
          </span>
        </li>)}
      </ul>
    </div>
  </section>;
}

function Records({base,result,busy,onToggleExcluded}:ResultProps & Pick<DashboardProps,'busy'|'onToggleExcluded'>) {
  const [limit,setLimit]=useState(25);
  const selected=new Set(result.selected.map(r=>r.id));
  return <details className="manager-panel survey-records">
    <summary>Respuestas recibidas ({base.received})</summary>
    <p>Lista completa por fecha de envío en Bogotá. Marcar una prueba la excluye del análisis sin borrar el registro.</p>
    <ul>{base.records.slice(0,limit).map((row,index)=>{
      const test=base.isTest(row);
      const state=test?'Prueba':!base.keptIds.has(row.id)?'Repetida':selected.has(row.id)?'Considerada':'Fuera del filtro';
      const date=new Date(row.submittedAt);
      return <li className="survey-line" key={row.id}>
        <div><strong>Envío {base.received-index} · {CHANNELS[row.source]} · {state}</strong>
          <p>{+date?date.toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}):'Sin fecha de envío'}
            {base.flagged.has(row.id)&&<span className="text-amber-300"> · Revisar consistencia</span>}</p>
        </div>
        <button className="compact-button" type="button" disabled={busy||row.excluded} onClick={()=>onToggleExcluded(row)}>
          {test?'Volver a contar':'Marcar como prueba'}<span className="sr-only"> envío {base.received-index}</span>
        </button>
      </li>;
    })}</ul>
    {limit<base.received&&<button className="manager-link" type="button" onClick={()=>setLimit(limit+25)}>Ver más envíos</button>}
  </details>;
}

export function SurveyDashboard({survey,organization,responses,busy,onToggleExcluded,canFollowUp,canEdit,supervisor}:DashboardProps){
  const [filters,setFilters]=useState<Segments>(ALL_SEGMENTS);
  const base=useMemo(()=>prepareSurvey(survey.definition,responses,survey.excludedIds),[survey.definition,responses,survey.excludedIds]);
  const result=useMemo(()=>analyzeSurvey(base,filters),[base,filters]);
  usePageReport(()=>result.count&&!busy?{title:survey.title,organization,demo:false,tables:[],survey:{base,result}}:null,true,20);
  if(!base.received)return <p className="manager-notice">Aún no hay respuestas para esta encuesta.</p>;
  return <div className="manager-dashboard survey-dashboard">
    <Filters base={base} result={result} filters={filters} change={setFilters}/>
    <Indicators base={base} result={result}/>
    {result.vote&&<VoteSummary vote={result.vote}/>}
    <SurveyDownloads base={base} result={result} organization={organization} busy={busy}/>
    {canFollowUp&&survey.source==='kobo'&&survey.externalId&&
      ['nombre_encuestado','ubicacion_gps'].every(name=>survey.definition.questions.some(q=>q.name===name))&&
      <SurveyFollowUp survey={survey} base={base} result={result} filters={filters} supervisor={supervisor}/>}
    {!result.count?<p role="status" className="manager-notice">{base.kept.length?
      'Ninguna respuesta coincide con el segmento. Cambie o limpie los filtros.':
      'Todos los envíos están marcados como prueba. Puede volver a incluirlos en «Respuestas recibidas».'}</p>:
      <><p className="survey-scope">Los resultados describen solo las respuestas consideradas. No permiten generalizar a la población municipal.</p>
        <SurveyCharts base={base} result={result}/></>}
    {canEdit&&<Records base={base} result={result} busy={busy} onToggleExcluded={onToggleExcluded}/>}
  </div>;
}
