import React,{useEffect,useMemo,useRef,useState} from 'react';
import {ArrowLeft,ChevronLeft,ChevronRight,MapPin,X} from 'lucide-react';
import {gpsBreakdown,type PointGroup} from '../lib/pointGroups';
import type {TerritoryPoint} from '../lib/territorialMaps';

type NamePage={names:Map<string,string>;loading:boolean;failed:boolean};
type Props={
  group:PointGroup;
  onSelect:(point:TerritoryPoint)=>void;
  onClose:()=>void;
  initialId?:string;
  renderNames?:(ids:string[],children:(value:NamePage)=>React.ReactNode)=>React.ReactNode;
};
const pageSize=6;
const iconButton='grid min-h-11 min-w-11 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-slate-100 hover:bg-slate-800 disabled:opacity-30';

export function BackToRecords({count,onClick}:{count:number;onClick:()=>void}){
  return <button type="button" onClick={onClick} className="flex min-h-11 w-full items-center gap-2 rounded-xl border border-slate-600 bg-slate-900 px-3 text-left text-sm font-semibold text-cyan-200 hover:bg-slate-800">
    <ArrowLeft size={17}/>Volver a la lista ({count})
  </button>;
}

export function PointRecordList({group,onSelect,onClose,initialId,renderNames}:Props){
  const {members}=group;
  const survey=members[0]?.type==='survey';
  const delivery=members[0]?.type==='delivery';
  const info=useMemo(()=>survey?gpsBreakdown(members):null,[survey,members]);
  const [requested,setPage]=useState(()=>Math.floor(Math.max(0,members.findIndex(p=>p.id===initialId))/pageSize));
  const page=Math.min(requested,Math.max(0,Math.ceil(members.length/pageSize)-1));
  const start=page*pageSize;
  const rows=members.slice(start,start+pageSize);
  const scroll=useRef<HTMLDivElement>(null);
  const title=useRef<HTMLHeadingElement>(null);
  useEffect(()=>{title.current?.focus({preventScroll:true});},[]);
  useEffect(()=>{if(scroll.current)scroll.current.scrollTop=0;},[page]);
  const list=({names,loading,failed}:NamePage)=><>
    {rows.map((point,i)=>{
      const order=start+i+1;
      const gps=info?.byId.get(point.id);
      const name=survey?names.get(point.id)||'Envío '+order:point.name;
      return <button type="button" key={point.id} onClick={()=>onSelect(point)}
        className="flex min-h-14 w-full items-center gap-2.5 rounded-xl border border-slate-700 bg-slate-900 p-3 text-left hover:border-cyan-500 focus-visible:ring-2 focus-visible:ring-cyan-300">
        <span className="grid h-8 min-w-8 shrink-0 place-items-center rounded-full bg-slate-800 px-1 text-xs font-bold tabular-nums text-white" style={{border:'2px solid '+(point.color||'#64748b')}}>{order}</span>
        <span className="min-w-0 flex-1 space-y-1 text-xs text-slate-300">
          <strong className="block break-words text-sm text-white">{name}</strong>
          {survey&&<span className="block break-words">{point.name}</span>}
          {point.subtitle&&<span className="block break-words">{point.subtitle}</span>}
          {survey&&<span className={'block font-medium '+(gps?'text-cyan-200':'text-amber-200')}>
            {gps?'GPS '+gps.number+(gps.count>1?' · '+gps.count+' envíos con el mismo GPS':' · 1 envío'):'GPS original sin verificar'}
          </span>}
        </span>
        <ChevronRight size={17} className="shrink-0 text-slate-400" aria-hidden/>
      </button>;
    })}
    {survey&&<p role="status" className="px-1 text-xs leading-relaxed text-slate-400">
      {loading?'Consultando nombres autorizados…':failed?'No se pudieron consultar los nombres. Puede abrir cada ficha por su número de envío.':'Los nombres aparecen cuando la autorización de visita y los permisos de su cuenta lo permiten.'}
    </p>}
  </>;
  return <section aria-label="Registros de la ubicación" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();}}}
    className="flex max-h-full min-h-0 flex-col overflow-hidden rounded-2xl border border-slate-600 bg-slate-950 text-slate-100 shadow-2xl">
    <header className="flex shrink-0 items-center justify-between gap-2 border-b border-slate-700 bg-slate-900 p-3">
      <div className="min-w-0">
        <div className="flex items-center gap-1.5 text-xs font-medium text-cyan-200"><MapPin size={14}/>{survey?'Punto aproximado':'Misma ubicación GPS'}</div>
        <h3 ref={title} tabIndex={-1} className="mt-1 text-lg font-bold outline-none">{group.total} {survey?'envíos':delivery?'participantes':'registros'}</h3>
      </div>
      <button type="button" className={iconButton} aria-label="Cerrar lista de registros" onClick={onClose}><X size={18}/></button>
    </header>
    <div ref={scroll} className="min-h-0 space-y-2 overflow-y-auto overscroll-contain p-3">
      {info&&<div className="space-y-1 text-xs leading-relaxed text-slate-300">
        <p className="font-semibold text-cyan-100">{info.distinct} {info.distinct===1?'GPS original identificado':'GPS originales identificados'}{info.pending>0&&' · '+info.pending+' sin verificar'}</p>
        <p>El punto reúne envíos de la misma zona. Elija un envío para ver su ficha.</p>
      </div>}
      {renderNames?renderNames(rows.map(p=>p.id),list):list({names:new Map(),loading:false,failed:false})}
    </div>
    {members.length>pageSize&&<footer className="flex shrink-0 items-center justify-between gap-2 border-t border-slate-700 px-3 py-2 text-xs">
      <button type="button" className={iconButton} disabled={!page} aria-label="Registros anteriores" onClick={()=>setPage(page-1)}><ChevronLeft size={18}/></button>
      <span aria-live="polite">{start+1}–{start+rows.length} de {members.length}</span>
      <button type="button" className={iconButton} disabled={start+rows.length>=members.length} aria-label="Registros siguientes" onClick={()=>setPage(page+1)}><ChevronRight size={18}/></button>
    </footer>}
  </section>;
}
