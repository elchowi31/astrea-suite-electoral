import React,{useEffect,useState} from 'react';
import {Copy,Star} from 'lucide-react';
import {defaultPoints,pointProgress,type PointPlan} from '../lib/drawProgress';
import {receiptId,validPublicId} from '../lib/communityDraws';

export function PointsGuide({plan=defaultPoints}:{plan?:PointPlan}){
  return <details className="rounded-xl border border-amber-200 bg-amber-50 px-3 text-sm text-amber-950">
    <summary className="cursor-pointer py-3 font-bold">Invita y suma puntos · Meta de {plan.goal}</summary>
    <div className="space-y-2 pb-3">
      <p>Al inscribirte recibes un enlace personal. Ganas 1 punto por cada nueva inscripción válida que use tu enlace. Solo cuentan las invitaciones directas, una vez por celular.</p>
      <p><b>A los {plan.goal} puntos</b> · {plan.reward}</p>
      <p><b>Cada {plan.step} puntos más</b> · {plan.extra}. Los siguientes niveles son {plan.goal+plan.step} y {plan.goal+2*plan.step}.</p>
      <p>Invitar es opcional. Los reconocimientos se entregan por separado. Todos participan con una sola boleta y la misma probabilidad de ganar.</p>
    </div>
  </details>;
}

type Progress={token:string;ticketNumber:number;points:number;delivered:number};
type Props={id:string;plan?:PointPlan;receipt?:string;open:boolean;send:(body:object)=>Promise<Progress>};
export function PersonalPoints({id,plan=defaultPoints,receipt,open,send}:Props){
  const [proof,setProof]=useState(''),[result,setResult]=useState<Progress>(),[copied,setCopied]=useState(false);
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  async function lookup(){
    if(busy)return;
    setError('');setBusy(true);setCopied(false);
    try{
      const value=receipt||proof.trim();
      const [slug,key]=value.includes('.')?value.split('.'):[id,value];
      if(!validPublicId(slug)||!receiptId.test(key))throw new Error('Pega el comprobante que recibiste al inscribirte.');
      const row=await send({action:'progress',id,receipt:key});
      setResult(row);
    }catch{setResult(undefined);setError('No pudimos consultar tus puntos. Revisa tu comprobante y el sorteo e intenta de nuevo.');}
    finally{setBusy(false);}
  }
  useEffect(()=>{if(receipt)void lookup();},[receipt]);
  const url=result?window.location.origin+window.location.pathname+'?invitacion='+result.token:'';
  const {earned,next,remaining}=pointProgress(result?.points||0,plan);
  return <details open={!!receipt||!!result} className="rounded-2xl border border-violet-200 bg-violet-50 px-4 text-sm text-violet-950">
    <summary className="cursor-pointer py-3 font-bold">{receipt?'Mis puntos y mi enlace':'Ya me inscribí · Consultar mis puntos y mi número'}</summary>
    <div className="space-y-3 pb-4">
      {!receipt&&!result&&<label className="block">Comprobante privado
        <input className="mt-1 min-h-12 w-full rounded-lg border border-violet-300 bg-white px-3 text-base" value={proof} autoComplete="off" onChange={e=>setProof(e.target.value)} />
      </label>}
      {result&&<>
        <div className="flex flex-wrap items-center justify-between gap-2"><b className="text-2xl">#{String(result.ticketNumber).padStart(4,'0')}</b>
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-200 px-3 py-1 font-bold text-amber-950"><Star size={16}/>{result.points} {result.points===1?'punto':'puntos'}</span></div>
        <progress value={result.points} max={next} className="block h-3 w-full accent-violet-700" aria-label="Avance hasta el siguiente nivel"/>
        <p>{remaining===1?'Falta 1 punto':'Faltan '+remaining+' puntos'} para llegar a {next} · {earned?plan.extra:plan.reward}</p>
        <p className="font-semibold">Reconocimientos ganados {earned} · Entregados {result.delivered}</p>
        {open&&<>
          <label className="block font-semibold">Mi enlace para invitar<input readOnly className="mt-1 min-h-11 w-full rounded-lg border border-violet-300 bg-white px-2 text-sm font-normal" value={url} onFocus={e=>e.target.select()}/></label>
          <button className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-violet-700 px-2 font-bold text-white" type="button" onClick={async()=>{
            try{await navigator.clipboard.writeText(url);setCopied(true);}catch{setError('Selecciona y copia el enlace de invitación.');}
          }}><Copy size={16}/>{copied?'Enlace copiado':'Copiar mi enlace para invitar'}</button>
          <p className="text-xs">Comparte solo el enlace. Guarda tu comprobante en privado.</p>
        </>}
      </>}
      {error&&<p role="alert">{error}</p>}
      <div className="flex flex-wrap gap-3">
        <button type="button" disabled={busy} className="min-h-11 font-bold underline" onClick={()=>void lookup()}>{busy?'Consultando…':result?'Actualizar puntos':'Consultar con mi comprobante'}</button>
        {!receipt&&result&&<button type="button" className="min-h-11 underline" onClick={()=>{setProof('');setResult(undefined);}}>Ocultar y salir</button>}
      </div>
    </div>
  </details>;
}
