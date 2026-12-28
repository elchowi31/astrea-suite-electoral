import React,{useEffect,useState} from 'react';
import {ArrowRight,CheckCircle2,Mail} from 'lucide-react';
import {PasswordInput} from './common/PasswordInput';
import {accountError,beginPersonalRegistration,confirmRegistrationCode,resendPersonalRegistration} from '../lib/userProvisioning';

type Step='email'|'sent'|'existing'|'ready'|'code';
type Props={children:React.ReactNode; onComplete:(email:string,password:string)=>Promise<void>; onLogin:(email:string)=>void};
const input='min-h-11 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-sm text-white focus:border-cyan-400 focus:outline-none';
const primary='flex w-full min-h-12 items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-3 text-sm font-bold text-white hover:bg-blue-500 disabled:opacity-60';
const link='min-h-11 rounded-lg px-2 text-xs font-semibold text-cyan-300 hover:underline disabled:opacity-60';
export const registrationReturn=()=>typeof window!=='undefined'&&new URLSearchParams(window.location.search).get('registro')==='correo';

export function PersonalRegistration({children,onComplete,onLogin}:Props){
  const [step,setStep]=useState<Step>(()=>registrationReturn()?'ready':'email');
  const [email,setEmail]=useState(''),[address,setAddress]=useState('');
  const [password,setPassword]=useState(''),[repeat,setRepeat]=useState(''),[code,setCode]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[seconds,setSeconds]=useState(0);
  const normalized=email.trim().toLowerCase();
  const complete=step==='ready'||step==='code';
  useEffect(()=>{
    if(!seconds)return;
    const id=window.setTimeout(()=>setSeconds(n=>Math.max(0,n-1)),1000);
    return ()=>window.clearTimeout(id);
  },[seconds]);
  const change=(next:Step)=>{
    setError('');setPassword('');setRepeat('');setCode('');setStep(next);
    if(next==='email')setAddress('');
  };
  const send=async(resend=false)=>{
    if(busy||resend&&seconds)return;
    setBusy(true);setError('');
    try{
      const result=resend?await resendPersonalRegistration(normalized).then(()=>'sent'):await beginPersonalRegistration(normalized);
      setAddress(normalized);
      if(result==='sent'){setSeconds(60);change('sent');}
      else change('existing');
    }catch(e){setError(accountError(e));}
    finally{setBusy(false);}
  };
  const submit=async(e:React.FormEvent)=>{
    e.preventDefault();
    if(busy)return;
    if(step==='email'){await send();return;}
    if(!complete)return;
    if(address&&address!==normalized){change('email');return;}
    if(password.length<8){setError('Utilice 8 caracteres o más.');return;}
    if(step==='code'&&password!==repeat){setError('Las contraseñas no coinciden.');return;}
    setBusy(true);setError('');
    try{
      if(step==='code'){
        await confirmRegistrationCode(normalized,code,password);
        // El código se consumió. Si la conexión falla al guardar, se puede volver a intentar sin reutilizarlo.
        setStep('ready');setCode('');setRepeat('');
      }
      await onComplete(normalized,password);
    }catch(e){setError(accountError(e));}
    finally{setBusy(false);}
  };
  return <form id="form-register-user" onSubmit={submit} autoComplete="on" className="min-w-0 space-y-4 text-xs">
    <fieldset disabled={busy} className="min-w-0 space-y-4">
      <div className="space-y-2 rounded-2xl border border-blue-800/60 bg-blue-950/30 p-4">
        <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-wider text-blue-300">
          {complete?<CheckCircle2 size={16}/>:<Mail size={16}/>} {complete?'3 de 3 · Completar registro':step==='email'?'1 de 3 · Tu correo':'2 de 3 · Confirmar correo'}
        </div>
        {step==='email'&&<p className="leading-relaxed text-slate-200">Crea una organización propia. Te enviaremos un enlace de un solo uso para elegir tu contraseña.</p>}
        <label htmlFor="input-reg-email" className="block font-semibold text-slate-200">Correo electrónico</label>
        <input id="input-reg-email" className={input} autoCapitalize="none" autoComplete="email" type="email" required maxLength={254} placeholder="nombre@correo.com" readOnly={!!address} value={email} onChange={e=>{setEmail(e.target.value);setError('');}}/>
        {address&&<button type="button" onClick={()=>change('email')} className={link}>Cambiar correo</button>}
      </div>
      {step==='email'&&<>
        <button id="btn-submit-register" className={primary} type="submit">{busy?'Enviando…':'Enviar código por correo'} <ArrowRight size={16}/></button>
        <button type="button" className={link} onClick={()=>change('ready')}>Ya creé mi contraseña y quiero terminar</button>
      </>}
      {(step==='sent'||step==='existing')&&<div className="space-y-3">
        <div role="status" className="rounded-xl bg-slate-950 p-4 text-sm leading-relaxed text-slate-200">
          {step==='sent'?<><strong className="text-cyan-200">Revisa tu correo y la carpeta de spam.</strong> El mensaje puede decir «Cambia la contraseña». El código está dentro del enlace. Ábrelo, elige una contraseña de 8 caracteres o más y vuelve aquí.</>:
            <>Este correo ya está registrado o tiene un registro pendiente. Si ya tienes una cuenta, usa <button type="button" className={link} onClick={()=>onLogin(normalized)}>Ingreso directo</button>. Si falta completar el registro, continúa con la contraseña que creaste o solicita otro enlace.</>}
        </div>
        <button type="button" className={primary} onClick={()=>change('ready')}>Ya tengo mi contraseña <ArrowRight size={16}/></button>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <button type="button" className={link} onClick={()=>change('code')}>Pegar enlace o código</button>
          <button type="button" className={link} disabled={seconds>0||busy} onClick={()=>void send(true)}>{seconds?'Reenviar en '+seconds+' s':'Reenviar enlace'}</button>
        </div>
      </div>}
      {complete&&<>
        {step==='code'&&<label className="block space-y-2 text-slate-200">
          <span>Pega el enlace completo sin abrir o su código de un solo uso</span>
          <input required className={input} autoComplete="one-time-code" autoCapitalize="none" spellCheck={false} maxLength={4096} value={code} onChange={e=>setCode(e.target.value)}/>
        </label>}
        <div className="space-y-2">
          <label htmlFor="input-reg-pass" className="block font-semibold text-slate-200">{step==='code'?'Crea tu contraseña':'Contraseña creada con el enlace'}</label>
          <PasswordInput id="input-reg-pass" required minLength={8} className={input} autoComplete={step==='code'?'new-password':'current-password'} placeholder="Mínimo 8 caracteres" value={password} onChange={e=>setPassword(e.target.value)}/>
          {step==='code'&&<><label htmlFor="repeat-reg-pass" className="block text-slate-200">Confirma la contraseña</label>
            <PasswordInput id="repeat-reg-pass" required minLength={8} className={input} autoComplete="new-password" value={repeat} onChange={e=>setRepeat(e.target.value)}/></>}
        </div>
        <h3 className="border-t border-slate-700 pt-3 text-sm font-semibold text-slate-100">Datos de tu organización</h3>
        {children}
        <button id="btn-submit-register" type="submit" className={primary}>{busy?'Confirmando…':'Crear cuenta e ingresar'} <ArrowRight size={16}/></button>
        <button type="button" className={link} onClick={()=>change(address?'sent':'email')}>Volver al paso anterior</button>
      </>}
      {error&&<p role="alert" className="break-words rounded-xl border border-rose-700 bg-rose-950/60 p-3 text-sm text-rose-100">{error}</p>}
    </fieldset>
    <button type="button" className={link} disabled={busy} onClick={()=>onLogin(normalized)}>Ya tengo cuenta · Ingreso directo</button>
  </form>;
}
