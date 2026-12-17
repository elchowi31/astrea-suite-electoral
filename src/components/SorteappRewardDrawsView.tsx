import React,{useState} from 'react';
import {Gift,MapPin,Search} from 'lucide-react';
import {RewardDeliveryPanel} from './RewardDeliveryPanel';
import {filters,useRewardMapLayer} from './RewardMapLayer';
import {MemberDetails,PrizeSummary,RegistrationSummary} from './PrizeDelivery';
import {matchesPrizeFilter,type PrizeFilter} from '../lib/prizeRoster';
import type {Tenant,UserProfile} from '../types';

const field='min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-3 text-sm text-white';
const date=(value?:string)=>value?new Date(value).toLocaleString('es-CO',{timeZone:'America/Bogota'}):'—';
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();

export function SorteappRewardDrawsView({user,tenantId,tenants}:{user:UserProfile;tenantId:string;tenants:Tenant[]}) {
  const layer=useRewardMapLayer(!!tenantId,user,false,tenantId,tenants);
  const {available,draw,roster,loading,error,members}=layer;
  const [search,setSearch]=useState('');
  const [detail,setDetail]=useState('');
  if(user.role!=='AdminGlobal')return <p>Este módulo está reservado al administrador global.</p>;
  const term=normalize(search);
  const matches=term?members.filter(({entry,prizes})=>normalize([entry.participant?.name,
    entry.delivery?.address.municipality,...prizes.map(item=>item.prize)].join(' ')).includes(term)):members;
  return <section className="space-y-4 pb-12 text-slate-100">
    <header className="flex items-start gap-3 rounded-2xl border border-violet-800/60 bg-slate-900 p-4">
      <Gift size={24} className="mt-1 shrink-0 text-violet-300" aria-hidden/>
      <div>
        <h1 className="text-xl font-bold sm:text-2xl">Sorteos gratuitos</h1>
        <p className="mt-1 text-sm text-slate-300">Cada inscripción aparece aquí cuando Sorteapp la envía a Astrea. La lista incluye participantes sin GPS.</p>
      </div>
    </header>
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.8fr)]">
      <aside className="min-w-0 space-y-3">
        <label className="block text-sm">Sorteo
          <select aria-label="Seleccionar sorteo gratuito" className={field+' mt-1'} disabled={!available.length} value={draw?.id||''}
            onChange={e=>{setSearch('');setDetail('');layer.choose(e.target.value);}}>
            {!draw&&<option value="">{loading?'Conectando…':'Sin sorteos recibidos'}</option>}
            {available.map(item=><option key={item.id} value={item.id}>{item.name} · {tenants.find(t=>t.tenantId===item.tenantId)?.name}</option>)}
          </select>
        </label>
        {draw && <div className="space-y-1 break-words text-xs text-slate-300">
          <p className="font-semibold text-violet-200">{draw.kind==='community_free'?'Comunitario':'Interno'} · {tenants.find(t=>t.tenantId===draw.tenantId)?.name}</p>
          <p>Premio · {draw.prize}</p>
        </div>}
        {draw && roster && <>
          <RegistrationSummary roster={roster}/>
          <PrizeSummary draw={draw} roster={roster}/>
        </>}
      </aside>
      <section className="min-w-0 space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-3 sm:p-4">
        <h2 className="font-semibold">Personas inscritas</h2>
        {loading && <p role="status" className="text-sm text-cyan-200">Esperando confirmación del servidor…</p>}
        {!loading&&!error&&!draw&&<p role="status" className="text-sm text-slate-300">Esperando la primera inscripción de Sorteapp. Puede dejar este tablero abierto.</p>}
        {draw && roster && <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search size={16} className="absolute left-3 top-3.5 text-slate-400" aria-hidden/>
              <input type="search" className={field+' pl-9'} aria-label="Buscar participante" placeholder="Nombre, municipio o premio" value={search} onChange={e=>setSearch(e.target.value)}/>
            </label>
            <select aria-label="Estado de premios" className={field+' sm:max-w-44'} value={layer.filter}
              onChange={e=>{setDetail('');layer.setFilter(e.target.value as PrizeFilter);}}>
              {filters.map(([key,label])=><option key={key} value={key}>{label} ({roster.members.filter(item=>matchesPrizeFilter(item,key)).length})</option>)}
            </select>
          </div>
          <p className="text-xs text-slate-400">{matches.length} de {roster.members.length} inscripciones · Las más recientes primero</p>
          {layer.points.length>0 && <RewardDeliveryPanel key={draw.id} entries={members.map(m=>m.entry)} markers={layer.points}/>}
          {matches.length===0 && <p className="text-sm text-slate-300">{roster.members.length?'Sin coincidencias para estos filtros.':'Aún no hay inscripciones activas.'}</p>}
          <ul aria-label="Participantes del sorteo" className="divide-y divide-slate-700">
            {matches.map(member=>{
              const {entry,prizes}=member;
              const active=detail===draw.id+entry.id;
              return <li key={entry.id} className="min-w-0 space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-auto break-words">
                    <h3 className="break-words text-sm font-semibold">{entry.participant?.name}</h3>
                    <p className="text-xs text-slate-400">{date(entry.registeredAt)} · {member.point?'Con GPS':'Sin GPS confirmado'}</p>
                    {entry.delivery?.address.municipality && <p className="mt-1 text-xs text-slate-300"><MapPin aria-hidden size={13} className="mr-1 inline"/>{entry.delivery.address.municipality}</p>}
                  </div>
                  <button aria-expanded={active} className="min-h-11 rounded-lg border border-slate-600 px-3 text-xs font-semibold text-cyan-200"
                    onClick={()=>setDetail(active?'':draw.id+entry.id)}>{active?'Cerrar ficha':prizes.length?'Gestionar entrega':'Ver ficha'}</button>
                </div>
                {prizes.map(item=><p key={item.prizeKey} className={'break-words text-xs '+(item.state==='delivered'?'text-emerald-300':'text-amber-200')}>
                  Ganador · #{item.position} · {item.prize} · {item.state==='review'?'Revisar':item.state==='pending'?'Pendiente':'Entregado'}
                </p>)}
                {active&&<div className="space-y-3 rounded-xl bg-slate-800 p-3">
                  <MemberDetails member={member} user={user} draw={draw}/>
                  <p className="text-xs text-slate-400">Autorización de inscripción · {entry.consent?.policyVersion} · {date(entry.consent?.acceptedAt)}</p>
                </div>}
              </li>;
            })}
          </ul>
        </>}
      </section>
    </div>
  </section>;
}
