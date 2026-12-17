import React,{useState} from 'react';
import {CheckCircle2,Gift} from 'lucide-react';
import type {UserProfile} from '../types';
import {ticketLabel,type Draw} from '../lib/rewardMap';
import type {Member,PrizeItem,PrizeReceipt,prizeRoster} from '../lib/prizeRoster';
import {registerPrizeDelivery} from '../lib/prizeStore';
import {DeliveryDetails} from './RewardDeliveryPanel';

const action='min-h-11 rounded-lg border border-slate-600 px-3 py-2 text-xs font-semibold disabled:opacity-50';
function receiptText(receipt:PrizeReceipt) {
  const date=receipt.deliveredAt?.toDate?.().toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'});
  return [date,receipt.reference].filter(Boolean).join(' · ');
}

export function RegistrationSummary({roster,draw}:{roster:ReturnType<typeof prizeRoster>;draw:Draw}) {
  const latest=roster.members[0]?.entry;
  const time=latest?.receivedAt||latest?.registeredAt;
  return <div aria-label="Inscripciones en vivo" className="space-y-2 rounded-xl border border-cyan-900 bg-slate-900 p-3 text-xs">
    <p className="font-semibold text-emerald-300">● En vivo · Inscripciones de {draw.sorteappKind?'Astrea y Sorteapp':draw.source==='astrea'?'Astrea':'Sorteapp'}</p>
    <dl aria-live="polite" className="grid grid-cols-3 gap-1 text-center text-slate-300">
      <div><dt>Inscritos</dt><dd className="text-xl font-bold text-white">{roster.members.length}</dd></div>
      <div><dt>Con GPS</dt><dd className="text-xl font-bold text-cyan-300">{roster.located}</dd></div>
      <div><dt>Sin GPS</dt><dd className="text-xl font-bold text-slate-200">{roster.members.length-roster.located}</dd></div>
    </dl>
    {latest && <p className="break-words border-t border-slate-700 pt-2 text-slate-300">Último registro · <strong>{latest.participant?.name}</strong>
      {time && <span className="block text-[11px] text-slate-400">{new Date(time).toLocaleString('es-CO',{timeZone:'America/Bogota'})} · Bogotá</span>}
    </p>}
  </div>;
}

export function PrizeSummary({draw,roster}:{draw:Draw;roster:ReturnType<typeof prizeRoster>}) {
  const result=draw.results;
  if(draw.source==='astrea'&&!result)return null;
  return <div className="space-y-2 text-xs">
    <div className="rounded-xl border border-slate-700 bg-slate-900 p-3">
      <p className="flex items-center gap-2 font-semibold text-slate-100"><Gift size={16} className="text-amber-300"/>
        {!result?'Esperando el resultado de Sorteapp':result.status==='cancelled'?'Resultado anulado':'Resultado confirmado'}
      </p>
      {result && <p className="mt-1 text-slate-400">Revisión {result.revision} · {new Date(result.occurredAt).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'})}</p>}
      {result?.status==='confirmed' && <dl className="mt-3 grid grid-cols-3 gap-1 text-center text-[11px]">
        <div><dt>Ganadores</dt><dd className="text-xl font-bold text-white">{roster.winners}</dd></div>
        <div><dt>Pendientes</dt><dd className="text-xl font-bold text-amber-300">{roster.pending}</dd></div>
        <div><dt>Entregados</dt><dd className="text-xl font-bold text-emerald-300">{roster.completed}</dd></div>
      </dl>}
    </div>
    {!!roster.unmatched.length && <details className="rounded-lg border border-amber-800 p-3 text-amber-200">
      <summary>{roster.unmatched.length} {roster.unmatched.length===1?'premio':'premios'} sin inscripción activa</summary>
      <p>Astrea comprobará las inscripciones nuevas automáticamente. Si hubo un retiro, solicite a Sorteapp una revisión.</p>
      {roster.unmatched.map(item=><p key={item.prizeKey} className="break-words">#{item.position} · {item.prize}</p>)}
    </details>}
    {!!roster.review.length && <details className="rounded-lg border border-orange-700 p-3 text-orange-200">
      <summary>Revisar entregas anteriores ({roster.review.length})</summary>
      <p>El resultado o la inscripción cambió después de la entrega. Se conserva el comprobante y se bloquea la segunda entrega del mismo premio.</p>
      {roster.review.map(item=><p key={item.prizeKey} className="break-words">#{item.position} · {item.prize} · {receiptText(item)}</p>)}
    </details>}
  </div>;
}

type Props={draw:Draw;member:Member;user:UserProfile};
function SinglePrize({draw,member,user,item}:Props & {item:PrizeItem;key?:React.Key}) {
  const [confirming,setConfirming]=useState(false);
  const [busy,setBusy]=useState(false);
  const [reference,setReference]=useState('');
  const [error,setError]=useState('');
  const save=async()=>{
    if(busy)return;
    setBusy(true);setError('');
    try {
      await registerPrizeDelivery(user,draw,item,reference);
      setConfirming(false);
    } catch(e) {
      setError(e instanceof Error && e.name==='Error'?e.message:'No se confirmó la entrega. Verifique la conexión y consulte el estado antes de reintentar.');
    } finally {setBusy(false);}
  };
  return <section className="space-y-2 rounded-xl border border-slate-700 bg-slate-950 p-3 text-xs">
    <h4 className="break-words font-bold text-slate-100">#{item.position} · {item.prize}</h4>
    {item.state==='delivered' && item.receipt && <p role="status" className="break-words text-emerald-300"><CheckCircle2 className="mr-1 inline" size={15}/>Entregado · {receiptText(item.receipt)}</p>}
    {item.state==='review' && <p className="text-orange-200">Este premio ya registra una entrega anterior. Revise el comprobante antes de continuar.</p>}
    {item.state==='pending' && (!confirming ?
      <button className={action+' w-full border-amber-600 text-amber-200'} onClick={()=>setConfirming(true)}>Registrar entrega</button> :
      <div className="space-y-2">
        <p>Confirme que {member.entry.participant?.name || 'la persona ganadora'} recibió este premio. Se guardarán su usuario y la hora de registro.</p>
        <label className="block">Referencia de entrega (opcional)
          <input value={reference} maxLength={80} disabled={busy} onChange={e=>setReference(e.target.value)}
            className="mt-1 min-h-11 w-full rounded-lg border border-slate-600 bg-slate-900 p-2" placeholder="Ej. Acta 123"/>
        </label>
        {error && <p role="alert" className="text-amber-200">{error}</p>}
        <div className="flex flex-wrap gap-2">
          <button className={action+' bg-emerald-700 text-white'} disabled={busy} onClick={()=>void save()}>{busy?'Registrando…':'Confirmar entrega'}</button>
          <button className={action} disabled={busy} onClick={()=>{setConfirming(false);setError('');}}>Cancelar</button>
        </div>
      </div>)}
  </section>;
}

export function MemberDetails({draw,member,user}:Props) {
  const {entry,prizes}=member;
  return <div className="space-y-3 break-words text-xs text-slate-200">
    {entry.ticketNumber&&<p className="font-semibold text-cyan-200">Número de participación · {ticketLabel(entry.ticketNumber)}</p>}
    {entry.awaitingStorage&&<p className="font-semibold text-amber-200">Inscripción de {entry.source==='astrea'?'Astrea':'Sorteapp'} en espera de sincronización.</p>}
    {prizes.length>0 && <p className="font-bold text-amber-200">Ganador · {prizes.length} {prizes.length===1?'premio':'premios'}</p>}
    {entry.participant?.phone && <p>Teléfono · +{entry.participant.phone}</p>}
    {entry.participant?.email && <p>{entry.participant.email}</p>}
    <DeliveryDetails delivery={entry.delivery}/>
    {prizes.map(item=><SinglePrize key={[draw.id,draw.results?.revision,item.entryKey,item.prizeKey].join('-')} item={item} draw={draw} member={member} user={user}/>)}
  </div>;
}
