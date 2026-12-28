import React,{useState} from 'react';
import {isQuestionVisible,questionOptions,sha256Hex,toSurveyResponse,validateAnswers,failedChecks,type SurveyAnswer,type SurveyQuestion} from '../../lib/surveys';
import {submitAppResponse,type StoredSurvey} from '../../lib/surveyStore';

function QuestionInput({q,value,onChange}:{q:SurveyQuestion;value:SurveyAnswer|undefined;onChange:(value:SurveyAnswer)=>void}){
  const id=`encuesta-${q.name}`;
  const label=<span className="text-sm font-semibold">{q.label}{q.required&&<span className="text-rose-300" aria-hidden> *</span>}</span>;
  const help=q.help&&<span className="block text-xs text-slate-400">{q.help}</span>;
  if(q.type==='note')return <p className="rounded-lg border border-slate-700 p-3 text-sm text-slate-300">{q.label}</p>;
  if(q.type==='single'||q.type==='rating'||q.type==='multiple'){
    const multiple=q.type==='multiple',selected=Array.isArray(value)?value:value===undefined||value===null?[]:[String(value)];
    return <fieldset className="grid gap-1"><legend>{label}</legend>{help}<div className={q.type==='rating'?'grid gap-1 sm:grid-cols-5':'grid gap-1'}>{questionOptions(q).map(option=><label key={option.value} className="flex min-h-11 items-center gap-2 rounded-lg border border-slate-700 px-3 text-sm"><input type={multiple?'checkbox':'radio'} name={id} checked={selected.includes(option.value)} onChange={e=>{
      if(!multiple)return onChange(q.type==='rating'?Number(option.value):option.value);
      onChange(e.target.checked?[...selected,option.value]:selected.filter(item=>item!==option.value));
    }}/>{option.label}</label>)}</div></fieldset>;
  }
  if(q.type==='dropdown')return <label className="grid gap-1">{label}{help}<select id={id} className="compact-input" value={String(value??'')} onChange={e=>onChange(e.target.value||null)}><option value="">Seleccione…</option>{questionOptions(q).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>;
  if(q.type==='geopoint')return <div className="grid gap-1">{label}{help}<button type="button" className="compact-button justify-self-start" onClick={()=>navigator.geolocation?.getCurrentPosition(position=>onChange(`${position.coords.latitude} ${position.coords.longitude}`),()=>onChange(null),{enableHighAccuracy:true,maximumAge:0,timeout:15000})}>{value?'GPS capturado · Volver a tomar':'Tomar ubicación GPS'}</button></div>;
  const numeric=q.type==='integer'||q.type==='decimal';
  const common={id,className:'compact-input',value:value===null||value===undefined?'':String(value)};
  return <label className="grid gap-1">{label}{help}{q.type==='paragraph'
    ?<textarea {...common} rows={3} maxLength={2000} onChange={e=>onChange(e.target.value||null)}/>
    :<input {...common} type={numeric?'number':q.type==='date'?'date':'text'} inputMode={numeric?'numeric':undefined} step={q.type==='decimal'?'any':undefined} min={q.min} max={q.max} maxLength={numeric?undefined:500} onChange={e=>onChange(e.target.value===''?null:numeric?Number(e.target.value):e.target.value)}/>}</label>;
}

/** Formulario para responder una encuesta abierta dentro de la app. */
export function SurveyForm({survey,onDone}:{survey:StoredSurvey;onDone:(message:string)=>void}){
  const definition=survey.definition;
  const [answers,setAnswers]=useState<Record<string,SurveyAnswer>>({});
  const [errors,setErrors]=useState<string[]>([]),[busy,setBusy]=useState(false);
  const visible=definition.questions.filter(q=>q.type!=='calculated'&&isQuestionVisible(q,answers));
  const sections=[...definition.sections,{id:'',title:''}];
  const submit=async()=>{
    const cleaned=Object.fromEntries(Object.entries(answers).filter(([name])=>{const q=definition.questions.find(item=>item.name===name);return q&&isQuestionVisible(q,answers);})) as Record<string,SurveyAnswer>;
    const problems=validateAnswers(definition,cleaned);
    setErrors(problems);if(problems.length)return;
    setBusy(true);
    try{
      const prepared=await toSurveyResponse(cleaned,definition,{source:'app',externalId:'app',gpsScope:survey.tenantId,hash:text=>sha256Hex(`${survey.id}:${text}`)});
      const warnings=prepared?failedChecks(definition,prepared):[];
      if(warnings.length&&!window.confirm(`${warnings.join('. ')}. ¿Desea enviar la respuesta de todos modos?`)){setBusy(false);return;}
      await submitAppResponse(survey,prepared?.answers||{},prepared?.householdKey);
      setAnswers({});onDone('Respuesta guardada. Gracias por participar.');
    }catch(error){setErrors([(error as Error).message]);}
    finally{setBusy(false);}
  };
  if(survey.status!=='abierta')return <p className="compact-alert">Esta encuesta no está abierta para responder en este momento.</p>;
  return <form className="module-view" onSubmit={e=>{e.preventDefault();void submit();}}>
    {definition.description&&<p className="text-sm text-slate-300">{definition.description}</p>}
    {sections.map(section=>{const items=visible.filter(q=>(q.section||'')===section.id||(!section.id&&q.section&&!definition.sections.some(s=>s.id===q.section)));if(!items.length)return null;return <fieldset key={section.id||'sin-seccion'} className="grid gap-4 rounded-lg border border-slate-700 p-3">{section.title&&<legend className="px-1 text-sm font-bold text-cyan-200">{section.title}</legend>}{items.map(q=><div key={q.name}>{q.group&&<p className="text-xs text-cyan-300">{q.group}</p>}<QuestionInput q={q} value={answers[q.name]} onChange={value=>setAnswers(current=>({...current,[q.name]:value}))}/></div>)}</fieldset>;})}
    {definition.questions.some(q=>q.personal)&&<p className="text-xs text-slate-400">Los datos marcados como personales solo se usan para no contar dos veces el mismo hogar; no se guardan en la plataforma.</p>}
    {errors.length>0&&<div role="alert" className="compact-alert"><ul className="list-disc pl-5">{errors.slice(0,8).map(error=><li key={error}>{error}</li>)}</ul></div>}
    <div className="module-actions"><button type="submit" className="compact-button is-primary" disabled={busy}>{busy?'Enviando…':'Enviar respuesta'}</button></div>
  </form>;
}
