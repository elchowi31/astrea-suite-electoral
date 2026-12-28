import React, {useMemo, useState} from 'react';
import {Bar, CartesianGrid, ComposedChart, Line, ResponsiveContainer, Tooltip, XAxis, YAxis} from 'recharts';
import {compareGroups, displayLabel, formatNumber as num, percent, positive, ratio, score,
  type Prepared, type Scale, type SurveyAnalysis} from '../../lib/surveyAnalytics';
import {normalizeKeyText} from '../../lib/surveys';

type AnalysisProps={result:SurveyAnalysis};
const palette=['#fb7185','#fb923c','#fbbf24','#38bdf8','#34d399'];
const pct=(value:number,total:number)=>percent(ratio(value,total));
const day=(iso:string)=>iso.split('-').reverse().join('/');
const cssWidth=(part:number|null,total:number)=>total&&part?part/total*100+'%':'0%';

function Panel({title,subtitle,children}:{title:string;subtitle?:string;children:React.ReactNode}){
  return <section className="manager-panel" aria-label={title}>
    <div className="manager-panel-head"><div><h2>{title}</h2>{subtitle&&<p>{subtitle}</p>}</div></div>
    {children}
  </section>;
}

/** En móvil cada fila se lee como una ficha, manteniendo encabezados accesibles. */
function Table({name,columns,rows}:{name:string;columns:string[];rows:(string|number)[][]}){
  return <details className="survey-table"><summary>Ver tabla · {name}</summary>
    <table aria-label={name}>
      <thead><tr>{columns.map(c=><th scope="col" key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map(([label,...cells],i)=><tr key={i}>
        <th scope="row">{label}</th>{cells.map((cell,j)=><td key={j} data-label={columns[j+1]}>{cell}</td>)}
      </tr>)}</tbody>
    </table>
  </details>;
}

function Bars({items}:{items:{label:string;value:string;part:number|null;max:number;color?:string}[]}){
  return <ul className="survey-bars">{items.map(({label,value,part,max,color},index)=><li key={index}>
    <div className="survey-line"><span>{label}</span><strong>{value}</strong></div>
    <div className="manager-bar-track" aria-hidden><span style={{width:cssWidth(part,max),background:color||'#22d3ee'}}/></div>
  </li>)}</ul>;
}

function Ratings({ratings,overall}:{ratings:Scale[];overall:Scale}){
  const [name,setName]=useState('');
  const scale=ratings.find(q=>q.name===name)??overall;
  return <>
    <Panel title="Calificación por aspecto" subtitle="Promedio sobre 5 y número de notas válidas en cada aspecto.">
      <Bars items={ratings.map(q=>({label:displayLabel(q),value:q.answered?num(q.average)+' · n = '+q.answered:'Sin base',part:q.average,max:5,color:q===overall?'#34d399':undefined}))}/>
      <Table name="Aspectos" columns={['Aspecto','Base','Puntos','Promedio','Notas 4 y 5','% 4 y 5']}
        rows={ratings.map(q=>[displayLabel(q),q.answered,score(q),num(q.answered?q.average:null),positive(q),pct(positive(q),q.answered)])}/>
    </Panel>
    <Panel title="Distribución de notas" subtitle={'Referencia del tablero · '+displayLabel(overall)}>
      <label>Aspecto<select className="compact-input" value={scale.name} onChange={e=>setName(e.target.value)}>
        {ratings.map(q=><option value={q.name} key={q.name}>{displayLabel(q)}</option>)}
      </select></label>
      <div className="survey-highlight">
        <strong>{pct(positive(scale),scale.answered)}</strong>
        <span>con nota 4 o 5 · {positive(scale)} de {scale.answered}</span>
      </div>
      <Bars items={scale.counts.map(c=>({label:c.label,value:c.count+' · '+pct(c.count,scale.answered),part:c.count,max:scale.answered,color:palette[Number(c.value)-1]}))}/>
      <Table name="Notas" columns={['Calificación','Frecuencia','Base','Porcentaje']}
        rows={scale.counts.map(c=>[c.label,c.count,scale.answered,pct(c.count,scale.answered)])}/>
    </Panel>
  </>;
}

function Timeline({result}:{result:SurveyAnalysis}){
  const {timeline,undated}=result;
  const tick={fill:'#b6c5dc',fontSize:11};
  return <Panel title="Evolución de respuestas" subtitle={'Días con respuestas · '+undated+' sin fecha válida fuera de la serie.'}>
    {!timeline.length?<p className="manager-empty">No hay fechas válidas para este segmento.</p>:<>
      <div className="manager-chart">
        <ResponsiveContainer width="100%" height="100%" minWidth={0}>
          <ComposedChart data={timeline} margin={{left:0,right:18,top:15,bottom:0}}>
            <CartesianGrid vertical={false} stroke="#2b3b54" strokeDasharray="3 4"/>
            <XAxis dataKey="date" tickFormatter={v=>day(v).slice(0,5)} minTickGap={22} tick={tick}/>
            <YAxis allowDecimals={false} tick={tick} width={34}/>
            <Tooltip labelFormatter={value=>day(String(value))} contentStyle={{background:'#071224',border:'1px solid #41516a',borderRadius:8}} cursor={{fill:'#23304a'}}/>
            <Bar name="Del día" dataKey="count" maxBarSize={48} fill="#38bdf8" radius={[5,5,0,0]} isAnimationActive={false}/>
            <Line name="Acumuladas" dataKey="cumulative" stroke="#34d399" dot={{r:3,fill:'#34d399'}} strokeWidth={2} isAnimationActive={false}/>
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="manager-legend"><span><i style={{background:'#38bdf8'}}/>Del día</span><span><i style={{background:'#34d399'}}/>Acumuladas</span></div>
      <p className="survey-caption">{day(timeline[0].date)}{timeline.length>1?' — '+day(timeline.at(-1)!.date):''} · {timeline.at(-1)!.cumulative} en total</p>
      <Table name="Evolución" columns={['Fecha','Del día','Acumuladas']} rows={timeline.map(t=>[day(t.date),t.count,t.cumulative])}/>
    </>}
  </Panel>;
}

function Comparison({base,result}:AnalysisProps & {base:Prepared}){
  const [name,setName]=useState(base.dimensions[0]?.q.name||'');
  const [rating,setRating]=useState('');
  const q=base.dimensions.find(d=>d.q.name===name)?.q;
  const scale=result.ratings.find(r=>r.name===rating)??result.overall;
  const rows=useMemo(()=>compareGroups(result,q,scale),[result,q,scale]);
  return <Panel title="Comparar segmentos" subtitle="Las barras muestran cuántas respuestas del segmento pertenecen a cada grupo.">
    <div className="survey-fields">
      <label>Agrupar por<select className="compact-input" value={q?.name||''} onChange={e=>setName(e.target.value)}>
        <option value="">Origen</option>
        {base.dimensions.map(({q})=><option key={q.name} value={q.name}>{displayLabel(q)}</option>)}
      </select></label>
      {scale&&<label>Comparar notas de<select className="compact-input" value={scale.name} onChange={e=>setRating(e.target.value)}>
        {result.ratings.map(r=><option key={r.name} value={r.name}>{displayLabel(r)}</option>)}
      </select></label>}
    </div>
    {q?.type==='multiple'&&<p className="survey-caption">Una respuesta puede pertenecer a varios grupos.</p>}
    <Bars items={rows.map(row=>({label:row.label,part:row.count,max:result.count,color:'#818cf8',
      value:'n = '+row.count+(scale?' · Media '+num(ratio(row.sum,row.answered))+' ('+row.answered+(row.answered===1?' nota)':' notas)'):' · '+pct(row.count,result.count))}))}/>
    {scale&&<p className="survey-caption">Cada media divide los puntos del grupo por sus notas válidas. El porcentaje de notas 4 y 5 usa esa misma base.</p>}
    <Table name="Segmentos" columns={['Grupo','Respuestas','% del segmento',...(scale?['Notas','Puntos','Media','Notas 4 y 5','% 4 y 5']:[])]}
      rows={rows.map(row=>[row.label,row.count,pct(row.count,result.count),...(scale?[row.answered,row.sum,num(ratio(row.sum,row.answered)),row.positive,pct(row.positive,row.answered)]:[])])}/>
  </Panel>;
}

function Population({result:{population:pop}}:AnalysisProps){
  const max=pop.rows.reduce((n,r)=>Math.max(n,r.total??0),1);
  return <Panel title="Población por edad y sexo" subtitle={'Total declarado · '+num(pop.declared)+'  /  Total desglosado · '+num(pop.breakdown)}>
    <div className="manager-legend"><span><i style={{background:'#38bdf8'}}/>Hombres · {num(pop.men)}</span><span><i style={{background:'#c4b5fd'}}/>Mujeres · {num(pop.women)}</span></div>
    <ul className="survey-bars">{pop.rows.map((r,i)=><li key={i}>
      <div className="survey-line"><span>{r.name}</span><strong>{num(r.total)}</strong></div>
      <div className="manager-bar-track" aria-hidden>
        <span style={{width:cssWidth(r.men,max),background:'#38bdf8'}}/><span style={{width:cssWidth(r.women,max),background:'#c4b5fd'}}/>
      </div>
    </li>)}</ul>
    <p className="survey-caption">Cada barra suma hombres y mujeres del grupo. «Sin base» indica que no se informó la cantidad.</p>
    <Table name="Edad y sexo" columns={['Edad','Hombres','Mujeres','Total']} rows={pop.rows.map(r=>[r.name,num(r.men),num(r.women),num(r.total)])}/>
  </Panel>;
}

function Explorer({result}:AnalysisProps) {
  const [name,setName]=useState('');
  const stats=result.stats;
  const q=stats.find(item=>item.name===name)??result.indicators[0]?.choice??result.choices[0]??result.overall??stats[0];
  if(!q)return null;
  return <Panel title="Resultados por pregunta">
    <label>Pregunta<select className="compact-input" value={q.name} onChange={e=>setName(e.target.value)}>
      {stats.map(item=><option key={item.name} value={item.name}>{item.label}</option>)}
    </select></label>
    <h3>{q.label}</h3>
    <p className="survey-caption">Base válida · {q.answered} de {result.count} ({pct(q.answered,result.count)}) · Sin respuesta válida o con salto · {result.count-q.answered}</p>
    {(q.kind==='choice'||q.kind==='rating')&&<>
      <Bars items={q.counts.map(c=>({label:c.label,value:c.count+' · '+pct(c.count,q.answered),part:c.count,max:q.answered}))}/>
      <p>{q.answered?'Frecuencia ÷ '+q.answered+' × 100.':'Sin base.'} {q.kind==='choice'&&q.multiple&&'Cada opción se cuenta una vez por envío. La suma puede superar el 100 %.'}</p>
      <Table name="Frecuencias" columns={['Opción','Frecuencia','Base','Porcentaje']} rows={q.counts.map(c=>[c.label,c.count,q.answered,pct(c.count,q.answered)])}/>
    </>}
    {q.kind==='number'&&<p>{q.answered?'Media = '+num(q.sum)+' ÷ '+q.answered+' = '+num(q.average)+' · Mínimo '+num(q.min)+' · Máximo '+num(q.max):'Sin base'}</p>}
    {q.kind==='text'&&(q.name==='observaciones_generales'&&result.vote?.total?
      <button type="button" className="manager-link" onClick={()=>document.getElementById('survey-vote-summary')?.focus()}>
        Ver el gráfico global de menciones de voto
      </button>:<p>Solo se cuenta la presencia de una respuesta. Se omite el contenido escrito.</p>)}
    {q.kind==='date'&&<p>{q.answered?'Período del '+day(q.first)+' al '+day(q.last):'Sin base'}</p>}
  </Panel>;
}

function FieldCoverage({result:{coverage,count}}:AnalysisProps){
  const [query,setQuery]=useState('');
  const [section,setSection]=useState('');
  if(!coverage?.length)return null;
  const sections=[...new Set(coverage.map(item=>item.section).filter(Boolean))];
  const terms=normalizeKeyText(query).split(' ').filter(Boolean);
  const visible=coverage.filter(row=>{
    if(section&&row.section!==section)return false;
    const text=normalizeKeyText([row.name,row.label,row.section].join(' '));
    return terms.every(term=>text.includes(term));
  });
  return <section className="manager-panel survey-coverage" aria-labelledby="survey-coverage-title">
    <div className="survey-line">
      <h2 id="survey-coverage-title">Cobertura de todos los campos</h2>
      <span role="status">{num(visible.length)} de {num(coverage.length)} campos</span>
    </div>
    <p>El porcentaje indica cuántas de las {num(count)} encuestas consideradas tienen dato en cada campo. Incluye en la base los saltos del formulario.</p>
    <div className="survey-fields">
      <label>Sección<select className="compact-input" value={section} onChange={e=>setSection(e.target.value)}>
        <option value="">Todas las secciones</option>
        {sections.map(s=><option key={s} value={s}>{s}</option>)}
      </select></label>
      <label>Buscar campo<input type="search" className="compact-input" placeholder="Ej. observaciones" value={query} onChange={e=>setQuery(e.target.value)}/></label>
    </div>
    {!visible.length?<p role="status">No hay campos que coincidan con esta búsqueda.</p>:
      <div className="survey-coverage-scroll" role="region" aria-label="Tabla de cobertura por campo" tabIndex={0}>
        <table aria-label="Campos del formulario y proporción con dato">
          <thead><tr><th scope="col">Campo y sección</th><th scope="col">Con dato</th><th scope="col">Cobertura</th></tr></thead>
          <tbody>{visible.map(item=><tr key={item.name}>
            <th scope="row">{item.label}{item.section&&<small>{item.section}</small>}</th>
            {item.answered===null?<td colSpan={2}>Reservado</td>:<>
              <td>{num(item.answered)}</td>
              <td><div className="survey-coverage-share"><span aria-hidden="true"><span style={{width:cssWidth(item.answered,count)}}/></span>
                {pct(item.answered,count)}</div></td>
            </>}
          </tr>)}</tbody>
        </table>
      </div>}
    {coverage.some(row=>row.answered===null)&&<p>Los campos reservados no se importan. Su cobertura se desconoce.</p>}
  </section>;
}

export function SurveyCharts({base,result}:AnalysisProps & {base:Prepared}){
  return <><div className="survey-grid">
    {result.overall&&<Ratings ratings={result.ratings} overall={result.overall}/>}
    <Comparison base={base} result={result}/>
    <Timeline result={result}/>
    {!!result.population.rows.length&&<Population result={result}/>}
    <Explorer result={result}/>
  </div><FieldCoverage result={result}/></>;
}
