import React,{useEffect,useState} from 'react';
import {Check,Copy,ExternalLink,Gift,Pencil,Plus,Radio} from 'lucide-react';
import {DrawConversion} from './DrawConversion';
import {defaultPoints} from '../lib/drawProgress';
import {authenticatedFetch,API_BASE_URL} from '../lib/firebase';
import {drawDate,drawDateInput,publicHost,registrationPath,type NativeDraw} from '../lib/communityDraws';
import {DrawBoard} from './DrawBoard';
import type {Draw} from '../lib/rewardMap';
import type {Tenant} from '../types';

const field='mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm text-white';
const button='inline-flex min-h-11 items-center justify-center gap-2 rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold hover:border-cyan-400 disabled:opacity-50';
const primary=button+' border-violet-500 bg-violet-600 text-white';
export async function request(body:object){
  const response=await authenticatedFetch('/api/community/draws',{method:'POST',body:JSON.stringify(body)});
  const data=await response.json();
  if(!response.ok)throw new Error(data.error||'La operación no se completó.');
  return data;
}
const ident=()=>'astrea-'+crypto.randomUUID().replaceAll('-','');
export function CreateCommunityDraw({tenants,home,onCreated}:{tenants:Tenant[];home:string;onCreated:(id:string)=>void}){
  const [open,setOpen]=useState(false),[busy,setBusy]=useState(false),[id,setId]=useState('');
  const [error,setError]=useState('');
  const active=tenants.filter(t=>t.active);
  async function create(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();
    if(busy)return;
    const values=new FormData(e.currentTarget);
    setBusy(true);setError('');
    try{
      const data=await request({action:'create',id,name:values.get('name'),prize:values.get('prize'),
        tenantId:values.get('tenant'),schedule:values.get('schedule'),quantity:Number(values.get('quantity'))});
      onCreated(data.id);setOpen(false);
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  if(!open)return <button type="button" className={primary} disabled={!active.length}
    onClick={()=>{setOpen(true);setId(ident());setError('');}}><Plus size={16}/>Crear sorteo comunitario</button>;
  return <form onSubmit={create} className="space-y-3 rounded-2xl border border-violet-700 bg-slate-900 p-4">
    <h2 className="font-semibold">Nuevo sorteo gratuito en Astrea</h2>
    <fieldset disabled={busy} className="grid min-w-0 gap-3 text-sm sm:grid-cols-2 lg:grid-cols-[1fr_1fr_1fr_8rem]">
      <label className="min-w-0">Organización<select required name="tenant" defaultValue={home} className={field}>{active.map(t=><option key={t.tenantId} value={t.tenantId}>{t.name}</option>)}</select></label>
      <label className="min-w-0">Nombre del sorteo<input className={field} name="name" maxLength={150} required/></label>
      <label className="min-w-0">Premio por persona<input className={field} name="prize" maxLength={150} required/></label>
      <label className="min-w-0">Ganadores<input className={field} type="number" min={1} max={100} step={1} name="quantity" defaultValue={1} required/></label>
      <label className="min-w-0 sm:col-span-2">Fecha y hora del sorteo en Colombia<input className={field} name="schedule" type="datetime-local"/></label>
    </fieldset>
    <p className="text-xs text-slate-300">Al crear el sorteo se abre la inscripción por enlace. Una participación por celular y un premio por ganador. El enlace se comparte de forma manual.</p>
    {error&&<p role="alert" className="text-sm text-amber-200">{error}</p>}
    <div className="flex flex-wrap gap-2">
      <button className={primary} type="submit" disabled={busy}>{busy?'Creando…':'Crear y obtener enlace'}</button>
      <button type="button" className={button} disabled={busy} onClick={()=>setOpen(false)}>Cancelar</button>
    </div>
  </form>;
}

const labels={live:'En vivo',open:'Inscripciones abiertas',closed:'Inscripciones cerradas',drawn:'Sorteo realizado',cancelled:'Sorteo cancelado'};
const operations={close:'Cerrar inscripciones',reopen:'Reabrir inscripciones',pick:'Iniciar sorteo en vivo',cancel:'Cancelar sorteo'};
type Operation=keyof typeof operations;
function DrawEditor({draw,refresh}:{draw:NativeDraw;refresh:()=>void}){
  const plan=draw.pointPlan||defaultPoints;
  const locked=Object.keys(draw.invites||{}).length>0;
  const [revision,setRevision]=useState<number|null>(null);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[saved,setSaved]=useState(false);
  async function save(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const fields=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      await request({action:'edit',id:draw.publicSlug||draw.id,tenantId:draw.tenantId,revision,
        title:fields.get('title'),schedule:fields.get('schedule'),prize:fields.get('prize'),quantity:Number(fields.get('quantity')),
        pointPlan:locked?plan:{goal:Number(fields.get('goal')),step:Number(fields.get('step')),reward:fields.get('reward'),extra:fields.get('extra')},
        shareSlug:String(fields.get('link')||'').trim()});
      setRevision(null);setSaved(true);
      if(draw.awaitingStorage)refresh();
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  if(revision===null)return <div className="space-y-2">
    <button className={button+' w-full bg-slate-800 text-cyan-200'} type="button"
      onClick={()=>{setSaved(false);setError('');setRevision(draw.editRevision||0);}}>
      <Pencil size={15}/>Editar sorteo</button>
    {saved&&<p role="status" className="text-emerald-200">Cambios guardados. Se conservan los inscritos y el enlace anterior.</p>}
  </div>;
  return <form onSubmit={save} className="space-y-3 rounded-xl border border-cyan-800 bg-slate-950 p-3">
    <h3 className="text-sm font-semibold text-cyan-200">Editar sorteo</h3>
    <fieldset disabled={busy} className="min-w-0 space-y-3">
      <label className="block">Nombre del sorteo y título público<input name="title" className={field} required maxLength={150} defaultValue={draw.publicTitle||draw.name}/></label>
      <label className="block">Premio por ganador<textarea name="prize" required maxLength={150}
        className={field+' min-h-24 py-2'} defaultValue={draw.prize}/></label>
      <label className="block">Cantidad de ganadores<input type="number" name="quantity" min={1} max={100} step={1} required defaultValue={draw.quantity} className={field}/></label>
      <label className="block">Fecha y hora del sorteo en Colombia<input type="datetime-local" name="schedule" className={field}
        defaultValue={drawDateInput(draw.scheduledAt)}/></label>
      <p className="text-slate-300">Para un kit, escribe todos los artículos en el premio y deja un ganador.</p>
      <details className="rounded-lg border border-amber-800 p-2">
        <summary className="cursor-pointer py-3 font-bold text-amber-200">Puntos y reconocimientos</summary>
        <p>Un punto por inscripción directa válida. La meta y las recompensas quedan fijas al sumar el primer punto.</p>
        <fieldset disabled={locked} className="mt-2 min-w-0 space-y-2">
          <label className="block">Meta inicial<input name="goal" className={field} required type="number" min={1} max={9999} defaultValue={plan.goal}/></label>
          <label className="block">Recompensa por la meta<input name="reward" className={field} required maxLength={100} defaultValue={plan.reward}/></label>
          <label className="block">Puntos por cada adicional<input name="step" className={field} required type="number" min={1} max={9999} defaultValue={plan.step}/></label>
          <label className="block">Recompensa adicional<input name="extra" className={field} required maxLength={100} defaultValue={plan.extra}/></label>
        </fieldset>
      </details>
      {!draw.shareSlug&&<label className="block">Nuevo enlace corto (opcional)
        <input name="link" className={field} minLength={6} maxLength={40} placeholder="kit-de-soluciones" autoCapitalize="none" spellCheck={false}/>
        <span className="mt-1 block text-slate-400">Minúsculas, números y guiones. El enlace anterior seguirá activo.</span>
      </label>}
      <p className="text-slate-300">Al guardar se actualizan el tablero y el formulario público del mismo sorteo.</p>
      {error&&<p role="alert" className="text-amber-200">{error}</p>}
      <div className="flex flex-wrap gap-2">
        <button type="submit" className={primary}>{busy?'Guardando…':'Guardar cambios'}</button>
        <button type="button" className={button} onClick={()=>setRevision(null)}>Cancelar</button>
      </div>
    </fieldset>
  </form>;
}

function LiveConsole({draw,url}:{draw:NativeDraw;url:string}){
  const [demo,setDemo]=useState<number|null>(null);
  const [error,setError]=useState(''),[waiting,setWaiting]=useState(false);
  const step=draw.revealed?.length||0;
  const live=draw.state==='live',final=draw.state==='drawn';
  async function reveal(){
    if(waiting||!live)return;
    setWaiting(true);setError('');
    try{
      await request({action:'reveal',id:draw.publicSlug||draw.id,tenantId:draw.tenantId,step});
      window.setTimeout(()=>setWaiting(false),3800);
    }catch(e){setWaiting(false);setError((e as Error).message);}
  }
  if(draw.state==='cancelled')return null;
  return <section className="space-y-3 rounded-xl border border-violet-800 bg-slate-900 p-3 text-xs">
    <h3 className="flex items-center gap-2 font-bold text-violet-200"><Radio size={17}/>Sorteo en vivo · 4 cifras</h3>
    <p className="font-semibold">{drawDate(draw.scheduledAt)}{draw.scheduledAt?' · Colombia':''}</p>
    {(live||final)&&<DrawBoard mode={live?'live':'drawn'} quantity={draw.quantity} digits={draw.revealed||''}/>}
    {live&&<button className={primary+' w-full'} type="button" disabled={waiting} onClick={reveal}>
      {waiting?'Publicando…':'Revelar cifra '+(step%4+1)+' de 4'}</button>}
    {!live&&!final&&demo!==null&&<>
      <DrawBoard mode="preview" digits={'4072'.slice(0,demo)}/>
      <p>Simulación local. No elige ganadores ni se transmite.</p>
      <button type="button" className={primary+' w-full'} onClick={()=>setDemo(demo===4?0:demo+1)}>
        {demo===4?'Repetir ensayo':'Probar cifra '+(demo+1)+' de 4'}</button>
    </>}
    <div className="flex flex-wrap gap-2">
      {!live&&!final&&<button className={button} type="button" onClick={()=>setDemo(demo===null?0:null)}>{demo===null?'Ensayar sorteo':'Salir del ensayo'}</button>}
      <a className={button} href={url+'?en-vivo=1'} target="_blank" rel="noreferrer">Abrir sala pública</a>
    </div>
    {error&&<p role="alert" className="text-amber-200">{error}</p>}
  </section>;
}

export function drawUrl(draw:NativeDraw){
  const origin=API_BASE_URL||window.location.hostname==='astrea-suite-electoral.vercel.app'?'https://'+publicHost:window.location.origin;
  return origin+registrationPath(draw.shareSlug||draw.publicSlug||draw.id);
}
export function CommunityDrawControls({draw,refresh}:{draw:NativeDraw;key?:string;refresh:()=>void}){
  const [confirm,setConfirm]=useState<Operation|null>(null),[busy,setBusy]=useState(false);
  const [error,setError]=useState(''),[copied,setCopied]=useState(false);
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    setNow(Date.now());
    if(!draw.scheduledAt||draw.state!=='closed')return;
    const timer=window.setInterval(()=>setNow(Date.now()),5000);
    return ()=>window.clearInterval(timer);
  },[draw.scheduledAt,draw.state]);
  const early=!!draw.scheduledAt&&now<Date.parse(draw.scheduledAt);
  const publicId=draw.publicSlug||draw.id;
  const url=drawUrl(draw);
  useEffect(()=>{setConfirm(null);setCopied(false);},[draw.state,draw.registered,draw.editRevision]);
  async function act(op:Operation){
    if(busy)return;
    setBusy(true);setError('');
    try{await request({action:op,id:publicId,tenantId:draw.tenantId,expected:draw.registered});setConfirm(null);}
    catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  const action=(op:Operation)=><button className={op==='pick'?primary:button} type="button" disabled={busy||(op==='pick'&&(draw.registered<draw.quantity||early))}
    onClick={()=>{setError('');setConfirm(op);}}>{op==='pick'&&<Gift size={15}/>}{operations[op]}</button>;
  return <>
    <section className="space-y-3 rounded-xl border border-violet-800 bg-slate-900 p-3 text-xs">
      <div className="flex flex-wrap justify-between gap-2"><strong className="text-violet-200">{labels[draw.state]}</strong>
        <span>{draw.quantity} {draw.quantity===1?'premio':'premios'}</span></div>
      {!confirm&&!draw.results&&(draw.state==='open'||draw.state==='closed')&&<DrawEditor draw={draw} refresh={refresh}/>}
      {draw.state==='open'&&<>
        {draw.organizer&&<p className="break-words">Organiza {draw.organizer} · {draw.publicTitle}</p>}
        <label className="block">Enlace público de inscripción<input readOnly value={url} className={field} onFocus={e=>e.target.select()}/></label>
        {draw.shareSlug&&<p className="text-slate-300">El enlace anterior también sirve para inscribirse.</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={primary} onClick={async()=>{
            try{await navigator.clipboard.writeText(url);setCopied(true);}
            catch{setError('Seleccione el enlace y cópielo manualmente.');}
          }}>{copied?<Check size={15}/>:<Copy size={15}/>}{copied?'Copiado':'Copiar enlace'}</button>
          <a href={url} className={button} target="_blank" rel="noreferrer"><ExternalLink size={15}/>Abrir formulario</a>
        </div>
      </>}
      {draw.awaitingStorage&&<p role="status" className="text-amber-200">Inscripción abierta. La cola privada se sincronizará al recuperar la cuota. El sorteo estará disponible cuando se confirme el guardado.</p>}
      {!draw.awaitingStorage&&!confirm&&<div className="flex flex-wrap gap-2">
        {draw.state==='open'&&action('close')}
        {draw.state==='closed'&&<>{action('pick')}{action('reopen')}</>}
        {(draw.state==='open'||draw.state==='closed')&&action('cancel')}
      </div>}
      {draw.state==='closed'&&early&&<p>El inicio manual se habilitará a la hora anunciada.</p>}
      {draw.state==='closed'&&draw.registered<draw.quantity&&<p className="text-amber-200">Faltan participantes. Reabra el sorteo para completar los cupos.</p>}
      {confirm&&<div className="space-y-3 rounded-lg border border-amber-700 bg-amber-950/30 p-3">
        <p className="font-bold">{operations[confirm]} · {draw.name}</p>
        <p>{confirm==='pick'?'Se elegirán al azar '+draw.quantity+' de '+draw.registered+' personas sin repetir. La selección quedará fijada y podrás revelar cada cifra. El inicio es definitivo.':
          confirm==='cancel'?'El enlace dejará de admitir inscripciones. La cancelación es definitiva.':
          confirm==='close'?'Se pausarán las inscripciones hasta que reabra el registro o realice el sorteo.':'Se podrán registrar más participantes.'}</p>
        <div className="flex flex-wrap gap-2">
          <button className={primary} disabled={busy} type="button" onClick={()=>void act(confirm)}>{busy?'Procesando…':'Confirmar'}</button>
          <button className={button} disabled={busy} type="button" onClick={()=>setConfirm(null)}>Volver</button>
        </div>
      </div>}
      {error&&<p role="alert" className="text-amber-200">{error}</p>}
    </section>
    <LiveConsole draw={draw} url={url}/>
    <DrawConversion draw={draw} url={url} request={request}/>
  </>;
}

export function ContinueDraw({draw,count,onActivated}:{draw:Draw;count:number;onActivated:()=>void;key?:string}){
  const [busy,setBusy]=useState(false),[error,setError]=useState('');
  if(draw.results||!count||draw.source!=='sorteapp')return null;
  async function activate(event:React.FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(busy)return;
    const values=new FormData(event.currentTarget);
    setBusy(true);setError('');
    try{
      await request({action:'continue',id:draw.id,tenantId:draw.tenantId,expected:count,
        organizer:values.get('organizer'),publicTitle:values.get('title'),slug:values.get('slug')});
      onActivated();
    }catch(e){setError((e as Error).message);}
    finally{setBusy(false);}
  }
  return <details className="rounded-xl border border-violet-700 bg-slate-900 p-3 text-xs">
    <summary className="cursor-pointer py-2 font-semibold text-violet-200">Continuar en Astrea</summary>
    <form onSubmit={activate}>
      <fieldset className="min-w-0 space-y-3" disabled={busy}>
        <p>Se conservará la lista actual ({count}) en esta organización. El público podrá participar gratis y sin cuenta. Los avisos de Sorteapp se admitirán hasta el cierre.</p>
        <label className="block">Organizador responsable<input className={field} name="organizer" maxLength={150} required/></label>
        <label className="block">Título público<input className={field} name="title" maxLength={150} required defaultValue={draw.name}/></label>
        <label className="block">Final del enlace<input className={field} name="slug" placeholder="premio-comunitario" pattern="[a-z][a-z0-9\-]{4,38}[a-z0-9]" minLength={6} maxLength={40} required/></label>
        <label className="flex gap-2"><input type="checkbox" className="size-5 shrink-0" required/>Confirmo un solo premio ({draw.prize}) y un único sorteo en Astrea. El enlace antiguo de Sorteapp no se modifica.</label>
        {error&&<p role="alert" className="text-amber-200">{error}</p>}
        <button className={primary} disabled={busy}>{busy?'Activando…':'Activar inscripción pública'}</button>
      </fieldset>
    </form>
  </details>;
}
