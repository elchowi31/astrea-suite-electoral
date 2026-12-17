import React,{useEffect,useState} from 'react';
import {CheckCircle2,Copy,MapPin,ShieldCheck} from 'lucide-react';
import {ticketLabel} from '../lib/rewardMap';
import {communityPolicy,type PublicDraw} from '../lib/communityDraws';
import {captureRewardLocation} from '../lib/rewardDelivery';

async function send(body:object){
  const response=await fetch('/api/community/draws',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'No se pudo completar la operación.');
  return data;
}
const field='mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 text-base font-normal placeholder:text-slate-600';
const checkbox='mt-0.5 h-5 w-5 shrink-0 accent-violet-700';
const btn='inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-violet-200 px-3 py-2 text-sm font-semibold disabled:opacity-60';

export function PublicDrawForm({id}:{id:string}){
  const [info,setInfo]=useState<PublicDraw|null>(null),[error,setError]=useState('');
  const [done,setDone]=useState(false),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
  const [number,setNumber]=useState<number>();
  const [receipt]=useState(()=>crypto.randomUUID().replaceAll('-',''));
  const [manual,setManual]=useState(false),[locating,setLocating]=useState(false);
  useEffect(()=>{
    let live=true;
    send({action:'info',id}).then(result=>{if(live){setInfo(result);document.title=result.name+' · '+result.organization;}}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[id]);
  async function register(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy)return;
    const values=new FormData(event.currentTarget);
    const accepted=values.get('accepted')==='on';
    if(!accepted)return;
    setBusy(true);setError('');
    try{
      let delivery;
      if(manual){
        delivery={municipality:values.get('municipality'),address:values.get('address')};
      }else{
        setLocating(true);
        try{
          const gps=await captureRewardLocation({consented:accepted});
          if(!gps.latitude&&!gps.longitude)throw new Error('No se obtuvo la ubicación. Escribe la dirección para continuar.');
          delivery={location:{...gps,confirmedForDelivery:true}};
        }catch(e){setManual(true);setError((e as Error).message);return;}
        finally{setLocating(false);}
      }
      const result=await send({action:'register',id,receipt,policy:communityPolicy,name:values.get('name'),phone:values.get('phone'),
        accepted,deliveryAccepted:accepted,...delivery});
      setNumber(result.ticketNumber);setDone(true);
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <main className="min-h-dvh overflow-y-auto px-3 py-4 sm:py-8">
    <div className="mx-auto max-w-lg">
      <section className="overflow-hidden rounded-3xl border border-white bg-white shadow-xl shadow-violet-900/10">
        <header className="relative isolate overflow-hidden bg-linear-to-br from-indigo-900 via-violet-800 to-violet-700 p-5 text-white sm:p-7">
          <div aria-hidden className="absolute -right-8 -top-9 -z-10 size-48 rounded-full border-[26px] border-white/5 bg-white/5"/>
          <img aria-hidden src="/regalo.svg" className="absolute right-3 top-6 w-20 sm:right-5 sm:w-28" alt=""/>
          <div className="pr-20 sm:pr-28">
            <p className="text-[11px] font-bold uppercase tracking-widest text-teal-200">Sorteo gratuito</p>
            <h1 className="mt-2 break-words text-2xl leading-tight font-bold tracking-tight sm:text-3xl">{info?.name||(error?'Sorteo no disponible':'Consultando sorteo…')}</h1>
            {info&&<p className="mt-2 break-words text-sm text-violet-100">Organiza <strong className="text-white">{info.organization}</strong></p>}
          </div>
          {info&&<p className="mt-4 break-words border-t border-white/20 pt-3 text-sm font-semibold text-white">{info.quantity===1?'Premio':'Premios'} · {info.quantity>1?info.quantity+' × ':''}{info.prize}</p>}
        </header>
        {info&&(done?<div className="space-y-4 p-5" role="status">
          <CheckCircle2 className="text-emerald-700" size={35}/>
          <h2 className="text-xl font-bold">Inscripción confirmada</h2>
          {number&&<div className="rounded-xl border border-violet-200 bg-violet-50 p-4 text-center text-violet-900">
            <p className="text-sm font-medium">Tu número para el sorteo</p>
            <strong className="text-4xl tracking-wide tabular-nums">{ticketLabel(number)}</strong>
          </div>}
          <p className="text-sm text-slate-600">Conserva tu comprobante privado. La organización podrá contactarte si ganas.</p>
          <code className="block break-all rounded-lg bg-violet-50 p-3 text-xs text-violet-900 select-all">{id+'.'+receipt}</code>
          <button type="button" className={btn} onClick={async()=>{try{await navigator.clipboard.writeText(id+'.'+receipt);setCopied(true);}catch{setError('Selecciona y copia el comprobante que aparece arriba.');}}}><Copy size={16}/>{copied?'Copiado':'Copiar comprobante'}</button>
          <p className="text-xs text-slate-600">¡Gracias por participar!</p>
        </div>:info.state!=='open'?<p className="p-6" role="status">{info.state==='cancelled'?'Sorteo cancelado.':info.state==='drawn'?'Sorteo realizado. La organización contactará a las personas ganadoras.':'Inscripciones cerradas.'}</p>:
        <form onSubmit={register} className="p-5 sm:p-6">
          <fieldset className="min-w-0 space-y-4 text-sm" disabled={busy}>
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Inscríbete gratis</h2>
              <p className="text-slate-600">Una inscripción por celular. La selección será al azar.</p>
            </div>
            <label className="block font-semibold">Nombre completo<input name="name" autoComplete="name" required maxLength={150} className={field}/></label>
            <label className="block font-semibold">Celular en Colombia<input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="300 000 0000" required maxLength={26} className={field}/></label>
            <div className="rounded-2xl border border-violet-100 bg-violet-50/60 px-4 pt-3">
              <h3 className="flex items-center gap-2 font-semibold text-violet-900"><MapPin size={17}/>Lugar de entrega</h3>
              {manual?<div className="mt-3 space-y-3">
                <label className="block">Municipio<input className={field} autoComplete="address-level2" name="municipality" maxLength={100} required/></label>
                <label className="block">Dirección o referencia<input className={field} autoComplete="street-address" name="address" minLength={4} maxLength={250} required/></label>
              </div>:<p className="mt-1 text-slate-700">Si estás en el lugar de entrega, pulsa «Enviar dirección». Usaremos tu ubicación actual una sola vez para completar la inscripción.</p>}
              <button type="button" className="min-h-11 text-left font-semibold text-violet-800 underline underline-offset-4"
                onClick={()=>{setManual(!manual);setError('');}}>{manual?'Usar mi ubicación actual':'Escribir mi dirección'}</button>
            </div>
            <label className="flex items-start gap-3"><input type="checkbox" name="accepted" required className={checkbox}/>Autorizo a {info.organization} a registrar mi nombre y celular para el sorteo y {manual?'mi dirección':'mi ubicación actual'} para la entrega del premio si gano.</label>
            {error&&<p className="rounded-xl bg-amber-100 p-3 text-amber-950" role="alert">{error}</p>}
            <button type="submit" className={btn+' w-full border-violet-700 bg-violet-700 text-white hover:bg-violet-800'} disabled={busy}>
              <MapPin size={17}/>{locating?'Obteniendo ubicación…':busy?'Confirmando inscripción…':'Enviar dirección'}
            </button>
            <p className="flex gap-2 text-xs text-slate-600"><ShieldCheck className="shrink-0" size={16}/>Tus datos son privados y los administra la organización en Astrea.</p>
          </fieldset>
        </form>)}
        {error&&!info&&<button className={btn+' m-4'} type="button" onClick={()=>window.location.reload()}>Volver a intentar</button>}
        {error&&(!info||done)&&<p className="m-4 rounded-xl bg-amber-100 p-3 text-sm text-amber-950" role="alert">{error}</p>}
      </section>
    </div>
  </main>;
}
