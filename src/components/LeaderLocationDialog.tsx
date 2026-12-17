import React,{useEffect,useRef,useState} from 'react';
import {X} from 'lucide-react';
import type {Leader} from '../types';
import {parseLocation,validLocation} from '../lib/territorialMaps';
import {saveTerritorialLocation} from '../lib/mapPersistence';
import {isLastSaveQueued} from '../lib/offlineMutations';
import {LocationPicker,type LocationOrigin} from './common/LocationPicker';

type Props={leader:Leader;tenantId:string;onClose:(status?:string)=>void;key?:string};
export function LeaderLocationDialog({leader,tenantId,onClose}:Props){
  const ref=useRef<HTMLDialogElement>(null);
  const [latitude,setLatitude]=useState(validLocation(leader)?String(leader.latitude):'');
  const [longitude,setLongitude]=useState(validLocation(leader)?String(leader.longitude):'');
  const [source,setSource]=useState<LocationOrigin|null>(null);
  const [saving,setSaving]=useState(false),[error,setError]=useState('');
  useEffect(()=>{const dialog=ref.current!;dialog.showModal();return ()=>dialog.close();},[]);
  async function save(){
    if(saving||!source||leader.tenantId!==tenantId)return;
    try{
      const point=parseLocation(latitude,longitude);
      if(!point)throw new Error('Elija un punto o cancele para conservar la ubicación anterior.');
      setSaving(true);setError('');
      await saveTerritorialLocation('leader',leader.id,tenantId,point,source);
      onClose(isLastSaveQueued()?'Ubicación pendiente de sincronización.':'Ubicación de referencia guardada.');
    }catch(e){setError((e as Error).message);setSaving(false);}
  }
  return <dialog ref={ref} aria-labelledby="leader-location-title" onCancel={e=>{e.preventDefault();if(!saving)onClose();}}
    className="m-auto max-h-[94dvh] w-[min(590px,96vw)] max-w-none overflow-y-auto rounded-2xl border border-slate-600 bg-slate-900 p-0 text-slate-100 shadow-2xl backdrop:bg-black/70">
    <header className="flex items-center gap-3 px-4 pt-3">
      <div className="min-w-0 flex-1"><h3 id="leader-location-title" className="text-base font-bold">Ubicar líder</h3>
        <p className="break-words text-sm text-cyan-200">{leader.fullName} · {leader.municipality}</p></div>
      <button type="button" disabled={saving} aria-label="Cerrar ubicación" className="grid h-11 w-11 place-items-center" onClick={()=>onClose()}><X size={18}/></button>
    </header>
    <fieldset disabled={saving} className="min-w-0 p-3">
      <LocationPicker initiallyOpen latitude={latitude} longitude={longitude} onChange={(lat,lng,origin)=>{
        setLatitude(lat);setLongitude(lng);setSource(origin);setError('');
      }}/>
    </fieldset>
    <footer className="sticky bottom-0 space-y-2 border-t border-slate-700 bg-slate-900 p-3">
      {error&&<p className="text-xs text-amber-200" role="alert">{error}</p>}
      <div className="flex flex-wrap items-center justify-end gap-2 text-xs">
        <span className="mr-auto text-slate-300">{source&&latitude&&longitude?'Origen · '+source:'Punto de referencia'}</span>
        <button type="button" className="min-h-11 px-3" disabled={saving} onClick={()=>onClose()}>Cancelar</button>
        <button type="button" className="min-h-11 rounded-lg bg-cyan-400 px-3 font-semibold text-slate-950 disabled:opacity-50" disabled={saving||!source||!latitude||!longitude} onClick={save}>{saving?'Guardando…':'Guardar ubicación'}</button>
      </div>
    </footer>
  </dialog>;
}
