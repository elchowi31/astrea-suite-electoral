import React,{useState} from 'react';
import {ArrowDown,ArrowUp,Plus,Trash2} from 'lucide-react';
import {SURVEY_QUESTION_TYPES,SURVEY_TYPE_LABELS,slugName,validateSurveyDefinition,ratingOptions,type SurveyDefinition,type SurveyQuestion,type SurveyQuestionType} from '../../lib/surveys';

const CHOICE_TYPES:SurveyQuestionType[]=['single','multiple','dropdown'];
const EDITABLE_TYPES=SURVEY_QUESTION_TYPES.filter(type=>type!=='calculated');

function uniqueName(base:string,taken:Set<string>){
  let name=base,i=2;
  while(taken.has(name))name=`${base.slice(0,58)}_${i++}`;
  return name;
}

/** Editor de encuestas: secciones, preguntas, opciones, condiciones simples y datos personales. */
export function SurveyBuilder({initial,onSave,onCancel,busy}:{initial:SurveyDefinition;onSave:(survey:SurveyDefinition)=>void;onCancel:()=>void;busy:boolean}){
  const [survey,setSurvey]=useState<SurveyDefinition>(()=>structuredClone(initial));
  const [errors,setErrors]=useState<string[]>([]);
  const imported=initial.source!=='app';
  const update=(patch:Partial<SurveyDefinition>)=>setSurvey(current=>({...current,...patch}));
  const updateQuestion=(index:number,patch:Partial<SurveyQuestion>)=>setSurvey(current=>({...current,questions:current.questions.map((q,i)=>i===index?{...q,...patch}:q)}));
  const move=(index:number,step:number)=>setSurvey(current=>{const questions=[...current.questions];const target=index+step;if(target<0||target>=questions.length)return current;[questions[index],questions[target]]=[questions[target],questions[index]];return {...current,questions};});
  const addQuestion=()=>setSurvey(current=>{const taken=new Set<string>(current.questions.map(q=>q.name));return {...current,questions:[...current.questions,{name:uniqueName(`pregunta_${current.questions.length+1}`,taken),label:'',type:'single',required:false,options:[{value:'si',label:'Sí'},{value:'no',label:'No'}],...(current.sections.at(-1)?{section:current.sections.at(-1)!.id}:{})}]};});
  const addSection=()=>setSurvey(current=>{const taken=new Set<string>(current.sections.map(s=>s.id));return {...current,sections:[...current.sections,{id:uniqueName(`seccion_${current.sections.length+1}`,taken),title:`Sección ${current.sections.length+1}`}]};});
  const setType=(index:number,type:SurveyQuestionType)=>{
    const q=survey.questions[index];
    updateQuestion(index,{type,options:CHOICE_TYPES.includes(type)?(q.options?.length?q.options:[{value:'opcion_1',label:'Opción 1'},{value:'opcion_2',label:'Opción 2'}]):type==='rating'?ratingOptions():undefined});
  };
  const setOptions=(index:number,text:string)=>{
    const labels=text.split('\n').map(line=>line.trim()).filter(Boolean).slice(0,100);
    const taken=new Set<string>();
    updateQuestion(index,{options:labels.map(label=>{const value=uniqueName(slugName(label,'opcion'),taken);taken.add(value);return {value,label};})});
  };
  const save=()=>{
    const clean:SurveyDefinition={...survey,title:survey.title.trim(),questions:survey.questions.map(q=>({...q,label:q.label.trim()}))};
    const problems=validateSurveyDefinition(clean);
    setErrors(problems);
    if(!problems.length)onSave(clean);
  };
  return <div className="module-view">
    {imported&&<p className="compact-alert">Esta encuesta viene de {survey.source==='kobo'?'KoboToolbox':survey.source==='google-forms'?'Google Forms':'un archivo'}. Puede ajustar títulos, ayudas y la marca de datos personales; los cambios de preguntas no se envían al formulario original.</p>}
    <div className="compact-form-grid">
      <label>Título de la encuesta<input className="compact-input" value={survey.title} maxLength={200} onChange={e=>update({title:e.target.value})}/></label>
      <label>Descripción o propósito<textarea className="compact-input" rows={2} value={survey.description} maxLength={2000} onChange={e=>update({description:e.target.value})}/></label>
    </div>
    <details className="compact-disclosure"><summary>Secciones ({survey.sections.length})</summary>
      <div className="grid gap-2 py-2">{survey.sections.map((section,i)=><div key={section.id} className="flex gap-2"><input aria-label={`Título de la sección ${i+1}`} className="compact-input" value={section.title} maxLength={200} onChange={e=>update({sections:survey.sections.map(s=>s.id===section.id?{...s,title:e.target.value}:s)})}/><button type="button" className="compact-button" aria-label={`Quitar sección ${section.title}`} onClick={()=>update({sections:survey.sections.filter(s=>s.id!==section.id),questions:survey.questions.map(q=>q.section===section.id?{...q,section:undefined}:q)})}><Trash2 size={16}/></button></div>)}
        <button type="button" className="compact-button justify-self-start" onClick={addSection}><Plus size={16}/>Agregar sección</button></div>
    </details>
    <ol className="grid gap-3">{survey.questions.map((q,index)=>{
      const choice=CHOICE_TYPES.includes(q.type);
      const triggers=survey.questions.filter((other,i)=>i<index&&['single','multiple','dropdown','rating'].includes(other.type));
      const trigger=survey.questions.find(other=>other.name===q.showIf?.question);
      return <li key={`${q.name}-${index}`} className="rounded-lg border border-slate-700 bg-slate-900/60 p-3">
        <div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-sm">Pregunta {index+1}{q.group?` · ${q.group}`:''}</strong><span className="flex gap-1">
          <button type="button" className="compact-button" aria-label="Subir pregunta" disabled={index===0} onClick={()=>move(index,-1)}><ArrowUp size={16}/></button>
          <button type="button" className="compact-button" aria-label="Bajar pregunta" disabled={index===survey.questions.length-1} onClick={()=>move(index,1)}><ArrowDown size={16}/></button>
          <button type="button" className="compact-button" aria-label={`Quitar pregunta ${index+1}`} disabled={survey.questions.length<=1} onClick={()=>update({questions:survey.questions.filter((_,i)=>i!==index)})}><Trash2 size={16}/></button></span></div>
        <div className="mt-2 grid gap-2 sm:grid-cols-2">
          <label className="text-xs sm:col-span-2">Enunciado<input className="compact-input mt-1" value={q.label} maxLength={500} onChange={e=>updateQuestion(index,{label:e.target.value})}/></label>
          <label className="text-xs">Tipo<select className="compact-input mt-1" value={q.type} disabled={q.type==='calculated'} onChange={e=>setType(index,e.target.value as SurveyQuestionType)}>{(q.type==='calculated'?SURVEY_QUESTION_TYPES:EDITABLE_TYPES).map(type=><option key={type} value={type}>{SURVEY_TYPE_LABELS[type]}</option>)}</select></label>
          <label className="text-xs">Sección<select className="compact-input mt-1" value={q.section||''} onChange={e=>updateQuestion(index,{section:e.target.value||undefined})}><option value="">Sin sección</option>{survey.sections.map(s=><option key={s.id} value={s.id}>{s.title}</option>)}</select></label>
          <label className="text-xs sm:col-span-2">Ayuda (opcional)<input className="compact-input mt-1" value={q.help||''} maxLength={500} onChange={e=>updateQuestion(index,{help:e.target.value||undefined})}/></label>
          {choice&&<label className="text-xs sm:col-span-2">Opciones, una por línea<textarea className="compact-input mt-1" rows={Math.min(8,(q.options?.length||2)+1)} defaultValue={(q.options||[]).map(o=>o.label).join('\n')} onBlur={e=>setOptions(index,e.target.value)}/></label>}
          {(q.type==='integer'||q.type==='decimal')&&<><label className="text-xs">Mínimo<input type="number" className="compact-input mt-1" value={q.min??''} onChange={e=>updateQuestion(index,{min:e.target.value===''?undefined:Number(e.target.value)})}/></label><label className="text-xs">Máximo<input type="number" className="compact-input mt-1" value={q.max??''} onChange={e=>updateQuestion(index,{max:e.target.value===''?undefined:Number(e.target.value)})}/></label></>}
          {triggers.length>0&&<label className="text-xs">Mostrar solo si<select className="compact-input mt-1" value={q.showIf?.question||''} onChange={e=>{const other=survey.questions.find(o=>o.name===e.target.value);updateQuestion(index,{showIf:other?{question:other.name,equals:(other.type==='rating'?ratingOptions():other.options||[])[0]?.value||''}:undefined});}}><option value="">Siempre</option>{triggers.map(other=><option key={other.name} value={other.name}>{other.label||other.name}</option>)}</select></label>}
          {trigger&&<label className="text-xs">…tiene la respuesta<select className="compact-input mt-1" value={q.showIf?.equals||''} onChange={e=>updateQuestion(index,{showIf:{question:trigger.name,equals:e.target.value}})}>{(trigger.type==='rating'?ratingOptions():trigger.options||[]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</select></label>}
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={q.required} onChange={e=>updateQuestion(index,{required:e.target.checked})}/>Obligatoria</label>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={!!q.personal} onChange={e=>updateQuestion(index,{personal:e.target.checked||undefined})}/>Dato personal: no se guarda en la plataforma</label>
          <p className="text-[11px] text-slate-400 sm:col-span-2">Nombre interno: {q.name}</p>
        </div>
      </li>;})}</ol>
    <div className="module-actions"><button type="button" className="compact-button" onClick={addQuestion}><Plus size={16}/>Agregar pregunta</button></div>
    {errors.length>0&&<div role="alert" className="compact-alert"><p className="font-semibold">Revise lo siguiente antes de guardar:</p><ul className="list-disc pl-5">{errors.slice(0,8).map(error=><li key={error}>{error}</li>)}</ul></div>}
    <div className="module-actions"><button type="button" className="compact-button is-primary" disabled={busy} onClick={save}>{busy?'Guardando…':'Guardar encuesta'}</button><button type="button" className="compact-button" disabled={busy} onClick={onCancel}>Cancelar</button></div>
  </div>;
}
