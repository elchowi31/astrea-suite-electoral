import {observationTotals,surveyCoverage} from './surveyObservations.js';
import {
  choiceReader, compareSubmissions, failedChecks, isPersonalField, normalizeKeyText, questionOptions, summarizeQuestion, surveySample, validRating, validSurveyDate,
  type SurveyDefinition, type SurveyQuestion, type SurveyResponse, type SurveySource, type QuestionSummary,
} from './surveys.js';

export const CHANNELS: Record<SurveySource, string> = {
  app: 'Astrea', kobo: 'KoboToolbox', 'google-forms': 'Google Forms', file: 'Archivo',
};
export type Segments = {from: string; to: string; source: SurveySource | ''; answers: Record<string, string[]>};
export const ALL_SEGMENTS: Segments = {from:'', to:'', source:'', answers:{}};
export type Scale = Extract<QuestionSummary, {kind:'rating'}>;
export type Choices = Extract<QuestionSummary, {kind:'choice'}>;
export type Numeric = Extract<QuestionSummary, {kind:'number'}>;
export const ratio = (part:number, total:number) => total ? part / total : null;
export const formatNumber = (n:number|null) => n===null ? 'Sin base' : n.toLocaleString('es-CO',{maximumFractionDigits:2});
export const percent = (n:number|null) => n===null ? 'Sin base' : n.toLocaleString('es-CO',{style:'percent',maximumFractionDigits:1});
export const positive = (q: Scale) => q.counts.reduce((n,c)=>n+(['4','5'].includes(c.value)?c.count:0),0);
export const score = (q: Scale) => q.counts.reduce((n,c)=>c.count?n+Number(c.value)*c.count:n,0);
export const displayLabel = (q:{label:string}) => q.label.replace(/^\s*\d+[.)]\s*/, '');
export const optionName = (q:SurveyQuestion, v:string) => q.type==='text' ? v : questionOptions(q).find(o=>o.value===v)?.label ?? 'Sin opción válida';
const dayFormat = new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Bogota',year:'numeric',month:'2-digit',day:'2-digit'});

export function surveyDay(r:SurveyResponse, applicationDate:boolean) {
  const value = r.answers.fecha_aplicacion;
  if (applicationDate && validSurveyDate(value)) return value;
  const date = new Date(r.submittedAt);
  // Las importaciones sin fecha llevan el instante cero como marcador.
  return Number.isFinite(+date) && +date!==0 ? dayFormat.format(date) : '';
}

const area = /^(localidad( barrio sector)?|zona|vereda|barrio|sector|municipio|comuna|departamento|corregimiento|tramo( vial)?|ciudad|region|distrito)$/;
const isArea = (q:SurveyQuestion) => area.test(normalizeKeyText(q.name)) || area.test(normalizeKeyText(q.label));
function dimensionReader(q:SurveyQuestion) {
  const read=choiceReader(q);
  return (r:SurveyResponse)=>{
    const raw=r.answers[q.name];
    if(q.type!=='text')return read(raw);
    const text=typeof raw==='string'?raw.trim():'';
    return isArea(q) && text && text.length<=90 && !/[@#\r\n]|\d{7}|\d[.,]\d{4}/.test(text) ? [text] : [];
  };
}

export function prepareSurvey(def:SurveyDefinition, responses:SurveyResponse[], excludedIds:string[]) {
  const sample=surveySample(responses,excludedIds);
  // Solo los campos territoriales de texto corto se usan para agrupar. Nunca mostramos texto libre, coordenadas ni identificadores.
  const questions=def.questions.filter(q=>!q.personal && !isPersonalField(q.name,q.label)
    && !['note','calculated','geopoint'].includes(q.type)
    && !/^(numero_hogar_vivienda|encuestador|id|uuid|id_.*|.*_id)$/i.test(q.name));
  const applicationDate=questions.some(q=>q.name==='fecha_aplicacion'&&q.type==='date');
  const priority=(q:SurveyQuestion)=>q.name==='localidad'?0:isArea(q)?1:q.name==='perfil_encuestado'?2:3;
  const dimensions=questions.filter(q=>['single','dropdown','multiple','rating'].includes(q.type)||(q.type==='text'&&isArea(q)))
    .sort((a,b)=>priority(a)-priority(b))
    .map(q=>{
      const found=new Set<string>();
      const read=dimensionReader(q);
      for(const r of sample.kept) for(const v of read(r)) found.add(v);
      const options=[...found].map(value=>({value,label:optionName(q,value)}))
        .sort((a,b)=>a.label.localeCompare(b.label,'es',{numeric:true}));
      return {q,options,read};
    }).filter(d=>d.options.length);
  const keptIds=new Set(sample.kept.map(r=>r.id));
  const days=new Map(sample.kept.map(r=>[r.id,surveyDay(r,applicationDate)]));
  // Contrastar el detalle de cada hogar incluso si el subtotal calculado por Kobo falta o está desactualizado.
  const cells=questions.filter(q=>/^cantidad_[mf]_[1-6]$/.test(q.name)&&q.type==='integer').map(q=>q.name);
  const checks=[...(def.checks||[])];
  if(cells.length && questions.some(q=>q.name==='total_hogar_declarado') &&
      !checks.some(c=>c.equals==='total_hogar_declarado' && c.sumOf?.length===cells.length && cells.every(name=>c.sumOf!.includes(name)))) {
    checks.push({equals:'total_hogar_declarado',sumOf:cells,label:'Desglose por edad y sexo'});
  }
  const controlled={...def,checks};
  const flagged=new Set(responses.filter(r=>failedChecks(controlled,r).length).map(r=>r.id));
  return { ...sample, vote:observationTotals(def,sample.kept), def, questions, dimensions, days, applicationDate, flagged, checks,
    channels:[...new Set(sample.kept.map(r=>r.source))],
    received:responses.length, keptIds,
    records:responses.slice().sort((a,b)=>compareSubmissions(b,a)) };
}
export type Prepared = ReturnType<typeof prepareSurvey>;

function population(questions:SurveyQuestion[], stats:QuestionSummary[]) {
  const total=stats.find((s):s is Numeric=>s.name==='total_hogar_declarado'&&s.kind==='number');
  const bands=questions.find(q=>q.name==='grupos_edad_presentes')?.options||[];
  const cells = new Map(stats.filter((s):s is Numeric=>s.kind==='number').map(q=>[q.name,q]));
  const rows=bands.flatMap((opt,i)=>{
    const index = /^edad_(\d+)$/.exec(opt.value)?.[1] ?? String(i+1);
    const m=cells.get('cantidad_m_'+index), f=cells.get('cantidad_f_'+index);
    if(!m||!f)return [];
    return [{name:opt.label,men:m.answered?m.sum:null,women:f.answered?f.sum:null,total:m.answered||f.answered?m.sum+f.sum:null}];
  });
  const sum=(key:'men'|'women'|'total')=>rows.some(row=>row[key]!==null)?rows.reduce((n,row)=>n+(row[key]??0),0):null;
  return {rows, men:sum('men'), women:sum('women'), breakdown:sum('total'), declared:total?.answered?total.sum:null, households:total?.answered||0, available:!!total};
}

export function analyzeSurvey(base:Prepared, filters:Segments) {
  const {kept,questions,days}=base;
  const conditions=Object.entries(filters.answers).filter(([,v])=>v.length)
    .map(([name,items])=>({dimension:base.dimensions.find(d=>d.q.name===name),items}));
  const selected=kept.filter(r=>{
    const date=days.get(r.id);
    if (filters.source && r.source!==filters.source) return false;
    if (filters.from && (!date||date<filters.from)) return false;
    if (filters.to && (!date||date>filters.to)) return false;
    return conditions.every(({dimension,items})=>dimension?.read(r).some(item=>items.includes(item)));
  });
  const stats=questions.map(q=>summarizeQuestion({...q,group:q.group===q.label || q.group?.startsWith('grupo_edad_')?undefined:q.group},selected)).filter((q):q is QuestionSummary=>!!q);
  const ratings=stats.filter((q):q is Scale=>q.kind==='rating');
  const choices=stats.filter((q):q is Choices=>q.kind==='choice');
  const numbers=stats.filter((q):q is Numeric=>q.kind==='number');
  const overall=ratings.find(q=>q.name==='q08_general') ?? ratings.find(q=>/satisfacci[oó]n general/i.test(q.label)) ?? ratings[0];
  const daily=new Map<string,number>();
  let undated=0, inconsistent=0;
  for(const r of selected) {
    const date=days.get(r.id);
    if (date) daily.set(date,(daily.get(date)||0)+1);
    else undated++;
    if(base.flagged.has(r.id)) inconsistent++;
  }
  let cumulative=0;
  const timeline=[...daily].sort(([a],[b])=>a.localeCompare(b)).map(([date,count])=>({date,count,cumulative:cumulative+=count}));
  const indicators = [
    {name:'q09_impacto',label:'Impacto positivo',codes:['si_mucho','si_poco']},
    {name:'q14_continuidad',label:'Continuidad',codes:['si']},
  ].flatMap(item=>{
    const choice=choices.find(c=>c.name===item.name && !c.multiple);
    if(!choice || !item.codes.some(code=>choice.counts.some(c=>c.value===code)))return [];
    const favorable=choice.counts.filter(c=>item.codes.includes(c.value));
    return [{...item,choice,count:favorable.reduce((sum,c)=>sum+c.count,0),labels:favorable.map(c=>c.label)}];
  });
  const scope=[
    ...(filters.from?['Desde '+filters.from]:[]),...(filters.to?['Hasta '+filters.to]:[]),
    ...(filters.source?['Origen · '+CHANNELS[filters.source as SurveySource]]:[]),
  ];
  const labels=conditions.map(({dimension,items})=>dimension?displayLabel(dimension.q)+' · '+items.map(v=>optionName(dimension.q,v)).join(' o '):'Segmento sin datos');
  const descriptions=[...scope,...labels];
  // Los títulos de filtros en informes y hojas de resumen omiten el texto escrito en campo.
  const reportFilters=[...scope,...conditions.map(({dimension},i)=>dimension?.q.type==='text'
    ?displayLabel(dimension.q)+' · filtro territorial activo':labels[i])];
  const coverage=base.vote?surveyCoverage(base.def,selected,stats):[];
  return {vote:base.vote, coverage, count:selected.length, selected, stats, ratings, numbers, choices, overall, timeline, undated, inconsistent,
    population:population(questions,stats), indicators, descriptions, reportFilters, outside:kept.length-selected.length};
}
export type SurveyAnalysis = ReturnType<typeof analyzeSurvey>;

export function compareGroups(model:SurveyAnalysis, dimension?:SurveyQuestion, scale?:Scale) {
  const buckets=new Map<string,{label:string;count:number;answered:number;sum:number;positive:number}>();
  const read=dimension && dimensionReader(dimension);
  for (const r of model.selected) {
    const items=read?read(r):[r.source];
    for(const item of items.length?items:['']) {
      const row=buckets.get(item)??{label:dimension?(item?optionName(dimension,item):'Sin respuesta'):CHANNELS[r.source],count:0,answered:0,sum:0,positive:0};
      row.count++;
      const grade=scale && r.answers[scale.name];
      if(validRating(grade)) {
        row.answered++;row.sum+=Number(grade);if(Number(grade)>=4)row.positive++;
      }
      buckets.set(item,row);
    }
  }
  return [...buckets.values()].sort((a,b)=>b.count-a.count||a.label.localeCompare(b.label,'es'));
}

export function calculations(base:Prepared, result:SurveyAnalysis) {
  const r=result.overall, pop=result.population;
  const lines=[
    {title:'Base única',math:base.received+(base.received===1?' recibida':' recibidas')+' − '+base.excluded+' de prueba − '+base.duplicates+(base.duplicates===1?' repetida':' repetidas')+' = '+base.kept.length,
      note:'Se retiran las pruebas antes de conservar el envío más reciente por clave de hogar. Los envíos sin clave se cuentan por separado.'},
    {title:'Respuestas del segmento',math:base.kept.length+(base.kept.length===1?' única':' únicas')+' − '+result.outside+' fuera del filtro = '+result.count,
      note:'Basta una opción por filtro y se deben cumplir todos los filtros. '+(base.applicationDate?'Se usa la fecha de aplicación y, si no es válida, la del envío. ':'Se usa la fecha del envío. ')+'Se incluyen ambos extremos del período. Sin fecha válida quedan fuera del intervalo y de la serie diaria.'},
    {title:'Control de consistencia',math:result.inconsistent+' con avisos de '+result.count+(result.count===1?' considerada':' consideradas'),
      note:base.checks.length?'Se contrasta cada registro con los controles de la encuesta. Varios avisos del mismo envío cuentan una sola vez. Se conserva el envío.':'La encuesta no tiene controles de consistencia definidos.'},
    {title:'Evolución diaria',math:result.count+(result.count===1?' considerada':' consideradas')+' − '+result.undated+' sin fecha = '+(result.count-result.undated)+' en la serie',
      note:'Se agrupan los envíos por día en hora de Bogotá. El acumulado suma los conteos diarios hasta cada fecha.'},
  ];
  if(r) {
    lines.push({title:'Promedio · '+r.label,math:r.answered?formatNumber(score(r))+' puntos ÷ '+r.answered+(r.answered===1?' calificación':' calificaciones')+' = '+formatNumber(r.average):'Sin base',
      note:'Se usan solo calificaciones enteras del 1 al 5. Cada aspecto tiene su propia base.'});
    lines.push({title:'Calificaciones de 4 o 5',math:r.answered?positive(r)+' ÷ '+r.answered+' × 100 = '+percent(ratio(positive(r),r.answered)):'Sin base',
      note:'La referencia es la pregunta indicada, sin mezclar sus respuestas con las de otros aspectos.'});
  }
  for(const i of result.indicators) lines.push({title:i.label,math:i.choice.answered?i.count+' ÷ '+i.choice.answered+' × 100 = '+percent(ratio(i.count,i.choice.answered)):'Sin base',
    note:'Se cuentan las opciones «'+i.labels.join('» y «')+'» sobre quienes respondieron esta pregunta.'});
  if(result.vote?.total) {
    const {total,rows}=result.vote;
    for(const row of rows) lines.push({title:'Observaciones · '+row.label,
      math:row.count+' ÷ '+total+' × 100 = '+percent(ratio(row.count,total)),
      note:'Base global sin filtros. Cada encuesta única cuenta una vez, incluso si la observación está vacía.'});
  }
  if(pop.available) lines.push({title:'Población declarada',math:pop.declared===null?'Sin base':'Suma de '+pop.households+(pop.households===1?' hogar':' hogares')+' = '+formatNumber(pop.declared)+(pop.declared===1?' persona':' personas')+'. Media por hogar = '+formatNumber(pop.declared)+' ÷ '+pop.households+' = '+formatNumber(ratio(pop.declared,pop.households)),
    note:'Se suma una sola vez el tamaño declarado de cada hogar. Se omiten los valores ausentes.'});
  if(pop.rows.length) lines.push({title:'Población por edad y sexo',math:pop.breakdown===null?'Sin base':formatNumber(pop.men)+' (hombres) y '+formatNumber(pop.women)+' (mujeres) · Total registrado = '+formatNumber(pop.breakdown),
    note:'Se suman solo las cantidades registradas en cada grupo de edad. Los subtotales de Kobo no se vuelven a sumar. Las diferencias se revisan por hogar.'});
  lines.push({title:'Opciones y omisiones',math:'Porcentaje = respuestas con esa opción ÷ respuestas a la pregunta × 100',
    note:'Cada opción cuenta una vez por envío. En selección múltiple los porcentajes pueden sumar más de 100 %. Los saltos, campos vacíos y opciones sin reconocer se omiten de la base válida.'});
  return lines;
}
