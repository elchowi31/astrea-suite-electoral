import React,{useEffect,useRef,useState} from 'react';
import {CheckCircle2,Copy,Gift,MapPin,ShieldCheck} from 'lucide-react';
import {communityPolicy,type PublicDraw} from '../lib/communityDraws';
import {captureRewardLocation,type RewardLocation} from '../lib/rewardDelivery';

async function send(body:object){
  const response=await fetch('/api/community/draws',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),cache:'no-store'});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'No se pudo completar la operación.');
  return data;
}
const field='mt-1 min-h-12 w-full rounded-xl border border-slate-600 bg-slate-950 px-3 text-base text-white';
const checkbox='mt-0.5 h-5 w-5 shrink-0 accent-cyan-400';
const btn='inline-flex min-h-12 items-center justify-center gap-2 rounded-xl border border-slate-600 px-3 py-2 text-sm font-semibold disabled:opacity-60';

export function PublicDrawForm({id}:{id:string}){
  const [info,setInfo]=useState<PublicDraw|null>(null),[error,setError]=useState('');
  const [done,setDone]=useState(false),[busy,setBusy]=useState(false),[copied,setCopied]=useState(false);
  const [receipt]=useState(()=>crypto.randomUUID().replaceAll('-',''));
  const [delivery,setDelivery]=useState(false),[locating,setLocating]=useState(false);
  const [gps,setGps]=useState<Omit<RewardLocation,'confirmedForDelivery'>|null>(null);
  const [confirmed,setConfirmed]=useState(false),[gpsError,setGpsError]=useState('');
  const request=useRef(0);
  useEffect(()=>{
    let live=true;
    send({action:'info',id}).then(result=>{if(live)setInfo(result);}).catch(e=>{if(live)setError(e.message);});
    return ()=>{live=false;request.current++;};
  },[id]);
  function resetLocation(){
    request.current++;setGps(null);setConfirmed(false);setGpsError('');setLocating(false);
  }
  async function locate(){
    resetLocation();const key=request.current;setLocating(true);
    try{const point=await captureRewardLocation({consented:delivery});if(request.current===key)setGps(point);}
    catch(e){if(request.current===key)setGpsError((e as Error).message);}
    finally{if(request.current===key)setLocating(false);}
  }
  async function register(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();if(busy||locating)return;
    const values=new FormData(event.currentTarget);
    if(gps&&!confirmed){setError('Confirme el punto de entrega o quite el GPS para continuar.');return;}
    setBusy(true);setError('');
    try{
      await send({action:'register',id,receipt,policy:communityPolicy,name:values.get('name'),phone:values.get('phone'),
        accepted:values.get('accepted')==='on',deliveryAccepted:delivery,
        ...(delivery?{municipality:values.get('municipality'),address:values.get('address')}:{}),
        ...(delivery&&gps&&confirmed?{location:{...gps,confirmedForDelivery:true}}:{})});
      setDone(true);resetLocation();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <main className="min-h-dvh overflow-y-auto bg-slate-950 px-3 py-5 text-slate-100 sm:py-10">
    <div className="mx-auto max-w-lg space-y-4">
      <div className="flex items-center gap-2 text-sm font-semibold text-cyan-200"><Gift size={20}/> Astrea · Sorteos comunitarios</div>
      <section className="overflow-hidden rounded-3xl border border-slate-700 bg-slate-900 shadow-xl">
        <header className="space-y-2 border-b border-violet-700/60 bg-gradient-to-br from-indigo-950 via-violet-950 to-slate-900 p-5 sm:p-7">
          <p className="text-xs font-bold uppercase tracking-widest text-violet-200">Participación gratuita</p>
          <h1 className="break-words text-2xl font-bold">{info?.name||(error?'Sorteo no disponible':'Consultando sorteo…')}</h1>
          {info&&<><p className="text-sm text-slate-300">Organiza {info.organization}</p>
            <p className="break-words text-lg font-semibold text-amber-200">{info.prize} · {info.quantity} {info.quantity===1?'premio':'premios'}</p></>}
        </header>
        {info&&(done?<div className="space-y-4 p-5" role="status">
          <CheckCircle2 className="text-emerald-300" size={35}/>
          <h2 className="text-xl font-bold">Inscripción confirmada</h2>
          <p className="text-sm text-slate-300">Conserva tu comprobante privado. La organización podrá contactarte si ganas.</p>
          <code className="block break-all rounded-lg bg-slate-950 p-3 text-xs text-cyan-100">{id+'.'+receipt}</code>
          <button type="button" className={btn} onClick={async()=>{try{await navigator.clipboard.writeText(id+'.'+receipt);setCopied(true);}catch{setError('Selecciona y copia el comprobante que aparece arriba.');}}}><Copy size={16}/>{copied?'Copiado':'Copiar comprobante'}</button>
          <p className="text-xs text-slate-400">El comprobante no te incorpora a ningún equipo. Si en el futuro decides informar cómo llegaste a la organización, podrás usarlo voluntariamente desde tu perfil.</p>
        </div>:info.state!=='open'?<p className="p-6" role="status">{info.state==='cancelled'?'Sorteo cancelado.':info.state==='drawn'?'Sorteo realizado. La organización contactará a las personas ganadoras.':'Inscripciones cerradas.'}</p>:
        <form onSubmit={register} className="p-5 sm:p-6">
          <fieldset className="min-w-0 space-y-4 text-sm" disabled={busy}>
            <p className="text-slate-300">Una inscripción por celular. Selección aleatoria al cerrar el registro. Participar no exige compras ni vinculación a un equipo.</p>
            <label className="block">Nombre completo<input name="name" autoComplete="name" required maxLength={150} className={field}/></label>
            <label className="block">Celular en Colombia<input name="phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="300 000 0000" required maxLength={26} className={field}/></label>
            <label className="flex items-start gap-3"><input type="checkbox" name="accepted" required className={checkbox}/>Autorizo a {info.organization} a registrar mi nombre y celular para este sorteo y contactarme si gano.</label>
            <div className="space-y-3 rounded-2xl border border-slate-700 bg-slate-950/50 p-4">
              <label className="flex items-start gap-3"><input type="checkbox" className={checkbox} checked={delivery} onChange={e=>{resetLocation();setDelivery(e.target.checked);}}/>Autorizo compartir mi dirección o ubicación para entregar el premio (opcional).</label>
              {delivery&&<>
                <label className="block">Municipio (opcional)<input className={field} name="municipality" maxLength={100}/></label>
                <label className="block">Dirección o referencia (opcional)<input className={field} name="address" maxLength={250}/></label>
                <button type="button" className={btn+' w-full text-cyan-200'} onClick={locate} disabled={locating}><MapPin size={16}/>{locating?'Obteniendo ubicación…':'Tomar mi ubicación GPS'}</button>
                {gpsError&&<p role="alert" className="text-amber-200">{gpsError}</p>}
                {gps&&<><p className="text-xs text-cyan-100">{gps.latitude.toFixed(6)}, {gps.longitude.toFixed(6)} · Precisión aproximada de {Math.round(gps.accuracyMeters)} m</p>
                  <label className="flex gap-3"><input className={checkbox} type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Confirmo este punto para la entrega.</label>
                  <button className="min-h-11 underline" type="button" onClick={resetLocation}>Quitar GPS</button></>}
              </>}
            </div>
            <button className={btn+' w-full border-cyan-300 bg-cyan-300 text-slate-950'} disabled={busy||locating}>{busy?'Guardando…':'Inscribirme gratis'}</button>
            <p className="flex gap-2 text-xs text-slate-400"><ShieldCheck className="shrink-0" size={16}/>La ubicación es opcional. Tus datos no aparecen en el enlace público.</p>
          </fieldset>
        </form>)}
        {error&&<p className="m-4 rounded-xl bg-amber-950 p-3 text-sm text-amber-100" role="alert">{error}</p>}
      </section>
    </div>
  </main>;
}
