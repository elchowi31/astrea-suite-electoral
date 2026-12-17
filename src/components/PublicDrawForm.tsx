import {PersonalPoints,PointsGuide} from './DrawPoints';
import React,{useEffect,useState} from 'react';
import {CheckCircle2,CalendarDays,Copy,MapPin,Radio,ShieldCheck} from 'lucide-react';
import {DrawBoard} from './DrawBoard';
import {communityPolicy,drawDate,type PublicDraw} from '../lib/communityDraws';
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
  const [watch,setWatch]=useState(()=>new URLSearchParams(window.location.search).has('en-vivo'));
  const [offline,setOffline]=useState(false);
  const [number,setNumber]=useState<number>();
  const [invitation,setInvitation]=useState(()=>new URLSearchParams(window.location.search).get('invitacion')||'');
  const [origin,setOrigin]=useState('');
  const [receipt]=useState(()=>crypto.randomUUID().replaceAll('-',''));
  const voucher=id+'.'+receipt+(origin?'.'+origin:'');
  const [manual,setManual]=useState(false),[locating,setLocating]=useState(false);
  useEffect(()=>{
    let live=true;
    send({action:'info',id}).then(result=>{if(live){setInfo(result);document.title=result.name+' · '+result.organization;}}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;};
  },[id]);
  useEffect(()=>{
    if(!info||info.state==='cancelled'||info.state==='drawn')return;
    let closed=false,loading=false,timer:number|undefined;
    const delay=info.state==='live'?2500:watch||info.state==='closed'?6500:45000;
    function schedule(){timer=window.setTimeout(refresh,delay);}
    async function refresh(){
      if(closed||loading||document.hidden)return;
      window.clearTimeout(timer);loading=true;
      try{
        const response=await fetch('/api/community/draws?live='+encodeURIComponent(id),{credentials:'omit'});
        if(!response.ok)throw new Error();
        const next:PublicDraw=await response.json();
        if(!closed){
          setOffline(false);
          setInfo(previous=>previous&&((previous.revealed?.length||0)>(next.revealed?.length||0)||
            previous.state==='live'&&['open','closed'].includes(next.state))?previous:next);
          document.title=next.name+' · '+next.organization;
        }
      }catch{if(!closed)setOffline(true);}
      finally{loading=false;if(!closed)schedule();}
    }
    schedule();
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('online',refresh);
    return ()=>{closed=true;window.clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('online',refresh);};
  },[id,watch,info?.state]);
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
        accepted,invitation,deliveryAccepted:accepted,...delivery});
      setOrigin(result.origin||'');setNumber(result.ticketNumber);setDone(true);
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
        {info&&<div className="space-y-3 bg-violet-50 px-5 py-4 text-sm text-violet-950 sm:px-6">
          <div className="flex items-start gap-3">
            <CalendarDays size={21} className="mt-0.5 shrink-0 text-violet-700"/>
            <div><p className="font-bold">{drawDate(info.scheduledAt)}</p>
              <p className="text-xs text-violet-800">{info.scheduledAt?'Hora de Colombia · ':''}Sorteo en vivo de cuatro cifras</p>
            </div>
          </div>
          {info.state==='open'&&<button type="button" className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-violet-300 bg-white px-3 font-bold text-violet-800 hover:bg-violet-100"
            onClick={()=>setWatch(!watch)}><Radio size={17}/>{watch?(done?'Volver a mi comprobante':'Volver a la inscripción'):'Ver sorteo en vivo'}</button>}
          {info.state!=='cancelled'&&(watch||info.state!=='open')&&
            <DrawBoard digits={info.revealed||''} mode={info.state==='drawn'?'drawn':info.state==='live'?'live':'waiting'} quantity={info.quantity}/>}
          {offline&&<p role="status">Se interrumpió la actualización. Intentando reconectar…</p>}
        </div>}
        {info&&(done?<div className="space-y-4 p-5" role="status">
          <CheckCircle2 className="text-emerald-700" size={35}/>
          <h2 className="text-xl font-bold">Inscripción confirmada</h2>
          {number&&<DrawBoard digits={String(number).padStart(4,'0')} mode="ticket"/>}
          <p className="text-sm text-slate-600">Conserva tu comprobante privado. La organización podrá contactarte si ganas.</p>
          <code className="block break-all rounded-lg bg-violet-50 p-3 text-xs text-violet-900 select-all">{voucher}</code>
          <button type="button" className={btn} onClick={async()=>{try{await navigator.clipboard.writeText(voucher);setCopied(true);}catch{setError('Selecciona y copia el comprobante que aparece arriba.');}}}><Copy size={16}/>{copied?'Copiado':'Copiar comprobante'}</button>
          {error&&<p role="alert">{error}</p>}
          <p className="text-xs text-slate-600">¡Gracias por participar!</p>
        </div>:info.state!=='open'?<p className="p-6" role="status">{info.state==='cancelled'?'Sorteo cancelado.':info.state==='drawn'?'Sorteo realizado. La organización contactará a las personas ganadoras.':info.state==='live'?'Sigue las cifras a medida que se publican.':'Inscripciones cerradas. Espera aquí el inicio del sorteo.'}</p>:watch?
        <p className="p-5 text-sm text-slate-600">El sorteo aún no comienza. Las cifras aparecerán aquí en directo.</p>:
        <form onSubmit={register} className="p-5 sm:p-6">
          <fieldset className="min-w-0 space-y-4 text-sm" disabled={busy}>
            <div className="space-y-1">
              <h2 className="text-xl font-bold">Inscríbete gratis</h2>
              <p className="text-slate-600">Una inscripción por celular. Al confirmar, recibirás un número aleatorio único de cuatro cifras.</p>
            </div>
            <PointsGuide plan={info.pointPlan}/>
            {invitation&&<div className="text-xs text-slate-700">
              {invitation.startsWith('p')?'Tu inscripción sumará un punto a quien te invitó. No compartiremos tus datos con esa persona.':'El comprobante privado incluirá la referencia de esta invitación. Solo tú decides si lo usas después.'}
              <button type="button" className="block min-h-11 font-semibold text-violet-800 underline" onClick={()=>{setInvitation('');setError('');}}>Continuar sin invitación</button>
            </div>}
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
              <MapPin size={17}/>{locating?'Obteniendo ubicación…':busy?'Confirmando inscripción…':'Enviar dirección y obtener mi número'}
            </button>
            <p className="flex gap-2 text-xs text-slate-600"><ShieldCheck className="shrink-0" size={16}/>Tus datos son privados y los administra la organización en Astrea.</p>
          </fieldset>
        </form>)}
        {info&&info.state!=='cancelled'&&!watch&&<div className="space-y-3 px-5 pb-5">
          <PersonalPoints id={id} receipt={done?receipt:undefined} send={send} open={info.state==='open'} plan={info.pointPlan}/>
          {(done||info.state!=='open')&&<PointsGuide plan={info.pointPlan}/>}
        </div>}
        {error&&!info&&<button className={btn+' m-4'} type="button" onClick={()=>window.location.reload()}>Volver a intentar</button>}
        {error&&(!info||done)&&<p className="m-4 rounded-xl bg-amber-100 p-3 text-sm text-amber-950" role="alert">{error}</p>}
      </section>
    </div>
  </main>;
}
