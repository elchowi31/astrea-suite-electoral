import {WorkspaceTools} from './WorkspaceTools';
import {usePageReport,type PageReport} from './PageReports';
import React, { useMemo, useState } from 'react';
import { Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { ArrowUpRight, BarChart3, CheckCheck, ChevronDown, CircleHelp, FileText, FilterX, Printer, ShieldCheck, Truck, Users } from 'lucide-react';
import { useOperations } from './operations/OperationsContext';
import { buildManagerDashboard, dashboardMunicipalities, filterDashboard, FINANCIAL_COLORS, PRINT_CATEGORY, scopeDashboard } from '../lib/managerDashboard';
import type { ActiveTab } from './Sidebar';

const number = (n: number) => new Intl.NumberFormat('es-CO', { maximumFractionDigits: 0 }).format(n);
const money = (n: number | null, compact = false) => n === null ? 'Sin base' : new Intl.NumberFormat('es-CO', { style:'currency', currency:'COP', notation:compact?'compact':'standard', maximumFractionDigits:compact?1:0 }).format(n);
const rate = (n: number | null) => n === null ? 'Sin base' : `${n.toLocaleString('es-CO',{maximumFractionDigits:1})}%`;
const tooltipStyle = { backgroundColor:'#0f172a',border:'1px solid #475569',borderRadius:10,color:'#f1f5f9',fontSize:12 };
const axis = {fontSize:11, fill:'#94a3b8'};

type Row = {name:string;value:number;color?:string;target?:number};
function Empty({children='Sin registros para este filtro.'}:{children?:React.ReactNode}) {return <div className="manager-empty"><BarChart3 size={22}/><p>{children}</p></div>;}
function Bars({rows,format=number,targets=false}:{rows:Row[];format?:(n:number)=>string;targets?:boolean}){
  const max=Math.max(1,...rows.flatMap(r=>[r.value,r.target||0]));
  if(!rows.length)return <Empty/>;
  return <div className="manager-bars">{rows.map((r,i)=><div className="manager-bar-row" key={`${r.name}-${i}`}>
    <span className="manager-bar-name" title={r.name}>{r.name}</span><div className="manager-bar-track" aria-hidden="true"><span style={{width:`${Math.min(100,r.value/max*100)}%`,background:r.color||'#22d3ee'}}/>{targets&&!!r.target&&<i style={{left:`${Math.min(99,r.target/max*100)}%`}}/>}</div><span className="manager-bar-number">{format(r.value)}{targets&&<small>{r.target?`Meta ${number(r.target)}`:'Sin meta'}</small>}</span>
  </div>)}</div>;
}
function Panel({title,subtitle,children,action,className=''}:{title:string;subtitle:string;children:React.ReactNode;action?:React.ReactNode;className?:string;key?:React.Key}){
  return <section className={`manager-panel ${className}`} aria-label={title}><div className="manager-panel-head"><div><h2>{title}</h2><p>{subtitle}</p></div>{action}</div>{children}</section>;
}
export function DashboardView({onNavigateTab,dataControls}:{onNavigateTab:(tab:ActiveTab)=>void;dataControls?:React.ReactNode}){
  const data=useOperations();
  const [municipality,setMunicipality]=useState(''),[leaderId,setLeaderId]=useState(''),[days,setDays]=useState(28),[territoryPage,setTerritoryPage]=useState(0),[teamPage,setTeamPage]=useState(0);
  const scoped=useMemo(()=>scopeDashboard(data),[data]);
  const municipalities=dashboardMunicipalities(scoped);
  const selectedMunicipality=municipalities.includes(municipality)?municipality:'';
  const eligibleLeaders=scoped.leaders.filter(l=>!selectedMunicipality||l.municipality===selectedMunicipality);
  const selectedLeader=eligibleLeaders.some(l=>l.id===leaderId)?leaderId:'';
  const filtered=useMemo(()=>filterDashboard(scoped,selectedMunicipality,selectedLeader),[scoped,selectedMunicipality,selectedLeader]);
  const model=useMemo(()=>buildManagerDashboard(filtered,days),[filtered,days]);
  const hasSeries=model.historyRecords>0;
  const open=(tab:ActiveTab,label='Ver módulo')=><button type="button" className="manager-link" onClick={()=>onNavigateTab(tab)} aria-label={`${label}: ${tab}`}>{label}<ArrowUpRight size={14}/></button>;
  const operationalUnavailable=data.loading||!!data.error;
  const cards=[
    {title:'Confirmados',value:number(model.confirmed),detail:`Fichas verificadas · meta ${model.target?number(model.target):'sin definir'}`,icon:CheckCheck,color:'#22d3ee',progress:model.target?model.confirmed/model.target*100:null,progressLabel:'Verificados / meta',tab:'hierarchy_pyramid'},
    {title:'Conversión',value:rate(model.conversion),detail:`Verificados / ${number(model.registered)} registros únicos`,icon:BarChart3,color:'#34d399',progress:model.conversion,progressLabel:'Proporción verificada',tab:'hierarchy_pyramid'},
    {title:'Por verificar',value:number(model.pending),detail:'Fichas pendientes de validación',icon:Users,color:'#a78bfa',progress:model.registered?model.pending/model.registered*100:null,progressLabel:'Proporción pendiente',tab:'hierarchy_pyramid'},
    {title:'Transporte',value:operationalUnavailable?'—':rate(model.coverage),detail:operationalUnavailable?'Esperando datos de operación':model.demand?`${number(model.shortage)} cupos de ida pendientes`:'Sin solicitudes de ida',icon:Truck,color:'#10b981',progress:operationalUnavailable?null:model.coverage,progressLabel:'Cobertura de cupos',tab:'transport'},
    {title:'Costo / confirmado',value:money(model.unitCost,true),detail:'Gastos registrados / fichas verificadas',icon:FileText,color:'#60a5fa',progress:model.spent?model.paid/model.spent*100:null,progressLabel:'Gastos pagados / registrados',tab:'finances'},
    {title:'Litografía',value:money(model.printCost,true),detail:'Material impreso y camisetas',icon:Printer,color:FINANCIAL_COLORS[PRINT_CATEGORY],progress:model.spent?model.printCost/model.spent*100:null,progressLabel:'Participación en el gasto',tab:'finances'},
  ];
  usePageReport(():PageReport=>{
    const groups=(title:string,column:string,rows:Row[])=>({title,columns:[column,'Cantidad'],rows:rows.map(r=>[r.name,r.value])});
    return {
      title:'Tablero principal',
      filters:[selectedMunicipality||'Todos los municipios',eligibleLeaders.find(l=>l.id===selectedLeader)?.fullName||'Todos los líderes','Tendencia de los últimos '+days+' días'],
      note:'Los confirmados son fichas verificadas. El período solo afecta la tendencia. Se excluyeron '+model.duplicates+' duplicados.'+
        (operationalUnavailable?' Los datos de operación no están disponibles.':''),
      metrics:[
        {label:'Registros únicos',value:model.registered},{label:'Confirmados',value:model.confirmed,detail:'Meta de líderes · '+(model.target||'Sin definir')},
        {label:'Por verificar',value:model.pending},{label:'Conversión',value:rate(model.conversion)},
        {label:'Cobertura de transporte',value:operationalUnavailable?'Sin datos':rate(model.coverage)},
        {label:'Costo por confirmado (COP)',value:model.unitCost??'Sin base'},
        {label:'Gasto registrado (COP)',value:model.spent},{label:'Litografía (COP)',value:model.printCost},
      ],
      charts:[{title:'Avance del registro',points:model.funnel.map(r=>[r.name,r.value])},
        {title:'Gasto registrado por rubro (COP)',points:model.categories.map(r=>[r.name,r.value])}],
      tables:[
        {title:'Avance territorial',columns:['Territorio','Registrados','Confirmados','Meta'],rows:model.territoryRows.map(r=>[r.name,r.registered,r.value,r.target||null])},
        {title:'Avance por líder',columns:['Líder','Registrados','Confirmados','Meta'],rows:model.leaderRows.map(r=>[r.name,r.registered,r.value,r.target||null])},
        groups('Embudo electoral','Etapa',model.funnel),
        {title:'Gastos por rubro',columns:['Rubro','Importe (COP)'],rows:model.categories.map(r=>[r.name,r.value])},
        {title:'Presupuesto y ejecución',columns:['Concepto','Importe (COP)'],rows:[['Asignado a líderes',model.budget],['Gasto directo registrado',model.directSpent]]},
        {title:'Litografía por estado',columns:['Estado','Importe (COP)'],rows:model.printRows.map(r=>[r.name,r.value])},
        ...(!operationalUnavailable?[
          groups('Jornadas','Estado',model.eventRows),groups('Solicitudes','Estado',model.requestRows),
          {title:'Transporte de ida',columns:['Solicitados','Reservados','Pendientes'],rows:[[model.demand,model.reserved,model.shortage]]},
        ]:[]),
        {title:'Tendencia por fecha de alta',columns:['Fecha','Registrados','Verificados hoy'],rows:model.daily.map(r=>[r.date,r.registered,r.confirmed])},
      ],
    };
  });
  const pageCount=Math.max(1,Math.ceil(model.territoryRows.length/6)),page=Math.min(territoryPage,pageCount-1);
  const teamCount=Math.max(1,Math.ceil(model.leaderRows.length/6)),team=Math.min(teamPage,teamCount-1);
  const pages=(current:number,count:number,set:(n:number)=>void)=><div className="manager-pages"><button type="button" disabled={current===0} onClick={()=>set(current-1)}>Anterior</button><span>{current+1} / {count}</span><button type="button" disabled={current+1>=count} onClick={()=>set(current+1)}>Siguiente</button></div>;
  return <div className="manager-dashboard" aria-label="Matriz gerencial">
    <h1 className="sr-only">Tablero de indicadores</h1><WorkspaceTools area="header">{open('resources','Solicitudes')}{open('hierarchy_pyramid','Ver registros')}
    <details className="app-popover dashboard-filters"><summary className="compact-button">Filtros{(municipality||leaderId)?" · activos":""}</summary><div className="app-popover-panel"><div className="manager-filters"><label>Municipio<select value={selectedMunicipality} onChange={e=>{setMunicipality(e.target.value);setLeaderId('');setTerritoryPage(0);setTeamPage(0);}}><option value="">Todos los disponibles</option>{municipalities.map(m=><option key={m}>{m}</option>)}</select></label><label>Responsable<select value={selectedLeader} onChange={e=>{setLeaderId(e.target.value);setTerritoryPage(0);setTeamPage(0);}}><option value="">Todos los líderes</option>{eligibleLeaders.map(l=><option key={l.id} value={l.id}>{l.fullName}</option>)}</select></label><label>Período de la tendencia<select value={days} onChange={e=>setDays(Number(e.target.value))}><option value={28}>Últimos 28 días</option><option value={56}>Últimas 8 semanas</option></select></label>{(municipality||leaderId)&&<button type="button" className="manager-link" onClick={()=>{setMunicipality('');setLeaderId('');setTerritoryPage(0);setTeamPage(0);}}><FilterX size={14}/>Limpiar</button>}<details className="manager-definitions"><summary><CircleHelp size={15}/>Cómo leer el tablero</summary><p>Los KPI muestran el acumulado del filtro territorial. El período seleccionado solo cambia el gráfico de tendencia. «Confirmados» son fichas verificadas, no votos emitidos. La conversión es verificados / registros únicos; «Por verificar» no significa indecisión política. Las series reflejan el estado actual de las fichas agrupadas por fecha de alta, no la fecha histórica de su verificación.</p><p>Transporte: cupos reservados / solicitados de ida, por jornada; una persona puede tener varias solicitudes. Se excluyen regresos, rechazos y jornadas canceladas. Litografía conserva el rubro «Material Impreso y Camisetas». Las metas corresponden a líderes; las metas de candidaturas no se suman.</p><p>{model.duplicates} fichas duplicadas excluidas · {model.undatedRecords} fichas sin fecha válida para la serie. Los registros financieros no se editan desde los gráficos: use el módulo correspondiente.</p></details></div></div></details>
    </WorkspaceTools>
    {data.loading&&<p role="status" className="manager-notice">Cargando solicitudes, jornadas y viajes…</p>}{data.error&&<p role="alert" className="manager-error">{data.error} Los indicadores operativos no están disponibles hasta completar la carga.</p>}
    <section className="manager-kpis" aria-label="Indicadores principales">{cards.map(({icon:Icon,...c})=><button type="button" className="manager-kpi" key={c.title} onClick={()=>onNavigateTab(c.tab as ActiveTab)} title={`${c.title}: ${c.detail}. Abrir módulo.`}><div className="manager-kpi-title"><h2>{c.title}</h2><Icon size={17} style={{color:c.color}}/></div><strong className="manager-kpi-value">{c.value}</strong><p>{c.detail}</p><div className="manager-kpi-progress" role="img" aria-label={`${c.progressLabel}: ${rate(c.progress)}`} title={`${c.progressLabel}: ${rate(c.progress)}`}><span style={{width:`${Math.min(100,Math.max(0,c.progress||0))}%`,background:c.color}}/></div><span className="manager-progress-caption">{c.progressLabel}{c.progress===null?' · sin base':''}</span></button>)}</section>
    <div className="manager-primary">
      <Panel title="Meta electoral por territorio" subtitle="Fichas verificadas frente a metas de líderes." className="manager-territory" action={open('leaders')}><Bars rows={model.territoryRows.slice(page*6,page*6+6)} targets/>{pageCount>1&&pages(page,pageCount,setTerritoryPage)}<p className="manager-footnote">Las marcas indican metas; «Sin meta» no equivale a cero avance.</p></Panel>
      <Panel title="Embudo electoral" subtitle="Registros y condiciones documentadas; cada nivel es un subconjunto."><div className="manager-funnel" role="img" aria-label={model.funnel.map(r=>`${r.name}: ${r.value}`).join('. ')}>{model.funnel.map((r,i)=><div key={r.name} className="manager-funnel-row" style={{width:`${100-i*9}%`,background:r.color}}><span>{r.name}</span><strong>{number(r.value)}</strong></div>)}</div><p className="manager-footnote">Último nivel: verificados con consentimiento que no requieren transporte. No certifica asistencia.</p></Panel>
      <Panel title="Cobertura de transporte" subtitle="Reservas sobre solicitudes de ida por jornada." action={open('transport')}>{operationalUnavailable?<Empty>Datos operativos no disponibles.</Empty>:<><div className="manager-gauge" role="img" aria-label={`Cobertura ${rate(model.coverage)}; ${model.reserved} reservados de ${model.demand} solicitados`} style={{background:`conic-gradient(#10b981 ${Math.min(100,model.coverage||0)}%, #1e293b 0)`}}><div><strong>{rate(model.coverage)}</strong><span>COBERTURA</span></div></div><div className="manager-gauge-values"><span><b>{number(model.reserved)}</b>reservados</span><span><b>{number(model.demand)}</b>solicitados</span><span><b className="manager-amber">{number(model.shortage)}</b>pendientes</span></div></>}</Panel>
    </div>
    <div className="manager-secondary">
      <Panel title="Tendencia de confirmación" subtitle="Altas por fecha; verificación actual de cada cohorte.">{hasSeries?<div className="manager-chart" role="img" aria-label={`Altas y fichas verificadas por fecha en ${days} días`}><ResponsiveContainer width="100%" height="100%"><AreaChart data={model.daily} margin={{top:12,right:12,left:-12,bottom:0}}><CartesianGrid vertical={false} stroke="#253147" strokeDasharray="3 4"/><XAxis dataKey="date" tick={axis} minTickGap={38} tickFormatter={v=>v.slice(5)}/><YAxis tick={axis} allowDecimals={false}/><Tooltip contentStyle={tooltipStyle} formatter={(v,name)=>[number(Number(v)),name]}/><Area name="Registrados" dataKey="registered" stroke="#64748b" fill="#64748b" fillOpacity={.04} strokeWidth={1} isAnimationActive={false}/><Area name="Hoy verificados" dataKey="confirmed" stroke="#22d3ee" fill="#22d3ee" fillOpacity={.12} strokeWidth={2} isAnimationActive={false}/></AreaChart></ResponsiveContainer></div>:<Empty>No hay altas en los últimos {days} días. Los KPI conservan el acumulado.</Empty>}<div className="manager-legend"><span><i style={{background:'#64748b'}}/>Registrados</span><span><i style={{background:'#22d3ee'}}/>Hoy verificados</span></div></Panel>
      <Panel title="Composición de costos" subtitle="Rubros y colores del módulo financiero original." action={open('finances')}>{model.spent>0?<div className="manager-costs"><div className="manager-donut" role="img" aria-label={`Gastos registrados ${money(model.spent)}`}><ResponsiveContainer width="100%" height="100%"><PieChart><Pie data={model.categories} dataKey="value" nameKey="name" innerRadius="70%" outerRadius="92%" stroke="none" isAnimationActive={false}>{model.categories.map(r=><Cell key={r.name} fill={r.color}/>)}</Pie><Tooltip formatter={v=>money(Number(v))} contentStyle={tooltipStyle}/></PieChart></ResponsiveContainer><div className="manager-donut-label"><strong>{money(model.spent,true)}</strong><small>REGISTRADO</small></div></div><ul className="manager-cost-list">{model.categories.map(r=><li key={r.name}><i style={{background:r.color}}/><span>{r.name}</span><b title={money(r.value)}>{money(r.value,true)}</b></li>)}</ul></div>:<Empty>No hay gastos registrados para este filtro.</Empty>}</Panel>
    </div>
    <details className="manager-section" open><summary><span><strong>Operación y recursos</strong><small>Presupuesto, impresos, jornadas y responsables</small></span><span className="manager-section-hint">5 gráficos <ChevronDown size={16}/></span></summary><div className="manager-detail-grid">
      <Panel title="Presupuesto y ejecución" subtitle="Asignado a líderes frente a gastos atribuidos a esos líderes." action={open('finances')}><Bars rows={[{name:'Asignado a líderes',value:model.budget,color:'#64748b'},{name:'Gasto directo registrado',value:model.directSpent,color:'#22d3ee'}]} format={n=>money(n,true)}/><p className="manager-footnote">{model.budget?'No incluye gastos compartidos sin responsable.':'Sin presupuesto asignado. No se calcula cumplimiento.'}</p></Panel>
      <Panel title="Litografía y material impreso" subtitle="Importes del rubro original según estado de pago." action={open('finances')} >{model.printCost?<Bars rows={model.printRows} format={n=>money(n,true)}/>:<Empty>Sin gastos de material impreso y camisetas.</Empty>}<p className="manager-footnote">No se estiman cantidades de piezas a partir del gasto.</p></Panel>
      <Panel title="Jornadas operativas" subtitle="Actividades registradas por estado." action={open('resources')}>{operationalUnavailable?<Empty>Datos operativos no disponibles.</Empty>:filtered.events.length?<Bars rows={model.eventRows}/>:<Empty>Sin jornadas en el ámbito seleccionado.</Empty>}</Panel>
      <Panel title="Avance de líderes" subtitle="Fichas verificadas / meta; sin sumar reportes declarados." className="manager-leaders" action={open('leaders')}><Bars rows={model.leaderRows.slice(team*6,team*6+6)} targets/>{teamCount>1&&pages(team,teamCount,setTeamPage)}</Panel>
      <Panel title="Solicitudes por estado" subtitle="Conteo de solicitudes, no de personas." className="manager-requests" action={open('resources')}>{operationalUnavailable?<Empty>Datos operativos no disponibles.</Empty>:filtered.requests.length?<Bars rows={model.requestRows}/>:<Empty>Sin solicitudes en el ámbito seleccionado.</Empty>}</Panel>
    </div></details>
    <div className="manager-footer"><span><ShieldCheck size={14}/>Ámbito y organización activos · {model.duplicates} duplicados excluidos</span><span>Las cifras resumen registros; no representan votos emitidos.</span></div>
  </div>;
}
