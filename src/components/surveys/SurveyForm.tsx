import React,{useEffect,useState} from 'react';
import {MapPin} from 'lucide-react';
import {isQuestionVisible,questionOptions,sha256Hex,toSurveyResponse,validateAnswers,failedChecks,type SurveyAnswer,type SurveyQuestion} from '../../lib/surveys';
import {submitAppResponse,type StoredSurvey} from '../../lib/surveyStore';
import {fieldControlOf,type SurveyCapture} from '../../lib/surveyFieldControl';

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
  if(q.type==='geopoint')return <div className="grid gap-1">{label}{help}<button type="button" className="compact-button justify-self-start" onClick={()=>navigator.geolocation?.getCurrentPosition(position=>onChange(`${position.coords.latitude.toFixed(3)} ${position.coords.longitude.toFixed(3)}`),()=>onChange(null),{enableHighAccuracy:false,timeout:15000})}>{value?`Ubicación aproximada: ${value}`:'Tomar ubicación aproximada'}</button></div>;
  const numeric=q.type==='integer'||q.type==='decimal';
  const common={id,className:'compact-input',value:value===null||value===undefined?'':String(value)};
  return <label className="grid gap-1">{label}{help}{q.type==='paragraph'
    ?<textarea {...common} rows={3} maxLength={2000} onChange={e=>onChange(e.target.value||null)}/>
    :<input {...common} type={numeric?'number':q.type==='date'?'date':'text'} inputMode={numeric?'numeric':undefined} step={q.type==='decimal'?'any':undefined} min={q.min} max={q.max} maxLength={numeric?undefined:500} onChange={e=>onChange(e.target.value===''?null:numeric?Number(e.target.value):e.target.value)}/>}</label>;
}

type Fix={latitude:number;longitude:number;accuracy:number;at:number};
const FIX_MAX_AGE=2*60*1000;

/** Sigue el GPS del teléfono mientras se responde: guarda el primer punto y el más preciso reciente. */
function useFieldCapture(active:boolean){
  const [startedAt,setStartedAt]=useState(()=>new Date().toISOString());
  const [first,setFirst]=useState<Fix|null>(null),[best,setBest]=useState<Fix|null>(null),[error,setError]=useState('');
  useEffect(()=>{
    if(!active)return;
    if(!navigator.geolocation){setError('Este equipo no permite obtener la ubicación. Responda desde un teléfono con GPS.');return;}
    const id=navigator.geolocation.watchPosition(position=>{
      const fix={latitude:position.coords.latitude,longitude:position.coords.longitude,accuracy:position.coords.accuracy,at:Date.now()};
      setError('');setFirst(current=>current||fix);
      setBest(current=>!current||fix.accuracy<=current.accuracy||fix.at-current.at>60000?fix:current);
    },problem=>setError(problem.code===1?'Permita el acceso a la ubicación para responder esta encuesta.':'No hay señal GPS. Ubíquese a cielo abierto y espere unos segundos.'),
    {enableHighAccuracy:true,maximumAge:0,timeout:30000});
    return ()=>navigator.geolocation.clearWatch(id);
  },[active]);
  const restart=()=>{setStartedAt(new Date().toISOString());setFirst(best);};
  const capture=():SurveyCapture|undefined=>best&&Date.now()-best.at<=FIX_MAX_AGE?{
    latitude:best.latitude,longitude:best.longitude,accuracy:best.accuracy,
    ...(first?{startLatitude:first.latitude,startLongitude:first.longitude,startAccuracy:first.accuracy}:{}),
    startedAt,endedAt:new Date().toISOString(),
  }:undefined;
  return {best,error,capture,restart};
}

/** Formulario para responder una encuesta abierta dentro de la app. */
export function SurveyForm({survey,onDone}:{survey:StoredSurvey;onDone:(message:string)=>void}){
  const definition=survey.definition;
  const [answers,setAnswers]=useState<Record<string,SurveyAnswer>>({});
  const [errors,setErrors]=useState<string[]>([]),[busy,setBusy]=useState(false);
  const control=fieldControlOf(definition);
  const gps=useFieldCapture(!!control&&survey.status==='abierta');
  const visible=definition.questions.filter(q=>q.type!=='calculated'&&isQuestionVisible(q,answers));
  const sections=[...definition.sections,{id:'',title:''}];
  const submit=async()=>{
    const cleaned=Object.fromEntries(Object.entries(answers).filter(([name])=>{const q=definition.questions.find(item=>item.name===name);return q&&isQuestionVisible(q,answers);})) as Record<string,SurveyAnswer>;
    const problems=validateAnswers(definition,cleaned);
    setErrors(problems);if(problems.length)return;
    const capture=control?gps.capture():undefined;
    if(control?.requireGps&&!capture){setErrors(['Esta encuesta se responde en el lugar del estudio y necesita la ubicación GPS. '+(gps.error||'Espere a que el teléfono obtenga la señal y vuelva a enviar.')]);return;}
    if(control&&capture?.accuracy&&capture.accuracy>control.maxAccuracyMeters&&
      !window.confirm(`El GPS tiene una precisión de ${Math.round(capture.accuracy)} m y el máximo es ${control.maxAccuracyMeters} m. La encuesta quedará marcada para revisión. ¿Enviar de todos modos?`))return;
    setBusy(true);
    try{
      const prepared=await toSurveyResponse(cleaned,definition,{source:'app',externalId:'app',hash:text=>sha256Hex(`${survey.id}:${text}`)});
      const warnings=prepared?failedChecks(definition,prepared):[];
      if(warnings.length&&!window.confirm(`${warnings.join('. ')}. ¿Desea enviar la respuesta de todos modos?`)){setBusy(false);return;}
      await submitAppResponse(survey,prepared?.answers||{},prepared?.householdKey,capture);
      setAnswers({});gps.restart();onDone('Respuesta guardada. Gracias por participar.');
    }catch(error){setErrors([(error as Error).message]);}
    finally{setBusy(false);}
  };
  if(survey.status!=='abierta')return <p className="compact-alert">Esta encuesta no está abierta para responder en este momento.</p>;
  return <form className="module-view" onSubmit={e=>{e.preventDefault();void submit();}}>
    {definition.description&&<p className="text-sm text-slate-300">{definition.description}</p>}
    {control&&<p role="status" className={`flex items-start gap-2 rounded-lg border p-3 text-sm ${gps.best&&gps.best.accuracy<=control.maxAccuracyMeters?'border-emerald-700 text-emerald-200':'border-amber-700 text-amber-200'}`}>
      <MapPin size={18} className="mt-0.5 shrink-0" aria-hidden/>
      <span>{gps.error||(gps.best?`Ubicación tomada con precisión de ${Math.round(gps.best.accuracy)} m${gps.best.accuracy>control.maxAccuracyMeters?` (el máximo es ${control.maxAccuracyMeters} m; acérquese a cielo abierto)`:''}.`:'Buscando la señal GPS del teléfono…')}
        {' '}Esta encuesta registra el lugar y la hora en que se responde{control.requireGps?' y no se puede enviar sin GPS':''}.</span>
    </p>}
    {sections.map(section=>{const items=visible.filter(q=>(q.section||'')===section.id||(!section.id&&q.section&&!definition.sections.some(s=>s.id===q.section)));if(!items.length)return null;return <fieldset key={section.id||'sin-seccion'} className="grid gap-4 rounded-lg border border-slate-700 p-3">{section.title&&<legend className="px-1 text-sm font-bold text-cyan-200">{section.title}</legend>}{items.map(q=><div key={q.name}>{q.group&&<p className="text-xs text-cyan-300">{q.group}</p>}<QuestionInput q={q} value={answers[q.name]} onChange={value=>setAnswers(current=>({...current,[q.name]:value}))}/></div>)}</fieldset>;})}
    {definition.questions.some(q=>q.personal)&&<p className="text-xs text-slate-400">Los datos marcados como personales solo se usan para no contar dos veces el mismo hogar; no se guardan en la plataforma.</p>}
    {errors.length>0&&<div role="alert" className="compact-alert"><ul className="list-disc pl-5">{errors.slice(0,8).map(error=><li key={error}>{error}</li>)}</ul></div>}
    <div className="module-actions"><button type="submit" className="compact-button is-primary" disabled={busy}>{busy?'Enviando…':'Enviar respuesta'}</button></div>
  </form>;
}
