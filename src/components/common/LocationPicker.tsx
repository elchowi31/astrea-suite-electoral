import React,{lazy,Suspense,useEffect,useMemo,useRef,useState} from 'react';
import {Crosshair,MapPin} from 'lucide-react';
import {currentDeviceLocation,parseLocation,ASTREA_CENTER,type Coordinate} from '../../lib/territorialMaps';
import {MapStyleButtons,useMapStyle} from './MapStyle';
const SatelliteRadarCanvas=lazy(()=>import('../SatelliteRadarCanvas').then(m=>({default:m.SatelliteRadarCanvas})));
const GoogleMap=lazy(()=>import('../GoogleTerritorialMap').then(m=>({default:m.GoogleTerritorialMap})));
export type LocationOrigin='GPS'|'Mapa'|'Manual';
type Props={latitude:string;longitude:string;initiallyOpen?:boolean;onChange:(latitude:string,longitude:string,source:LocationOrigin)=>void};
const field='mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-900 px-2.5 font-mono text-sm';
const action='flex min-h-11 items-center justify-center gap-2 rounded-lg border px-3 font-semibold disabled:opacity-60';

export function LocationPicker({latitude,longitude,onChange,initiallyOpen=false}:Props){
  const [open,setOpen]=useState(initiallyOpen),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
  const request=useRef(0);
  useEffect(()=>()=>{request.current++;},[]);
  const [view,choose]=useMapStyle();
  const picked=useMemo(()=>{try{return parseLocation(latitude,longitude)||null;}catch{return null;}},[latitude,longitude]);
  const change=(lat:string,lng:string,source:LocationOrigin)=>{
    request.current++;setBusy(false);setMessage('');onChange(lat,lng,source);
  };
  const pick=(point:Coordinate)=>change(point.latitude.toFixed(7),point.longitude.toFixed(7),'Mapa');
  async function gps(){
    const id=++request.current;
    setBusy(true);setMessage('');
    try {
      const point=await currentDeviceLocation();
      if(id!==request.current)return;
      onChange(point.latitude.toFixed(7),point.longitude.toFixed(7),'GPS');
      setMessage('Precisión aproximada de '+Math.round(point.accuracy)+' m. Revise el punto antes de guardar.');
    }catch(error){if(id===request.current)setMessage((error as Error).message);}
    finally{if(id===request.current)setBusy(false);}
  }
  return <section aria-label="Ubicación opcional" className="space-y-3 rounded-xl border border-slate-700 bg-slate-950/50 p-3 text-xs text-slate-200">
    <p className="font-semibold">Ubicación <span className="font-normal text-slate-400">· Opcional</span></p>
    <p className="text-slate-400">El GPS toma un solo punto de este dispositivo. No activa el seguimiento.</p>
    <div className="flex flex-wrap gap-2">
      <button type="button" className={action+' border-emerald-600 bg-emerald-950 text-emerald-100'} disabled={busy} onClick={gps}>
        <Crosshair aria-hidden size={16}/>{busy?'Obteniendo GPS…':'Usar mi ubicación GPS'}
      </button>
      <button type="button" className={action+' border-cyan-800 text-cyan-200'} aria-expanded={open} onClick={()=>setOpen(!open)}>
        <MapPin aria-hidden size={16}/>{open?'Ocultar mapa':'Seleccionar ubicación en mapa'}
      </button>
    </div>
    {message&&<p role="status" className="text-amber-200">{message}</p>}
    {open&&<>
      <MapStyleButtons view={view} onChange={choose}/>
      <p className="text-slate-300">Toque el punto de referencia. Puede moverlo con otro toque.</p>
      <Suspense fallback={<p role="status">Cargando mapa…</p>}>
        {view==='google'?<GoogleMap center={picked||ASTREA_CENTER} route={[]} points={[]} pickedLocation={picked} onSelectPoint={()=>{}} onPickLocation={pick}/>
          :<SatelliteRadarCanvas layer={view} compact center={picked||ASTREA_CENTER} pickedLocation={picked} onPickLocation={pick}/>}
      </Suspense>
    </>}
    <div className="grid grid-cols-2 gap-2">
      <label className="min-w-0">Latitud<input aria-label="Latitud (opcional)" type="number" min="-90" max="90" step="any" value={latitude} onChange={e=>change(e.target.value,longitude,'Manual')} placeholder="9.4981" className={field}/></label>
      <label className="min-w-0">Longitud<input aria-label="Longitud (opcional)" type="number" min="-180" max="180" step="any" value={longitude} onChange={e=>change(latitude,e.target.value,'Manual')} placeholder="-73.9785" className={field}/></label>
    </div>
    {((latitude||longitude)&&!picked)?<p role="status" className="text-amber-200">Complete las dos coordenadas válidas.</p>:null}
    {(latitude||longitude)&&<button type="button" className="min-h-11 text-cyan-300 underline" onClick={()=>change('','','Manual')}>Limpiar coordenadas</button>}
  </section>;
}
