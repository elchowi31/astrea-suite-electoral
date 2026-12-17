import React, {useEffect, useMemo, useState} from 'react';
import {collection, onSnapshot, query, where} from 'firebase/firestore';
import {X} from 'lucide-react';
import {authenticatedFetch,db} from '../lib/firebase';
import {ticketLabel,entriesWithPending,type PendingRegistration,isFreeDraw, type Draw, type Entry} from '../lib/rewardMap';
import {groupMapMarkers, pointsAtSameLocation, type TerritoryPoint} from '../lib/territorialMaps';
import type {Tenant, UserProfile} from '../types';
import {prizeRoster,markerPriority,matchesPrizeFilter,type PrizeFilter,type PrizeReceipt} from '../lib/prizeRoster';
import {MemberDetails,PrizeSummary,RegistrationSummary} from './PrizeDelivery';

const button = 'min-h-11 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';
export const canMapDraws = (user: Pick<UserProfile,'role'>, readOnly:boolean) => user.role === 'AdminGlobal' && !readOnly;
type Batch = {drawId:string; entries?:Entry[]; receipts?:PrizeReceipt[]; error?:string};
export const filters:[PrizeFilter,string][]=[['all','Todos'],['winners','Ganadores'],['pending','Pendientes'],['delivered','Entregados'],['review','Revisar']];

// El webhook es la vía inmediata. Al entrar o recuperar visibilidad, comprobar también
// las altas que Sorteapp aún tiene en espera. Un solo ciclo por vista, sin sondeo en segundo plano.
function usePendingRecovery(enabled:boolean,uid:string) {
  const [notice,setNotice]=useState('');
  const [waiting,setWaiting]=useState<PendingRegistration[]>([]);
  useEffect(()=>{
    setNotice('');setWaiting([]);
    if(!enabled)return;
    let disposed=false,busy=false,timeout:number|undefined;
    const controller=new AbortController();
    async function refresh(){
      if(disposed||busy||document.hidden||!navigator.onLine)return;
      window.clearTimeout(timeout);
      busy=true;
      try {
        const res=await authenticatedFetch('/api/sorteapp-rewards',{
          method:'POST',headers:{'x-sorteapp-view':'reconcile'},body:'{}',
          signal:controller.signal,cache:'no-store',
        });
        if(res.status===503 && (await res.clone().json().catch(()=>null))?.error?.includes('no está activada')){if(!disposed){setWaiting([]);setNotice('');}return;}
        if(!res.ok)throw new Error();
        const result=await res.json();
        if(disposed)return;
        const incoming:PendingRegistration[]=result.waiting||[];
        setWaiting(incoming);
        const issue=result.issue?' · '+result.issue:'';
        setNotice(incoming.length
          ?'Hay inscripciones de Sorteapp en espera de guardado'+issue+'.'
          :result.errors||result.rejected?'Hay avisos sin confirmar'+issue+'. Se volverá a consultar automáticamente.'
          :result.more?'Sorteapp tiene más avisos en espera de envío.':'');
      }catch{
        if(!disposed){
          setWaiting([]);
          setNotice('No se pudo comprobar la cola de Sorteapp. Se reintentará automáticamente.');
        }
      }finally{
        busy=false;
        if(!disposed)timeout=window.setTimeout(refresh,45000);
      }
    }
    void refresh();
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('online',refresh);
    return ()=>{
      disposed=true;
      controller.abort();
      window.clearTimeout(timeout);
      document.removeEventListener('visibilitychange',refresh);
      window.removeEventListener('online',refresh);
    };
  },[enabled,uid]);
  return {recoveryNotice:notice,waiting};
}

// Solo se leen participaciones del sorteo abierto. No se conserva una copia al cambiar de vista.
function usePrivateQueue(enabled:boolean,uid:string){
  const [epoch,setEpoch]=useState(0);
  const [queue,setQueue]=useState<{draw:Draw|null;entries:Entry[]}|null>(null);
  const [queueError,setError]=useState('');
  useEffect(()=>{
    setQueue(null);setError('');
    if(!enabled)return;
    let disposed=false,busy=false,timer:number|undefined;
    const controller=new AbortController();
    async function poll(){
      if(disposed||busy||document.hidden||!navigator.onLine)return;
      window.clearTimeout(timer);busy=true;
      try{
        const response=await authenticatedFetch('/api/community/draws',{
          method:'POST',body:JSON.stringify({action:'pending'}),signal:controller.signal,cache:'no-store'});
        if(!response.ok)throw new Error();
        const data=await response.json();
        if(!disposed){setQueue(data);setError('');}
      }catch{
        if(!disposed)setError('No se pudo consultar la cola privada. Los totales pueden estar incompletos. Se volverá a intentar.');
      }finally{
        busy=false;
        if(!disposed)timer=window.setTimeout(poll,45000);
      }
    }
    void poll();
    document.addEventListener('visibilitychange',poll);
    window.addEventListener('online',poll);
    return ()=>{disposed=true;window.clearTimeout(timer);controller.abort();document.removeEventListener('visibilitychange',poll);window.removeEventListener('online',poll);};
  },[enabled,uid,epoch]);
  return {queue,queueError,refreshPrivateQueue:()=>setEpoch(x=>x+1)};
}

export function useRewardMapLayer(active:boolean, user:UserProfile, readOnly:boolean, home:string, tenants:Tenant[]) {
  const enabled = active && canMapDraws(user,readOnly);
  const {recoveryNotice,waiting:external}=usePendingRecovery(enabled,user.uid);
  const {queue,queueError,refreshPrivateQueue}=usePrivateQueue(enabled,user.uid);
  const waiting=useMemo(()=>queue?.draw?[...external,...queue.entries.map(entry=>({entry,draw:queue.draw!}))]:external,[queue,external]);
  const [filter,setFilter]=useState<PrizeFilter>('all');
  const [draws,setDraws] = useState<Draw[] | null>(null);
  const [chosen,setChosen] = useState('');
  const [error,setError] = useState('');
  const [batch,setBatch] = useState<Batch | null>(null);
  const [selectedId,setSelectedId] = useState('');
  useEffect(() => {
    setDraws(null); setError(''); setSelectedId('');
    if (!enabled) return;
    const ref=collection(db,'sorteos_bienestar');
    return onSnapshot(ref, {includeMetadataChanges:true}, snapshot => {
      if (snapshot.metadata.fromCache) {setDraws(null); return;}
      const rows = snapshot.docs.map(doc => ({...doc.data(),id:doc.id} as Draw)).filter(isFreeDraw);
      setDraws(rows.sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
    }, () => {setDraws([]); setError('No se pudieron consultar los sorteos.');});
  }, [enabled,home,user.uid]);
  const available = useMemo(() => {
    if(!draws||error)return [];
    const all=new Map<string,Draw>(draws.map((draw:Draw)=>[draw.id,draw] as const));
    if(queue?.draw&&all.get(queue.draw.id)?.tenantId===queue.draw.tenantId&&isFreeDraw(queue.draw))all.set(queue.draw.id,queue.draw);
    for(const {draw} of waiting)if(!all.has(draw.id)&&isFreeDraw(draw))all.set(draw.id,draw);
    return [...all.values()].filter(item=>tenants.some(t=>t.active&&t.tenantId===item.tenantId));
  }, [draws,tenants,waiting,error,queue]);
  const draw = available.find(item => item.id === chosen) || available.find(item => item.tenantId === home) || available[0];
  const drawId = draw?.id, tenantId = draw?.tenantId;
  useEffect(() => {if (drawId) setChosen(drawId);}, [drawId]);
  useEffect(() => {
    setBatch(null); setSelectedId(''); setFilter('all');
    if (!enabled || !drawId || !tenantId) return;
    const listen=(path:'participantes'|'entregas')=>{
      const ref=query(collection(db,'sorteos_bienestar',drawId,path),where('tenantId','==',tenantId));
      return onSnapshot(ref,{includeMetadataChanges:true},snapshot=>{
        const rows=snapshot.metadata.fromCache||snapshot.metadata.hasPendingWrites?undefined:
          snapshot.docs.map(item=>({...item.data(),id:item.id}));
        setBatch(previous=>({...previous,drawId,...(path==='participantes'
          ?{entries:rows as Entry[]|undefined}:{receipts:rows as unknown as PrizeReceipt[]|undefined})}));
      },()=>setBatch({drawId,error:'No fue posible consultar inscripciones y entregas. Vuelva a abrir Sorteos.'}));
    };
    const members=listen('participantes'),receipts=listen('entregas');
    return ()=>{members();receipts();};
  }, [enabled,drawId,tenantId,user.uid]);
  const current = enabled && batch?.drawId === drawId ? batch : null;
  const roster=useMemo(()=>draw && current?.entries && current.receipts && !current.error
    ?prizeRoster(draw,entriesWithPending(draw,current.entries,waiting),current.receipts):null,[draw,current,waiting]);
  const members=useMemo(()=>roster?.members.filter(member=>matchesPrizeFilter(member,filter))||[],[roster,filter]);
  const points=useMemo(()=>[...members].sort((a,b)=>markerPriority(a)-markerPriority(b)).flatMap(member=>member.point?[member.point]:[]),[members]);
  const places=useMemo(()=>{
    const grouped=groupMapMarkers(points,selectedId,'participantes');
    // Al cambiar de ficha en una ubicación compartida sigue visible el color del premio prioritario.
    const colors=new Map<string,string>();
    for(const item of points){
      const key=item.latitude+','+item.longitude;
      if(!colors.has(key))colors.set(key,item.color);
    }
    return {...grouped,markers:grouped.markers.map(item=>({...item,color:colors.get(item.latitude+','+item.longitude)}))};
  },[points,selectedId]);
  const point = points.find(item => item.id === selectedId);
  return {queueError,refreshPrivateQueue,available,draw,recoveryNotice,choose:setChosen,error:error || current?.error,loading:!draws || (!!draw && !roster && !current?.error),
    roster,user,members,filter,setFilter,points,places,point,select:setSelectedId,selected:point && members.find(item=>item.entry.id===point.id)};
}

type Layer = ReturnType<typeof useRewardMapLayer>;
type Selection = {layer:Layer; onSelect:(point:TerritoryPoint)=>void};
export function RewardMapPanel({layer,tenants,onFit,onSelect}:Selection & {tenants:Tenant[];onFit:()=>void}) {
  const {available,draw,error,loading,roster,members,points,places} = layer;
  const [search,setSearch] = useState('');
  const matches=members.filter(({entry,prizes})=>[ticketLabel(entry.ticketNumber),entry.participant?.phone,entry.participant?.name,entry.delivery?.address.municipality,...prizes.map(p=>p.prize)]
    .join(' ').toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es')));
  return <section className="space-y-3 text-xs text-slate-300">
    {roster&&<RegistrationSummary roster={roster} draw={draw!}/>}
    {layer.queueError&&<p className="text-amber-200" role="alert">{layer.queueError}</p>}
    {draw?.awaitingStorage&&<p className="text-amber-200">Incluye la cola privada pendiente de sincronización.</p>}
    {draw?.source!=='astrea'&&layer.recoveryNotice && <p role="status" className="text-amber-200">{layer.recoveryNotice}</p>}
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    {loading && <p role="status">Esperando los datos del servidor de Astrea…</p>}
    {!loading && !error && !layer.recoveryNotice && !draw && <p role="status">Aún no se han recibido sorteos gratuitos. Cada inscripción aparecerá automáticamente en la lista. Las que tengan GPS confirmado se verán también en el mapa.</p>}
    {draw && <>
      <label className="block">Sorteo
        <select aria-label="Sorteo en el mapa" className={button+' mt-1 w-full min-w-0'} value={draw.id}
          onChange={e=>{setSearch(''); layer.choose(e.target.value);}}>
          {available.map(item => <option key={item.id} value={item.id}>{item.name} · {item.source==='astrea'?'Astrea':'Sorteapp'} · {tenants.find(t=>t.tenantId===item.tenantId)?.name}</option>)}
        </select>
      </label>
      <p className="break-words text-violet-200">{draw.kind==='community_free'?'Comunitario':'Interno'} · {draw.prize}</p>
      {roster && <>
        {draw.results && <PrizeSummary draw={draw} roster={roster}/>}
        {draw.results && <label className="block">Mostrar en el mapa y en la lista
          <select aria-label="Estado de premios" className={button+' mt-1 w-full'} value={layer.filter}
            onChange={e=>layer.setFilter(e.target.value as PrizeFilter)}>
            {filters.map(([key,label])=><option key={key} value={key}>{label} ({roster.members.filter(item=>matchesPrizeFilter(item,key)).length})</option>)}
          </select>
        </label>}
        <p role="status">{members.length} {members.length===1?'inscripción':'inscripciones'} · {points.length} con GPS en {places.markers.length} {places.markers.length===1?'ubicación':'ubicaciones'} · {members.length-points.length} sin GPS confirmado</p>
        <div className="flex flex-wrap gap-x-3 gap-y-1"><span className="text-violet-300">● Participante</span>{draw.results && <><span className="text-amber-300">● Ganador pendiente</span><span className="text-emerald-300">● Entregado</span><span className="text-orange-300">● Revisar</span></>}</div>
        {points.length>0 && <button className={button+' w-full'} onClick={onFit}>Ver en el mapa</button>}
        <label className="block">Buscar número, nombre, celular o municipio
          <input type="search" className={button+' mt-1 w-full'} value={search} onChange={e=>setSearch(e.target.value)}/>
        </label>
        {!matches.length && <p>Sin coincidencias.</p>}
        {matches.map(member=><article key={draw.id+member.entry.id} className="space-y-2 rounded-xl border border-slate-700 p-3">
          <strong className="block break-words">{member.entry.ticketNumber&&<span className="mr-2 text-cyan-200 tabular-nums">{ticketLabel(member.entry.ticketNumber)}</span>}{member.entry.participant?.name || 'Participante'}</strong>
          {member.entry.awaitingStorage && <p className="text-amber-200">En espera de guardado</p>}
          {member.entry.registeredAt && <p className="text-slate-400">{new Date(member.entry.registeredAt).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</p>}
          {member.prizes.map(item=><p className="break-words text-amber-200" key={item.prizeKey}>Puesto {item.position} · {item.prize} · {item.state==='delivered'?'Entregado':item.state==='pending'?'Pendiente':'Revisar'}</p>)}
          {member.point?<button className={button+' w-full'} onClick={()=>onSelect(member.point!)}>Ver ubicación y ficha</button>:
            <p className="text-slate-400">Sin GPS confirmado</p>}
          <details><summary className="cursor-pointer py-2 text-cyan-200">{member.prizes.length?'Gestionar entrega':'Ver ficha'}</summary>
            <MemberDetails member={member} draw={draw} user={layer.user}/>
          </details>
        </article>)}
      </>}
    </>}
  </section>;
}

export function RewardMapCard({layer,onSelect}:Selection) {
  const {point,selected,draw} = layer;
  if (!point || !selected || !draw) return null;
  const shared = pointsAtSameLocation(layer.points,point);
  const index = shared.findIndex(item => item.id === point.id);
  return <article aria-label="Ficha de entrega" className="absolute bottom-12 right-3 z-[1200] max-h-[80%] w-[min(370px,calc(100%-24px))] space-y-3 overflow-auto rounded-2xl border border-violet-500 bg-slate-900 p-4 text-sm shadow-xl">
    <button aria-label="Cerrar ficha de entrega" className="float-right min-h-11 min-w-11" onClick={()=>layer.select('')}><X className="mx-auto" size={18}/></button>
    <p className="break-words text-xs text-violet-200">{draw.source==='astrea'?'Astrea':'Sorteapp'} · {draw.name}</p>
    <h3 className="break-words font-bold">{selected.entry.participant?.name}</h3>
    {shared.length>1 && <div className="flex items-center justify-between gap-2 text-xs">
      <button className={button} disabled={!index} onClick={()=>onSelect(shared[index-1])}>Anterior</button>
      <span>{index+1} de {shared.length}</span>
      <button className={button} disabled={index===shared.length-1} onClick={()=>onSelect(shared[index+1])}>Siguiente</button>
    </div>}
    <MemberDetails draw={draw} member={selected} user={layer.user}/>
  </article>;
}
