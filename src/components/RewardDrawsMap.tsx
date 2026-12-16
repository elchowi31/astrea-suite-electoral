import React,{lazy,Suspense,useCallback,useEffect,useMemo,useState} from 'react';
import {collection,getDocs,limit,orderBy,query} from 'firebase/firestore';
import {MapPinned,RefreshCw} from 'lucide-react';
import {db} from '../lib/firebase';
import {filterRewardEntries,rewardDrawColors,rewardMapPoints,summarizeRewardEntries,type RewardMapDraw,type RewardMapEntry} from '../lib/rewardDrawMap';
import {DeliveryDetails} from './RewardDeliveryPanel';
const DrawsMap=lazy(()=>import('./SatelliteRadarCanvas').then(module=>({default:module.SatelliteRadarCanvas})));
const MAX_DRAWS=25,MAX_ENTRIES=200;
const date=(value?:string)=>{const time=value?new Date(value).getTime():NaN;return Number.isFinite(time)?new Date(time).toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short'}):'—';};

/** Map of every free draw of the organisation: one colour per draw, filters and a card per participant. */
export function RewardDrawsMap({tenantId,draws}:{tenantId:string;draws:RewardMapDraw[]}){
 const [entries,setEntries]=useState<RewardMapEntry[]>([]),[busy,setBusy]=useState(false),[error,setError]=useState(''),[open,setOpen]=useState(false);
 const [drawId,setDrawId]=useState(''),[from,setFrom]=useState(''),[to,setTo]=useState(''),[selectedId,setSelectedId]=useState('');
 const shown=useMemo(()=>draws.slice(0,MAX_DRAWS),[draws]);
 const drawKey=shown.map(draw=>draw.id).join('|');
 const load=useCallback(async()=>{
  setBusy(true);setError('');
  try{
   const lists=await Promise.all(shown.map(async draw=>(await getDocs(query(collection(db,'sorteos_bienestar',draw.id,'participantes'),orderBy('registeredAt','desc'),limit(MAX_ENTRIES)))).docs.map(item=>({...(item.data() as Omit<RewardMapEntry,'id'>),id:item.id} as RewardMapEntry&{tenantId?:string})).filter(item=>item.tenantId===tenantId&&item.drawId===draw.id)));
   setEntries(lists.flat());
  }catch{setError('No se pudieron leer las inscripciones para el mapa.');}
  finally{setBusy(false);}
 // eslint-disable-next-line react-hooks/exhaustive-deps
 },[tenantId,drawKey]);
 useEffect(()=>{setEntries([]);setSelectedId('');setDrawId('');},[tenantId]);
 useEffect(()=>{if(open)void load();},[open,load]);
 const filtered=useMemo(()=>filterRewardEntries(entries,{drawId:drawId||undefined,from:from||undefined,to:to||undefined}),[entries,drawId,from,to]);
 const summary=useMemo(()=>summarizeRewardEntries(filtered),[filtered]);
 const points=useMemo(()=>rewardMapPoints(filtered,shown),[filtered,shown]);
 const colors=useMemo(()=>rewardDrawColors(shown),[shown]);
 useEffect(()=>{setSelectedId(current=>points.some(point=>point.id===current)?current:'');},[points]);
 const selected=filtered.find(entry=>entry.id===selectedId),names=Object.fromEntries(shown.map(draw=>[draw.id,draw.name]));
 const input='mt-1 min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm text-white';
 return <section aria-label="Mapa de participantes de sorteos" className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-4 sm:p-5">
  <div className="flex flex-wrap items-center justify-between gap-3"><div className="flex items-start gap-3"><MapPinned className="mt-1 h-5 w-5 shrink-0 text-cyan-300" aria-hidden="true"/><div><h2 className="text-lg font-semibold">Mapa de participantes</h2><p className="text-xs text-slate-400">Ubicaciones que cada persona compartió con el botón y confirmó para la entrega. Solo sorteos de bienestar; no se cruza con datos electorales.</p></div></div>
   <div className="flex gap-2">{open&&<button type="button" onClick={()=>void load()} disabled={busy} className="min-h-11 rounded-lg border border-slate-600 px-3 text-sm text-slate-200"><RefreshCw className={`mr-1 inline h-4 w-4${busy?' animate-spin':''}`} aria-hidden="true"/>Actualizar</button>}<button type="button" aria-expanded={open} onClick={()=>setOpen(value=>!value)} disabled={!shown.length} className="min-h-11 rounded-lg border border-cyan-700 px-3 text-sm text-cyan-200">{open?'Ocultar mapa':'Ver todos en el mapa'}</button></div></div>
  {!shown.length&&<p className="text-sm text-slate-400">El mapa se activa cuando llegue el primer sorteo.</p>}
  {open&&<>
   <div className="grid gap-3 sm:grid-cols-3">
    <label className="text-xs text-slate-300">Sorteo<select aria-label="Filtrar por sorteo" value={drawId} onChange={event=>setDrawId(event.target.value)} className={input}><option value="">Todos los sorteos ({shown.length})</option>{shown.map(draw=><option key={draw.id} value={draw.id}>{draw.name}</option>)}</select></label>
    <label className="text-xs text-slate-300">Inscritos desde<input type="date" value={from} max={to||undefined} onChange={event=>setFrom(event.target.value)} className={input}/></label>
    <label className="text-xs text-slate-300">Hasta<input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)} className={input}/></label>
   </div>
   {error&&<p role="alert" className="text-sm text-amber-300">{error}</p>}
   <dl className="grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4">
    {([['Inscripciones',summary.total],['En el mapa',summary.withLocation],['Solo dirección escrita',summary.addressOnly],['Sin lugar de entrega',summary.withoutDelivery]] as const).map(([label,value])=><div key={label} className="rounded-lg bg-slate-950 p-2"><dt className="text-slate-400">{label}</dt><dd className="mt-1 text-lg font-semibold text-white">{busy?'…':value}</dd></div>)}
   </dl>
   {!drawId&&shown.length>1&&<ul aria-label="Colores por sorteo" className="flex flex-wrap gap-3 text-xs text-slate-300">{shown.map(draw=><li key={draw.id} className="flex items-center gap-1.5"><span aria-hidden="true" className="h-3 w-3 rounded-full" style={{background:colors[draw.id]}}/>{draw.name}</li>)}</ul>}
   {points.length?<Suspense fallback={<p role="status">Cargando mapa…</p>}><DrawsMap points={points} center={points.find(point=>point.id===selectedId)||points[0]} selectedId={selectedId} onSelectPoint={point=>setSelectedId(point.id)} fitCoordinates={points} fitLabel="Encuadrar participantes" layer="streets" compact/></Suspense>:!busy&&<p className="rounded-xl border border-dashed border-slate-700 p-6 text-center text-sm text-slate-400">Ninguna inscripción de este filtro compartió su ubicación.</p>}
   {selected&&<article aria-label="Ficha del participante" className="rounded-xl bg-slate-950 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-semibold">{selected.participant?.name||'Participante'}</h3><span className="rounded-full px-2 py-0.5 text-xs text-white" style={{background:colors[selected.drawId]}}>{names[selected.drawId]}</span></div><p className="mt-1 text-xs text-slate-400">Inscripción: {date(selected.registeredAt)}{selected.delivery?.location&&<> · Ubicación tomada: {date(selected.delivery.location.capturedAt)}</>}</p><div className="mt-1 text-xs text-slate-300">{selected.participant?.phone&&<span>+{selected.participant.phone} </span>}{selected.participant?.email&&<span>{selected.participant.email}</span>}</div><div className="mt-3"><DeliveryDetails delivery={selected.delivery}/></div></article>}
   {draws.length>MAX_DRAWS&&<p className="text-xs text-slate-500">Se muestran los {MAX_DRAWS} sorteos más recientes y hasta {MAX_ENTRIES} inscripciones de cada uno.</p>}
  </>}
 </section>;
}
