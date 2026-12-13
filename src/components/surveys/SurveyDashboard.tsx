import React,{useMemo,useState} from 'react';
import {Bar,BarChart,ResponsiveContainer,Tooltip,XAxis,YAxis} from 'recharts';
import {distinctValues,failedChecks,filterableQuestions,questionOptions,summarizeSurvey,type QuestionSummary,type SurveyResponse} from '../../lib/surveys';
import type {StoredSurvey} from '../../lib/surveyStore';

const percent=(value:number)=>`${Math.round(value*100)}%`;
const shortDate=(value:string)=>value?new Date(value).toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short'}):'Sin datos';
const optionLabel=(survey:StoredSurvey,name:string,value:string)=>{const q=survey.definition.questions.find(item=>item.name===name);return q?questionOptions(q).find(o=>o.value===value)?.label||value:value;};

function ChoiceBars({summary}:{summary:Extract<QuestionSummary,{kind:'choice'|'rating'}>}){
  const max=Math.max(1,...summary.counts.map(c=>c.count));
  return <ul className="grid gap-1">{summary.counts.map(c=><li key={c.value} className="grid grid-cols-[minmax(0,1fr)_3rem] items-center gap-2 text-xs">
    <span><span className="block truncate" title={c.label}>{c.label}</span><span className="block h-2 rounded bg-slate-800"><span className="block h-2 rounded bg-cyan-400" style={{width:`${(c.count/max)*100}%`}}/></span></span>
    <span className="text-right tabular-nums">{c.count}{summary.answered?` · ${percent(c.count/summary.answered)}`:''}</span></li>)}</ul>;
}

/** Tablero de resultados: totales, satisfacción, conteos por opción, sumas y filtros. */
export function SurveyDashboard({survey,responses,canManage,onToggleExcluded}:{survey:StoredSurvey;responses:SurveyResponse[];canManage:boolean;onToggleExcluded:(response:SurveyResponse)=>void}){
  const filters=filterableQuestions(survey.definition);
  const [filterName,setFilterName]=useState(filters.find(q=>/localidad|barrio|vereda|sector|zona/i.test(q.name))?.name||'');
  const [filterValue,setFilterValue]=useState('');
  const filtered=useMemo(()=>filterName&&filterValue?responses.filter(r=>{const v=r.answers[filterName];return Array.isArray(v)?v.includes(filterValue):String(v??'')===filterValue;}):responses,[responses,filterName,filterValue]);
  const summary=useMemo(()=>summarizeSurvey(survey.definition,filtered,survey.excludedIds),[survey,filtered]);
  const ratings=summary.questions.filter((q):q is Extract<QuestionSummary,{kind:'rating'}>=>q.kind==='rating'&&q.answered>0);
  const numbers=summary.questions.filter((q):q is Extract<QuestionSummary,{kind:'number'}>=>q.kind==='number'&&q.answered>0);
  const choices=summary.questions.filter((q):q is Extract<QuestionSummary,{kind:'choice'|'rating'}>=>(q.kind==='choice'||q.kind==='rating')&&q.answered>0);
  const excluded=new Set(survey.excludedIds);
  const sorted=[...responses].sort((a,b)=>b.submittedAt.localeCompare(a.submittedAt));
  if(!responses.length)return <p className="compact-state">Aún no hay respuestas. Ábrala para responder en la app o sincronice desde Kobo o Google Forms.</p>;
  return <div className="module-view">
    {filters.length>0&&<div className="compact-form-grid sm:grid-cols-2">
      <label>Filtrar por<select className="compact-input" value={filterName} onChange={e=>{setFilterName(e.target.value);setFilterValue('');}}><option value="">Sin filtro</option>{filters.map(q=><option key={q.name} value={q.name}>{q.label}</option>)}</select></label>
      {filterName&&<label>Valor<select className="compact-input" value={filterValue} onChange={e=>setFilterValue(e.target.value)}><option value="">Todos</option>{distinctValues(survey.definition,responses,filterName).map(v=><option key={v} value={v}>{optionLabel(survey,filterName,v)}</option>)}</select></label>}
    </div>}
    <dl className="overview-stats">
      <div><dt>Recibidas</dt><dd>{summary.received}</dd></div>
      <div><dt>Marcadas como prueba</dt><dd>{summary.excluded}</dd></div>
      <div><dt>Hogares repetidos</dt><dd>{summary.duplicates}</dd></div>
      <div><dt>Consideradas</dt><dd>{summary.considered}</dd></div>
      {summary.inconsistent>0&&<div><dt>Con inconsistencias</dt><dd>{summary.inconsistent}</dd></div>}
    </dl>
    <p className="text-xs text-slate-400">Primera respuesta considerada: {shortDate(summary.firstAt)} · Última: {shortDate(summary.lastAt)}. Si un hogar respondió varias veces se cuenta la respuesta más reciente.</p>
    {ratings.length>0&&<section aria-labelledby="encuesta-satisfaccion" className="grid gap-2">
      <h3 id="encuesta-satisfaccion" className="text-sm font-bold">Satisfacción promedio (1 a 5)</h3>
      <div className="h-64 w-full"><ResponsiveContainer><BarChart data={ratings.map(r=>({name:r.label.length>28?`${r.label.slice(0,27)}…`:r.label,promedio:r.average}))} layout="vertical" margin={{left:8,right:16}}>
        <XAxis type="number" domain={[0,5]} tick={{fontSize:11}}/><YAxis type="category" dataKey="name" width={130} tick={{fontSize:10}}/><Tooltip/><Bar dataKey="promedio" fill="#22d3ee" radius={[0,4,4,0]}/></BarChart></ResponsiveContainer></div>
      <table className="compact-report-table"><thead><tr><th>Aspecto</th><th>Promedio</th><th>Satisfechos (4–5)</th><th>Respuestas</th></tr></thead><tbody>{ratings.map(r=><tr key={r.name}><td>{r.label}</td><td>{r.average.toFixed(2)}</td><td>{percent(r.satisfied)}</td><td>{r.answered}</td></tr>)}</tbody></table>
    </section>}
    {numbers.length>0&&<section aria-labelledby="encuesta-cifras" className="grid gap-2"><h3 id="encuesta-cifras" className="text-sm font-bold">Cifras</h3>
      <table className="compact-report-table"><thead><tr><th>Pregunta</th><th>Total</th><th>Promedio</th><th>Respuestas</th></tr></thead><tbody>{numbers.map(n=><tr key={n.name}><td>{n.label}</td><td>{n.sum}</td><td>{n.average}</td><td>{n.answered}</td></tr>)}</tbody></table></section>}
    {choices.length>0&&<section aria-labelledby="encuesta-opciones" className="grid gap-3"><h3 id="encuesta-opciones" className="text-sm font-bold">Respuestas por pregunta</h3>
      {choices.map(c=><details key={c.name} className="compact-disclosure"><summary>{c.label} <span className="text-xs text-slate-400">({c.answered})</span></summary><div className="py-2"><ChoiceBars summary={c}/></div></details>)}</section>}
    <section aria-labelledby="encuesta-lista" className="grid gap-2"><h3 id="encuesta-lista" className="text-sm font-bold">Respuestas recibidas</h3>
      <p className="text-xs text-slate-400">Marque como prueba las respuestas que no deben contarse. No se borran.</p>
      <ul className="grid gap-1">{sorted.slice(0,200).map(r=>{const isExcluded=excluded.has(r.id)||excluded.has(r.externalId||'');const issues=failedChecks(survey.definition,r);return <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs">
        <span>{shortDate(r.submittedAt)} · {r.source==='kobo'?'Kobo':r.source==='google-forms'?'Google Forms':r.source==='file'?'Archivo':'App'}{filterName&&r.answers[filterName]?` · ${optionLabel(survey,filterName,String(r.answers[filterName]))}`:''}{issues.length>0&&<span className="text-amber-300"> · {issues[0]}</span>}{isExcluded&&<span className="text-slate-400"> · prueba</span>}</span>
        {canManage&&<button type="button" className="compact-button" onClick={()=>onToggleExcluded(r)}>{isExcluded?'Volver a contar':'Marcar como prueba'}</button>}</li>;})}</ul>
      {sorted.length>200&&<p className="text-xs text-slate-400">Se muestran las 200 más recientes de {sorted.length}.</p>}
    </section>
  </div>;
}
