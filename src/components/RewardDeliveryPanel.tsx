import {BackToRecords,PointRecordList} from './PointRecordList';
import React,{lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {deliveryAddress,deliveryMapsUrl,type RewardDelivery} from '../lib/rewardDelivery';
import {groupMapMarkers,pointsAtSameLocation,type TerritoryPoint} from '../lib/territorialMaps';
import {deliveryPoints,type RewardDeliveryEntry} from '../lib/rewardMap';
import {MapStyleButtons,useMapStyle} from './common/MapStyle';
const GoogleMap=lazy(()=>import('./GoogleTerritorialMap').then(m=>({default:m.GoogleTerritorialMap})));
const DeliveryMap=lazy(()=>import('./SatelliteRadarCanvas').then(module=>({default:module.SatelliteRadarCanvas})));
export type {RewardDeliveryEntry} from '../lib/rewardMap';

/** La lista llega ordenada por prioridad de premio. Recorrer las fichas conserva el color prioritario. */
export function deliveryMarkers(points:TerritoryPoint[],selectedId:string){
 const grouped=groupMapMarkers(points,selectedId,'participantes');
 const colors=new Map<string,string|undefined>();
 for(const point of points){
  const key=point.latitude+','+point.longitude;
  if(!colors.has(key))colors.set(key,point.color);
 }
 return {...grouped,markers:grouped.markers.map(point=>({...point,color:colors.get(point.latitude+','+point.longitude)}))};
}

export function DeliveryMarkerGuide(){
 return <p className="text-xs text-slate-300">Un punto sin número indica una inscripción. Toque un número para ver a quienes se inscribieron con la misma latitud y longitud.</p>;
}

export function DeliveryLocationPager({points,point,onSelect}:{points:TerritoryPoint[];point:TerritoryPoint;onSelect:(item:TerritoryPoint)=>void}){
 const shared=pointsAtSameLocation(points,point);
 const index=shared.findIndex(item=>item.id===point.id);
 if(shared.length<2||index<0)return null;
 const button='min-h-11 rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';
 return <div className="space-y-1 text-xs">
  <p className="text-violet-200">{shared.length} inscripciones en este punto GPS</p>
  <div className="flex flex-wrap items-center justify-between gap-1">
   <button type="button" className={button} disabled={index===0} onClick={()=>onSelect(shared[index-1])}>Anterior</button>
   <span role="status" className="tabular-nums">{index+1} de {shared.length}</span>
   <button type="button" className={button} disabled={index===shared.length-1} onClick={()=>onSelect(shared[index+1])}>Siguiente</button>
  </div>
 </div>;
}

export function DeliveryDetails({delivery}:{delivery?:RewardDelivery}){
 if(!delivery||delivery.consent?.accepted!==true||delivery.consent.purpose!=='reward_delivery'||!delivery.consent.scopes?.includes('address'))return <span className="text-slate-500">Sin dirección de entrega autorizada</span>;
 const showGPS=deliveryPoints([{id:'delivery',delivery}]).length>0;
 const destination=showGPS?delivery:{...delivery,location:undefined};
 return <div className="space-y-2 text-xs text-slate-300"><p>{delivery.address.line1||delivery.address.municipality?deliveryAddress(delivery):'Punto de entrega confirmado por GPS'}</p>{delivery.address.instructions&&<p>{delivery.address.instructions}</p>}{showGPS&&delivery.location&&<p className="text-amber-200">Precisión aproximada: {Math.round(delivery.location.accuracyMeters)} m{delivery.location.accuracyMeters>100?' · Confirme las indicaciones antes de viajar.':''}</p>}<a className="inline-flex min-h-11 items-center rounded-lg border border-cyan-800 px-3 text-cyan-200" href={deliveryMapsUrl(destination)} target="_blank" rel="noopener noreferrer">Cómo llegar · Google Maps</a></div>;
}
export function RewardDeliveryPanel({entries,markers}:{key?:React.Key;entries:RewardDeliveryEntry[];markers?:TerritoryPoint[]}){
 const [view,setView]=useMapStyle();
 const [showMap,setShowMap]=useState(false),[selectedId,setSelectedId]=useState('');
 const points=useMemo(()=>markers||deliveryPoints(entries),[entries,markers]);
 const places=useMemo(()=>deliveryMarkers(points,selectedId),[points,selectedId]);
 const [showList,setShowList]=useState(false);
 const selectPoint=(item:TerritoryPoint)=>{setShowList(false);setSelectedId(item.id);};
 const selectMarker=(item:TerritoryPoint)=>{setSelectedId(item.id);setShowList(Number(places.labels[item.id])>1);};
 useEffect(()=>{setSelectedId(current=>points.some(point=>point.id===current)?current:points[0]?.id||'');},[points]);
 const selected=entries.find(entry=>entry.id===selectedId),point=points.find(item=>item.id===selectedId);
 const shared=point?pointsAtSameLocation(points,point):[];
 const listing=showList&&shared.length>1;
 return <section aria-label="Ubicaciones de entrega" className="mb-5 space-y-3 rounded-xl border border-slate-700 p-3">
  <div className="flex flex-wrap items-center justify-between gap-3"><div><h3 className="font-semibold">Ubicaciones de entrega</h3><p className="text-xs text-slate-400">{points.length} {points.length===1?'inscripción':'inscripciones'} con GPS en {places.markers.length} {places.markers.length===1?'ubicación':'ubicaciones'}</p></div><button type="button" aria-expanded={showMap} onClick={()=>{setShowList(false);setShowMap(value=>!value);}} className="min-h-11 rounded-lg border border-cyan-700 px-3 text-sm text-cyan-200">{showMap?'Ocultar mapa de entregas':'Ver mapa de entregas'}</button></div>
  {showMap&&(points.length?<><p className="text-xs text-slate-400">Seleccione un marcador o una persona para consultar la dirección. El mapa requiere conexión para cargar sus imágenes.</p><label className="block text-xs text-slate-300">Ubicación de participante<select aria-label="Ubicación de participante" value={selectedId} onChange={event=>{setShowList(false);setSelectedId(event.target.value);}} className="mt-1 min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm">{points.map(item=><option key={item.id} value={item.id}>{item.name} · {item.municipality}</option>)}</select></label>
   <DeliveryMarkerGuide/>
   <MapStyleButtons view={view} onChange={setView}/>
   <div className="relative"><Suspense fallback={<p role="status">Cargando mapa de entregas…</p>}>
    {view==='google'
      ?<GoogleMap points={places.markers} markerCounts={places.labels} center={point||points[0]} onSelectPoint={selectMarker}
         onPickLocation={()=>{}} route={[]} pickedLocation={null} fitCoordinates={points}/>
      :<DeliveryMap points={places.markers} markerCounts={places.labels} center={point||points[0]} selectedId={selectedId} onSelectPoint={selectMarker}
         fitCoordinates={points} fitLabel="Ver todas las entregas" layer={view} compact/>}
   </Suspense>
   {listing&&<div className="absolute inset-0 z-[1200] mx-auto max-w-md">
     <PointRecordList group={{members:shared,total:shared.length}} initialId={point?.id} onClose={()=>setShowList(false)} onSelect={selectPoint}/>
   </div>}</div>
   {selected&&point&&!listing&&<div className="space-y-2 rounded-lg bg-slate-950 p-3">
    <h4 className="break-words font-semibold">{selected.participant?.name}</h4>
    {shared.length>1&&<BackToRecords count={shared.length} onClick={()=>setShowList(true)}/>}
    <DeliveryLocationPager points={points} point={point} onSelect={selectPoint}/>
    <DeliveryDetails delivery={selected.delivery}/>
   </div>}</>:<p className="text-sm text-slate-400">Aún no hay ubicaciones autorizadas. Las direcciones escritas se pueden consultar en cada inscripción.</p>)}
 </section>;
}
