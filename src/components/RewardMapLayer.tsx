import React, {useEffect, useMemo, useState} from 'react';
import {collection, onSnapshot, query, where} from 'firebase/firestore';
import {X} from 'lucide-react';
import {db} from '../lib/firebase';
import {deliveryPoints, isDrawEntry, isFreeDraw, type Draw, type Entry} from '../lib/rewardMap';
import {groupMapMarkers, pointsAtSameLocation, type TerritoryPoint} from '../lib/territorialMaps';
import type {Tenant, UserProfile} from '../types';
import {DeliveryDetails} from './RewardDeliveryPanel';

const button = 'min-h-11 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';
export const canMapDraws = (user: Pick<UserProfile,'role'>, readOnly:boolean) => user.role === 'AdminGlobal' && !readOnly;
type Batch = {drawId:string; entries:Entry[]; error?:string};

// Solo se leen participaciones del sorteo abierto. No se conserva una copia al cambiar de vista.
export function useRewardMapLayer(active:boolean, user:UserProfile, readOnly:boolean, home:string, tenants:Tenant[]) {
  const enabled = active && canMapDraws(user,readOnly);
  const [draws,setDraws] = useState<Draw[] | null>(null);
  const [chosen,setChosen] = useState('');
  const [error,setError] = useState('');
  const [batch,setBatch] = useState<Batch | null>(null);
  const [selectedId,setSelectedId] = useState('');
  useEffect(() => {
    setDraws(null); setError(''); setSelectedId('');
    if (!enabled) return;
    return onSnapshot(collection(db,'sorteos_bienestar'), {includeMetadataChanges:true}, snapshot => {
      if (snapshot.metadata.fromCache) {setDraws(null); return;}
      const rows = snapshot.docs.map(doc => ({...doc.data(),id:doc.id} as Draw)).filter(isFreeDraw);
      setDraws(rows.sort((a,b) => (b.updatedAt || '').localeCompare(a.updatedAt || '')));
    }, () => {setDraws([]); setError('No se pudieron consultar los sorteos de Sorteapp.');});
  }, [enabled,home,user.uid]);
  const available = useMemo(() => (draws || []).filter(item =>
    tenants.some(t => t.active && t.tenantId === item.tenantId)), [draws,tenants]);
  const draw = available.find(item => item.id === chosen) || available.find(item => item.tenantId === home) || available[0];
  const drawId = draw?.id, tenantId = draw?.tenantId;
  useEffect(() => {if (drawId) setChosen(drawId);}, [drawId]);
  useEffect(() => {
    setBatch(null); setSelectedId('');
    if (!enabled || !drawId || !tenantId) return;
    const entries = query(collection(db,'sorteos_bienestar',drawId,'participantes'),where('tenantId','==',tenantId));
    return onSnapshot(entries, {includeMetadataChanges:true}, snapshot => {
      // Un retiro de Sorteapp puede haber revocado la ubicación mientras el dispositivo estaba sin conexión.
      if (snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites) {setBatch(null); return;}
      setBatch({drawId, entries:snapshot.docs.map(doc => ({...doc.data(),id:doc.id} as Entry))});
    }, () => setBatch({drawId,entries:[],error:'No se pudieron consultar las inscripciones del sorteo.'}));
  }, [enabled,drawId,tenantId,user.uid]);
  const current = enabled && batch?.drawId === drawId ? batch : null;
  const entries = useMemo(() => draw && current ? current.entries.filter(item => isDrawEntry(item,draw)) : [],[draw,current]);
  const points = useMemo(() => deliveryPoints(entries),[entries]);
  const places = useMemo(() => groupMapMarkers(points,selectedId,'participantes'),[points,selectedId]);
  const point = points.find(item => item.id === selectedId);
  return {available,draw,choose:setChosen,error:error || current?.error,loading:!draws || (!!draw && !current),
    entries,points,places,point,select:setSelectedId,selected:point && entries.find(item => item.id === point.id)};
}

type Layer = ReturnType<typeof useRewardMapLayer>;
type Selection = {layer:Layer; onSelect:(point:TerritoryPoint)=>void};
export function RewardMapPanel({layer,tenants,onFit,onSelect}:Selection & {tenants:Tenant[];onFit:()=>void}) {
  const {available,draw,error,loading,entries,points,places} = layer;
  const [search,setSearch] = useState('');
  const matches = points.filter(point => (point.name+' '+point.municipality).toLocaleLowerCase('es').includes(search.trim().toLocaleLowerCase('es')));
  return <section className="space-y-3 text-xs text-slate-300">
    <p>Participantes de sorteos gratuitos de Sorteapp. Cada punto corresponde a una entrega autorizada. Esta vista muestra inscripciones. Sorteapp aún no comunica el resultado del sorteo a Astrea.</p>
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    {loading && <p role="status">Esperando los datos del servidor de Astrea…</p>}
    {!loading && !error && !draw && <p role="status">Aún no se han recibido sorteos gratuitos. Las inscripciones con GPS confirmado aparecerán automáticamente aquí.</p>}
    {draw && <>
      <label className="block">Sorteo
        <select aria-label="Sorteo en el mapa" className={button+' mt-1 w-full min-w-0'} value={draw.id}
          onChange={e=>{setSearch(''); layer.choose(e.target.value);}}>
          {available.map(item => <option key={item.id} value={item.id}>{item.name} · {tenants.find(t=>t.tenantId===item.tenantId)?.name}</option>)}
        </select>
      </label>
      <p className="break-words text-violet-200">Premio · {draw.prize}</p>
      {!loading && !error && <>
        <p role="status">{entries.length} inscripciones · {points.length} con GPS en {places.markers.length} {places.markers.length===1?'ubicación':'ubicaciones'} · {entries.length-points.length} sin GPS confirmado</p>
        {points.length ? <>
          <button className={button+' w-full'} onClick={onFit}>Ver todas las entregas</button>
          <label className="block">Buscar participante o municipio
            <input type="search" className={button+' mt-1 w-full'} value={search} onChange={e=>setSearch(e.target.value)}/>
          </label>
          {!matches.length && <p>Sin coincidencias.</p>}
          {matches.map(item => <button key={item.id} className={button+' block w-full break-words text-left'} onClick={()=>onSelect(item)}>
            {item.name} · {item.municipality}
          </button>)}
        </> : <p>Este sorteo todavía no tiene ubicaciones confirmadas para la entrega.</p>}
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
    <p className="break-words text-xs text-violet-200">Sorteapp · {draw.name}</p>
    <h3 className="break-words font-bold">{point.name}</h3>
    {shared.length>1 && <div className="flex items-center justify-between gap-2 text-xs">
      <button className={button} disabled={!index} onClick={()=>onSelect(shared[index-1])}>Anterior</button>
      <span>{index+1} de {shared.length}</span>
      <button className={button} disabled={index===shared.length-1} onClick={()=>onSelect(shared[index+1])}>Siguiente</button>
    </div>}
    <DeliveryDetails delivery={selected.delivery}/>
  </article>;
}
