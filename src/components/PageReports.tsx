import React, {createContext, useContext, useLayoutEffect, useMemo, useRef, useState} from 'react';
import {ChartNoAxesCombined, ChevronDown, FileSpreadsheet, FileText, Printer} from 'lucide-react';
import {MODULE_LABELS, type ActiveTab} from '../lib/moduleNavigation';
import type {PageReport, ReportAction} from '../lib/pageReportModel';
import {FileDelivery} from './FileDelivery';

export type {PageReport, ReportTable} from '../lib/pageReportModel';
type Source={read:()=>PageReport|null;priority:number};
type Scope={tab:ActiveTab;organization:string;demo:boolean;scope:string};
const Context=createContext<(Scope & {sources:Set<Source>})|null>(null);

// Una colección nueva al cambiar de usuario, módulo, rol, entorno u organización.
// Los módulos solo preparan el informe bajo demanda, con el estado de la vista confirmada por React.
export function PageReportsProvider({tab,organization,demo,scope,children}:Scope & {children:React.ReactNode}){
  const value=useMemo(()=>({tab,organization,demo,scope,sources:new Set<Source>()}),[tab,organization,demo,scope]);
  return <Context.Provider value={value}>
    <FileDelivery key={JSON.stringify([scope,tab,organization,demo])}/>{children}
  </Context.Provider>;
}

export function usePageReport(read:Source['read'],enabled=true,priority=10){
  const context=useContext(Context);
  const latest=useRef(read);
  useLayoutEffect(()=>{latest.current=read;});
  useLayoutEffect(()=>{
    if(!context||!enabled)return;
    const source={priority,read:()=>latest.current()};
    context.sources.add(source);
    return ()=>{context.sources.delete(source);};
  },[context,enabled,priority]);
}

const actions=[
  {kind:'word',label:'Informe gerencial',detail:'Word editable',icon:FileText},
  {kind:'excel',label:'Descargar datos',detail:'Excel',icon:FileSpreadsheet},
  {kind:'print',label:'Imprimir',detail:'Informe',icon:Printer},
] as const;

export function PageReportMenu({compact=false}:{compact?:boolean}){
  const context=useContext(Context);
  if(!context||context.tab==='login'||(context.tab==='map'&&!compact))return null;
  return <ReportActions key={JSON.stringify([context.scope,context.tab,context.demo,context.organization])} current={context} compact={compact}/>;
}
function ReportActions({current,compact}:{key?:React.Key;current:Scope & {sources:Set<Source>};compact:boolean}){
  const panel=useRef<HTMLDetailsElement>(null);
  const [busy,setBusy]=useState<ReportAction|null>(null);
  const [error,setError]=useState('');
  const activeSource=()=>Array.from(current.sources).sort((a,b)=>a.priority-b.priority).at(-1);
  async function run(action:ReportAction){
    if(busy)return;
    setBusy(action);setError('');
    try{
      const source=activeSource();
      if(!source){setError('Abra una vista con resultados para generar el informe.');return;}
      const {runPageReport}=await import('../lib/pageReportExport');
      if(!panel.current||source!==activeSource())return;
      const data=source.read();
      if(!data||(!data.survey&&!data.metrics?.length&&!data.tables.some(t=>t.rows.length)&&!data.charts?.some(c=>c.points.length))){
        setError('No hay resultados para esta selección. Revise los filtros o espere a que termine la carga.');return;
      }
      const module=MODULE_LABELS[current.tab];
      await runPageReport(action,data,{module,organization:data.organization||current.organization,
        demo:data.demo??current.demo,now:new Date()});
      if(panel.current){
        panel.current.open=false;
        panel.current.querySelector('summary')?.focus({preventScroll:true});
      }
    }catch{
      setError('No se pudo preparar el informe. Inténtelo de nuevo.');
    }finally{setBusy(null);}
  }
  return <details className={'app-popover page-reports'+(compact?' map-reports':'')} ref={panel}
      onToggle={e=>{if(!e.currentTarget.open)setError('');}}>
    <summary aria-label="Informes" title="Informes y descargas"><ChartNoAxesCombined size={18}/><span>Informes</span><ChevronDown size={14}/></summary>
    <div className="app-popover-panel report-options" role="group" aria-label="Informes de la vista actual">
      <strong>{MODULE_LABELS[current.tab]}</strong>
      <p>{current.organization?'Se aplican los filtros de la vista actual.':'Cargando la organización…'}</p>
      {actions.map(({kind,label,detail,icon:Icon})=><button type="button" key={kind} disabled={!!busy||!current.organization}
        onClick={()=>void run(kind)} aria-busy={busy===kind}>
        <Icon size={18} aria-hidden/>{label}<span>{busy===kind?'Preparando…':detail}</span>
      </button>)}
      {error&&<p role="alert">{error}</p>}
    </div>
  </details>;
}
