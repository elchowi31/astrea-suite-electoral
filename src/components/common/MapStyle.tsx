import React,{useState} from 'react';
import {Map as StreetMap,MapPin,Satellite} from 'lucide-react';

const styles=[
  ['satellite','Satelital HD',Satellite],
  ['streets','Calles',StreetMap],
  ['google','Google Maps',MapPin],
] as const;
export type MapStyle=typeof styles[number][0];
const preference='astrea.mapStyle.v1';

// Solo se guarda la preferencia visual, nunca las coordenadas ni el registro consultado.
export function useMapStyle(){
  const [view,setView]=useState<MapStyle>(()=>{
    try {const choice=localStorage.getItem(preference);return styles.find(([id])=>id===choice)?.[0]||'satellite';}
    catch{return 'satellite';}
  });
  function choose(style:MapStyle){
    setView(style);
    try{localStorage.setItem(preference,style);}catch{/* El visor también funciona sin almacenamiento local. */}
  }
  return [view,choose] as const;
}

export function MapStyleButtons({view,onChange}:{view:MapStyle;onChange:(style:MapStyle)=>void}){
  return <div role="group" aria-label="Mapa base" className="flex min-w-0 flex-wrap gap-0.5 rounded-xl border border-slate-700 bg-slate-950 p-0.5">
    {styles.map(([id,label,Icon])=><button type="button" key={id} aria-pressed={view===id} onClick={()=>onChange(id)}
      className="inline-flex min-h-11 flex-auto items-center justify-center gap-1 rounded-lg border border-transparent px-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 focus-visible:outline-2 focus-visible:outline-cyan-300 aria-pressed:border-cyan-600 aria-pressed:bg-cyan-950 aria-pressed:text-cyan-100">
      <Icon className="hidden md:inline" size={14} aria-hidden/>{label}
    </button>)}
  </div>;
}
