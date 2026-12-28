import {usePageReport} from './PageReports';
import {routeDateTime} from '../lib/routePresentation';
import React,{useEffect,useMemo,useState} from 'react';
import {subscribeToCollection} from '../lib/firebase';
import type {UserProfile} from '../types';
import type {AssignedRoute,RouteSample} from '../lib/routeTracking';
import {recordedTrackLayers} from '../lib/recordedTrack';
import {liveCommunicationAt,liveStatus,recentLiveClosures,staleAlerts,visibleLivePositions,type LivePosition,type LiveStatus} from '../lib/livePosition';
import type {TerritoryPoint} from '../lib/territorialMaps';
import {SatelliteRadarCanvas} from './SatelliteRadarCanvas';

const tone:Record<LiveStatus,string>={'en-vivo':'text-emerald-300','en-reposo':'text-sky-300','demorado':'text-amber-300','sin-senal':'text-rose-300'};
const label:Record<LiveStatus,string>={'en-vivo':'En movimiento','en-reposo':'En reposo','demorado':'Demorado','sin-senal':'Sin señal'};
const ago=(ms:number)=>ms<60000?`hace ${Math.max(0,Math.round(ms/1000))} s`:ms<3600000?`hace ${Math.round(ms/60000)} min`:`hace ${Math.round(ms/3600000)} h`;

/** Centro de monitoreo: posición actual de cada integrante en recorrido, actualizada en tiempo real por Firestore. */
export function LiveMonitorPanel({tenantId,routes,members,onOpenRoute}:{tenantId:string;routes:AssignedRoute[];members:UserProfile[];onOpenRoute?:(id:string)=>void}){
  const [positions,setPositions]=useState<LivePosition[]>([]);const [now,setNow]=useState(Date.now());const [focus,setFocus]=useState('');
  useEffect(()=>subscribeToCollection<LivePosition>('posiciones_actuales',setPositions,[],tenantId),[tenantId]);
  useEffect(()=>{const timer=setInterval(()=>setNow(Date.now()),5000);return()=>clearInterval(timer);},[]);
  const scopedRoutes=useMemo(()=>routes.filter(route=>route.tenantId===tenantId),[routes,tenantId]);
  const routeOf=(id:string)=>scopedRoutes.find(route=>route.id===id);
  const visible=useMemo(()=>visibleLivePositions(tenantId,scopedRoutes,positions,now),[tenantId,scopedRoutes,positions,now]);
  const alerts=useMemo(()=>staleAlerts(scopedRoutes,visible,now),[scopedRoutes,visible,now]);
  const pending=alerts.filter(alert=>alert.reason==='sin-datos');
  const lost=alerts.filter(alert=>alert.reason==='sin-senal');
  const closures=useMemo(()=>recentLiveClosures(tenantId,scopedRoutes,now),[tenantId,scopedRoutes,now]);
  const name=(uid:string)=>members.find(member=>member.tenantId===tenantId&&member.uid===uid)?.displayName||uid.slice(0,8);
  const points:TerritoryPoint[]=visible.map(item=>({id:`live-${item.id}`,recordId:item.routeId,type:'vehicle',name:name(item.userId),subtitle:`${label[liveStatus(item,now)]} · GPS ${ago(now-item.capturedAtMillis)}${item.battery!==null?` · batería ${item.battery}%`:''}`,municipality:'',status:routeOf(item.routeId)?.name||'',latitude:item.latitude,longitude:item.longitude,capturedAt:item.capturedAt}));
  const focused=visible.find(item=>item.id===focus)||visible[0];
  const [samples,setSamples]=useState<RouteSample[]>([]);
  useEffect(()=>{setSamples([]);if(!focused?.routeId)return;return subscribeToCollection<RouteSample>('puntos_recorrido',setSamples,[],tenantId,{field:'routeId',value:focused.routeId});},[tenantId,focused?.routeId]);
  const trace=useMemo(()=>focused?recordedTrackLayers(routeOf(focused.routeId),samples.filter(sample=>
    sample.tenantId===tenantId && sample.routeId===focused.routeId && sample.userId===focused.userId
  )):[],[tenantId,focused?.routeId,focused?.userId,scopedRoutes,samples]);
  const counts=visible.reduce((sum,item)=>{sum[liveStatus(item,now)]++;return sum;},{'en-vivo':0,'en-reposo':0,'demorado':0,'sin-senal':0} as Record<LiveStatus,number>);
  usePageReport(()=>{
    if(!visible.length&&!alerts.length&&!closures.length)return null;
    return {title:'Monitoreo en vivo',
      metrics:[{label:'Reportes visibles',value:visible.length},{label:'Sin recepción',value:pending.length},
        {label:'Sin señal',value:counts['sin-senal']},{label:'Sesiones finalizadas en 12 h',value:closures.length}],
      tables:[
        {title:'Estado de la señal',columns:['N.º','Estado','Última comunicación','Última coordenada GPS','Precisión (m)'],
          rows:visible.map((p,i)=>[i+1,label[liveStatus(p,now)],routeDateTime(liveCommunicationAt(p),true),routeDateTime(p.capturedAtMillis,true),Math.round(p.accuracy)])},
        {title:'Sesiones en curso sin reporte reciente',columns:['N.º','Estado','Última comunicación'],
          rows:alerts.map((a,i)=>[i+1,a.reason==='sin-datos'?'Sin recepción':'Sin señal',a.lastAt?routeDateTime(Date.parse(a.lastAt),true):'Sin registro'])},
        {title:'Cierres en las últimas 12 horas',columns:['N.º','Estado','Hora de cierre'],
          rows:closures.map((item,i)=>[i+1,'Sesión finalizada',routeDateTime(item.finishedAtMillis,true)])},
      ],note:'Horas de Colombia. El estado corresponde a la última comunicación. Cada cierre indica el fin de una sesión, sin precisar la causa.'};
  });
  return <section aria-label="Monitoreo en vivo" className="space-y-3 rounded-2xl border border-cyan-800 bg-slate-900 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><h3 className="font-bold text-white">Monitoreo en vivo</h3>
      <p className="text-xs text-slate-400"><span className="text-emerald-300">{counts['en-vivo']} en movimiento</span> · {counts['en-reposo']} en reposo · <span className="text-amber-300">{counts.demorado} demorados</span> · <span className="text-rose-300">{counts['sin-senal']} sin señal</span> · se actualiza solo</p></div>
    {pending.length>0&&<section aria-label="Sesiones sin recepción" className="rounded-xl border border-amber-700 bg-amber-950/40 p-3 text-sm text-amber-100">
      <h4 className="font-semibold">Sin recepción · {pending.length}</h4>
      <p className="text-xs">La sesión figura en curso y aún no hay un reporte GPS disponible.</p>
      <ul className="mt-2 space-y-1">{pending.map(alert=><li key={alert.routeId} className="break-words">{alert.employee} · {alert.route}</li>)}</ul>
    </section>}
    {lost.length>0&&<section aria-label="Sesiones sin señal" className="rounded-xl border border-rose-700 bg-rose-950/40 p-3 text-sm text-rose-100">
      <h4 className="font-semibold">Sin señal · {lost.length}</h4>
      <p className="text-xs">La sesión sigue en curso. Han pasado más de cinco minutos desde la última comunicación.</p>
      <ul className="mt-2 space-y-1">{lost.map(alert=><li key={alert.routeId} className="break-words">{alert.employee} · {alert.route} · {ago(now-Date.parse(alert.lastAt!))}</li>)}</ul>
    </section>}
    {closures.length>0&&<details open className="min-w-0 rounded-xl border border-slate-600 bg-slate-900 p-3 text-sm text-slate-200">
      <summary className="min-h-11 cursor-pointer py-3 font-semibold">Cierres en las últimas 12 horas · {closures.length}</summary>
      <ul className="max-h-52 space-y-2 overflow-y-auto overscroll-contain" aria-label="Sesiones finalizadas" tabIndex={0}>
        {closures.map(item=><li key={item.routeId} className="break-words">
          <strong>{name(item.userId)}</strong> · Sesión finalizada
          <time className="block text-xs text-slate-300" dateTime={new Date(item.finishedAtMillis).toISOString()}>{routeDateTime(item.finishedAtMillis,true)} · hora de Colombia</time>
        </li>)}
      </ul>
    </details>}
    {visible.length?<>
      <SatelliteRadarCanvas center={focused} points={points} selectedId={focused?`live-${focused.id}`:undefined} onSelectPoint={point=>setFocus(point.id.replace(/^live-/,''))} route={focused?routeOf(focused.routeId)?.route.geometry||[]:[]} geographicLayers={trace}/>
      <p className="text-xs text-amber-200">La línea ámbar muestra el recorrido registrado. La hora de la coordenada indica cuándo se obtuvo ese punto.</p>
      <div className="grid gap-3 lg:grid-cols-2">{visible.map(item=>{const status=liveStatus(item,now),assigned=routeOf(item.routeId);return <article key={item.id} className={`min-w-0 space-y-3 rounded-xl border p-4 ${focused?.id===item.id?'border-cyan-600 bg-cyan-950/30':'border-slate-700 bg-slate-950'}`}>
        <div className="flex flex-wrap justify-between gap-2"><h4 className="break-words font-bold text-white">{name(item.userId)}</h4><span className={`text-sm ${tone[status]}`}>{label[status]}</span></div>
        <dl className="grid gap-2 text-sm text-slate-300">
          <div><dt className="text-xs text-slate-400">Última comunicación · {ago(now-liveCommunicationAt(item))}</dt>
            <dd>{routeDateTime(liveCommunicationAt(item),true)}</dd></div>
          <div><dt className="text-xs text-slate-400">Última coordenada GPS · {ago(now-item.capturedAtMillis)}</dt>
            <dd>{routeDateTime(item.capturedAtMillis,true)} · precisión de {Math.round(item.accuracy)} m</dd></div>
        </dl>
        <p className="text-sm text-slate-400">{item.speed!==null?`${Math.round(item.speed*3.6)} km/h`:'Velocidad sin reporte'}{item.battery!==null?` · batería ${item.battery}%`:''}</p>
        <div className="flex flex-wrap gap-2"><button type="button" onClick={()=>setFocus(item.id)} className="min-h-12 rounded-xl border border-slate-600 px-4 py-3 text-sm text-white">Centrar persona</button>{assigned&&onOpenRoute&&<button type="button" onClick={()=>onOpenRoute(assigned.id)} className="min-h-12 rounded-xl bg-cyan-500 px-4 py-3 text-sm font-bold text-slate-950">Ver detalle del recorrido</button>}</div>
      </article>;})}</div>
      <p className="text-xs text-slate-500">Horas de Colombia. El estado se calcula desde la última comunicación. Pasados 90 segundos aparece «Demorado» y después de 5 minutos, «Sin señal». En reposo el teléfono puede informar su estado sin actualizar la coordenada.</p>
    </>:<p className="text-sm text-slate-400">{closures.length||pending.length?'No hay posiciones disponibles en el mapa.':'Las posiciones aparecerán cuando un integrante active el seguimiento y su dispositivo envíe una lectura GPS válida.'}</p>}
  </section>;
}
