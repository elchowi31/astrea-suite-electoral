import React,{useState} from 'react';
import {defaultPoints,pointProgress} from '../lib/drawProgress';
import type {NativeDraw} from '../lib/communityDraws';
import type {Entry} from '../lib/rewardMap';
import {drawUrl,request} from './CommunityDrawControls';

const button='min-h-11 rounded-lg border border-amber-700 px-3 py-2 font-semibold text-amber-100 disabled:opacity-50';
export const score=(draw:NativeDraw,entry:Entry)=>draw.invites?.[entry.ticketNumber||0]||0;
export function RecognitionPanel({draw,entry}:{draw:NativeDraw;entry:Entry}){
  const [busy,setBusy]=useState(false),[confirm,setConfirm]=useState(false),[url,setUrl]=useState(''),[msg,setMsg]=useState('');
  const plan=draw.pointPlan||defaultPoints,points=score(draw,entry),awards=entry.recognitions||[];
  const {earned,next}=pointProgress(points,plan);
  const base={id:draw.publicSlug||draw.id,tenantId:draw.tenantId,entryId:entry.id};
  async function perform(action:'progress'|'recognize'){
    if(busy)return;
    setBusy(true);setMsg('');
    try{
      const result=await request({...base,action,index:awards.length});
      if(action==='progress')setUrl(drawUrl(draw)+'?invitacion='+result.token);
      else{setConfirm(false);setMsg('Entrega de reconocimiento registrada.');}
    }catch(e){setMsg((e as Error).message);}
    finally{setBusy(false);}
  }
  return <section className="space-y-2 rounded-xl border border-amber-800 bg-slate-950 p-3 text-xs">
    <h4 className="font-bold text-amber-200">Puntos y reconocimientos</h4>
    <p>{points} {points===1?'punto':'puntos'} · Siguiente meta {next} · Ganados {earned} · Entregados {awards.length}</p>
    <progress value={points} max={next} aria-label="Progreso de invitaciones" className="w-full accent-amber-400"/>
    {draw.state==='open'&&<div>
      {!url?<button className={button} disabled={busy} type="button" onClick={()=>void perform('progress')}>Ver enlace personal para invitar</button>:<>
        <input aria-label="Enlace personal del participante" className="mb-2 min-h-11 w-full rounded-lg bg-slate-800 px-2" readOnly onFocus={e=>e.target.select()} value={url}/>
        <button className={button} type="button" onClick={async()=>{try{await navigator.clipboard.writeText(url);setMsg('Enlace copiado.');}catch{setMsg('Selecciona y copia el enlace.');}}}>Copiar enlace personal</button>
      </>}
    </div>}
    {awards.map(item=><p key={item.threshold} className="text-emerald-200">Entregado · {item.threshold} puntos · {item.reward} · {new Date(item.at).toLocaleString('es-CO',{timeZone:'America/Bogota'})}</p>)}
    {awards.length<earned&&draw.state!=='cancelled'&&<>
      <p className="font-semibold text-amber-200">{earned-awards.length} por entregar · {awards.length?plan.extra:plan.reward} · {plan.goal+awards.length*plan.step} puntos</p>
      {draw.awaitingStorage?<p>Esperando la sincronización para registrar la entrega.</p>:confirm?<div className="flex flex-wrap gap-2">
        <p className="w-full">Confirma solo si ya entregaste este reconocimiento a {entry.participant?.name}.</p>
        <button className={button} type="button" disabled={busy} onClick={()=>void perform('recognize')}>Confirmar entrega de reconocimiento</button>
        <button className={button} type="button" disabled={busy} onClick={()=>setConfirm(false)}>Volver</button>
      </div>:<button className={button} type="button" onClick={()=>setConfirm(true)}>Registrar entrega de reconocimiento</button>}
    </>}
    {msg&&<p role="status">{msg}</p>}
  </section>;
}
