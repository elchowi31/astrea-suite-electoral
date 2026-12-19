import {RecognitionPanel,score} from './DrawRecognition';
import {usePageReport,type PageReport} from './PageReports';
import {defaultPoints,pointProgress} from '../lib/drawProgress';
import {CommunityDrawControls,ContinueDraw,CreateCommunityDraw} from './CommunityDrawControls';
import type {NativeDraw} from '../lib/communityDraws';
import {ticketLabel} from '../lib/rewardMap';
import {authenticatedFetch} from '../lib/firebase';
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
  const [order,setOrder]=useState('recent');
  const [detail,setDetail]=useState('');
  const term=normalize(search);
  const matches=term?members.filter(({entry,prizes})=>normalize([ticketLabel(entry.ticketNumber),entry.participant?.name,entry.participant?.phone,
    entry.delivery?.address.municipality,...prizes.map(item=>item.prize)].join(' ')).includes(term)):members.slice();
  if(order==='number')matches.sort((a,b)=>(a.entry.ticketNumber??Infinity)-(b.entry.ticketNumber??Infinity));
  if(order==='points'&&draw?.source==='astrea')matches.sort((a,b)=>score(draw as NativeDraw,b.entry)-score(draw as NativeDraw,a.entry));
  usePageReport(():PageReport|null=>{
    if(user.role!=='AdminGlobal'||!draw||!roster||loading||error)return null;
    const prizes=matches.flatMap(m=>m.prizes);
    const statuses:[string,number][]=[['Entregados',prizes.filter(p=>p.state==='delivered').length],
      ['Pendientes',prizes.filter(p=>p.state==='pending').length],['En revisión',prizes.filter(p=>p.state==='review').length]];
    return {
      title:'Sorteos gratuitos · '+draw.name,demo:false,
      organization:tenants.find(t=>t.tenantId===draw.tenantId)?.name,
      filters:[filters.find(([key])=>key===layer.filter)?.[1]||'Todos los estados',term?'Búsqueda activa':''].filter(Boolean),
      metrics:[{label:'Inscripciones',value:matches.length},{label:'Personas con premio',value:matches.filter(m=>m.prizes.length).length},
        {label:'Premios',value:prizes.length},{label:'En espera de guardado',value:matches.filter(m=>m.entry.awaitingStorage).length}],
      charts:[{title:'Estado de entrega de premios',points:statuses}],
      tables:[
        {title:'Entregas',columns:['Estado','Premios'],rows:statuses},
        {title:'Inscripciones sin datos de contacto',columns:['N.º','Fecha','Municipio','Puntos','Premios','Entregados'],
          rows:matches.map(({entry,prizes},i)=>[i+1,entry.registeredAt?new Date(entry.registeredAt).toLocaleDateString('es-CO',{timeZone:'America/Bogota'}):null,
            entry.delivery?.address.municipality||null,draw.source==='astrea'?score(draw as NativeDraw,entry):null,prizes.length,prizes.filter(p=>p.state==='delivered').length])},
      ],
      note:'El consecutivo corresponde al orden de la lista filtrada y no identifica la boleta.',
    };
  });
  if(user.role!=='AdminGlobal')return <p>Este módulo está reservado al administrador global.</p>;
  return <section className="space-y-4 pb-12 text-slate-100">
    <header className="flex items-start gap-3 rounded-2xl border border-violet-800/60 bg-slate-900 p-4">
      <Gift size={24} className="mt-1 shrink-0 text-violet-300" aria-hidden/>
      <div>
        <h1 className="text-xl font-bold sm:text-2xl">Sorteos gratuitos</h1>
        <p className="mt-1 text-sm text-slate-300">Cree un sorteo en Astrea o consulte los recibidos de Sorteapp. La lista se actualiza con cada inscripción, incluso sin GPS.</p>
      </div>
    </header>
    <CreateCommunityDraw tenants={tenants} home={tenantId} onCreated={id=>{setSearch('');setDetail('');layer.choose(id);}}/>
    {draw?.source!=='astrea'&&layer.recoveryNotice&&<p role="status" className="text-amber-200">{layer.recoveryNotice}</p>}
    {layer.queueError&&<p role="alert" className="text-amber-200">{layer.queueError}</p>}
    {error && <p role="alert" className="text-amber-200">{error}</p>}
    <div className="grid items-start gap-4 lg:grid-cols-[minmax(17rem,0.8fr)_minmax(0,1.8fr)]">
      <aside className="min-w-0 space-y-3">
        <label className="block text-sm">Sorteo
          <select aria-label="Seleccionar sorteo gratuito" className={field+' mt-1'} disabled={!available.length} value={draw?.id||''}
            onChange={e=>{setSearch('');setDetail('');layer.choose(e.target.value);}}>
            {!draw&&<option value="">{loading?'Conectando…':'Sin sorteos recibidos'}</option>}
            {available.map(item=><option key={item.id} value={item.id}>{item.name} · {item.source==='astrea'?'Astrea':'Sorteapp'} · {tenants.find(t=>t.tenantId===item.tenantId)?.name}</option>)}
          </select>
        </label>
        {draw && <div className="space-y-1 break-words text-xs text-slate-300">
          <p className="font-semibold text-violet-200">{draw.source==='astrea'?'Astrea':'Sorteapp'} · {draw.kind==='community_free'?'Comunitario':'Interno'} · {tenants.find(t=>t.tenantId===draw.tenantId)?.name}</p>
          <p>Premio · {draw.prize}</p>
        </div>}
        {draw && roster && <>
          <RegistrationSummary roster={roster} draw={draw}/>
          {draw.source==='astrea'&&<CommunityDrawControls draw={draw as NativeDraw} key={draw.id} refresh={layer.refreshPrivateQueue}/>}
          {draw.source==='sorteapp'&&!roster.members.some(m=>m.entry.awaitingStorage)&&<ContinueDraw draw={draw} count={roster.members.length} onActivated={layer.refreshPrivateQueue} key={draw.id}/>}
          <PrizeSummary draw={draw} roster={roster}/>
        </>}
      </aside>
      <section className="min-w-0 space-y-3 rounded-2xl border border-slate-700 bg-slate-900 p-3 sm:p-4">
        <h2 className="font-semibold">Personas inscritas</h2>
        {loading && <p role="status" className="text-sm text-cyan-200">Esperando confirmación del servidor…</p>}
        {!loading&&!error&&!draw&&!layer.recoveryNotice&&<p role="status" className="text-sm text-slate-300">Cree un sorteo o espere la primera inscripción de Sorteapp. Puede dejar este tablero abierto.</p>}
        {draw && roster && <>
          <div className="flex flex-col gap-2 sm:flex-row">
            <label className="relative min-w-0 flex-1">
              <Search size={16} className="absolute left-3 top-3.5 text-slate-400" aria-hidden/>
              <input type="search" className={field+' pl-9'} aria-label="Buscar participante" placeholder="Número, nombre, celular o municipio" value={search} onChange={e=>setSearch(e.target.value)}/>
            </label>
            <select aria-label="Estado de premios" className={field+' sm:max-w-44'} value={layer.filter}
              onChange={e=>{setDetail('');layer.setFilter(e.target.value as PrizeFilter);}}>
              {filters.map(([key,label])=><option key={key} value={key}>{label} ({roster.members.filter(item=>matchesPrizeFilter(item,key)).length})</option>)}
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <p>{matches.length} de {roster.members.length} {roster.members.length===1?'inscripción':'inscripciones'}</p>
            {draw.source==='astrea'&&<label className="inline-flex items-center gap-2">Orden
              <select className={field} value={order} onChange={e=>setOrder(e.target.value)}>
                <option value="recent">Más recientes</option><option value="number">Por número</option><option value="points">Más puntos</option>
              </select>
            </label>}
          </div>
          {draw.source==='astrea'&&<div className="rounded-lg border border-amber-700/60 bg-amber-950/30 p-3 text-xs text-amber-100">
            <p className="font-bold">Reconocimientos por invitaciones</p>
            <p className="mt-1">Cada inscripción directa válida suma 1 punto. Meta de {(draw as NativeDraw).pointPlan?.goal||defaultPoints.goal} y otro reconocimiento cada {(draw as NativeDraw).pointPlan?.step||defaultPoints.step} puntos más. Las entregas se registran desde la ficha.</p>
          </div>}
          {layer.points.length>0 && <RewardDeliveryPanel key={draw.id} entries={members.map(m=>m.entry)} markers={layer.points}/>}
          {matches.length===0 && <p className="text-sm text-slate-300">{roster.members.length?'Sin coincidencias para estos filtros.':'Aún no hay inscripciones activas.'}</p>}
          <ul aria-label="Participantes del sorteo" className="divide-y divide-slate-700">
            {matches.map(member=>{
              const {entry,prizes}=member;
              const points=score(draw as NativeDraw,entry);
              const pending=pointProgress(points,(draw as NativeDraw).pointPlan).earned-(entry.recognitions?.length||0);
              const active=detail===draw.id+entry.id;
              return <li key={entry.id} className="min-w-0 space-y-2 py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0 flex-auto break-words">
                    <h3 className="break-words text-sm font-semibold">{entry.ticketNumber&&<span className="mr-2 inline-block rounded-md border border-cyan-800 bg-cyan-950 px-2 py-1 text-cyan-200 tabular-nums">{ticketLabel(entry.ticketNumber)}</span>}{entry.participant?.name}</h3>
                    <p className="text-xs text-slate-400">{date(entry.registeredAt)} · {member.point?'Con GPS':'Sin GPS confirmado'}</p>
                    {draw.source==='astrea'&&<p className="mt-1 text-xs font-semibold text-amber-200">{points} {points===1?'punto':'puntos'}{pending>0?' · '+pending+' por entregar':''}</p>}
                    {entry.awaitingStorage && <p className="text-xs text-amber-200">En espera de guardado</p>}
                    {entry.delivery?.address.municipality && <p className="mt-1 text-xs text-slate-300"><MapPin aria-hidden size={13} className="mr-1 inline"/>{entry.delivery.address.municipality}</p>}
                  </div>
                  <button aria-expanded={active} className="min-h-11 rounded-lg border border-slate-600 px-3 text-xs font-semibold text-cyan-200"
                    onClick={()=>setDetail(active?'':draw.id+entry.id)}>{active?'Cerrar ficha':prizes.length?'Gestionar entrega':'Ver ficha'}</button>
                </div>
                {prizes.map(item=><p key={item.prizeKey} className={'break-words text-xs '+(item.state==='delivered'?'text-emerald-300':'text-amber-200')}>
                  Ganador · Puesto {item.position} · {item.prize} · {item.state==='review'?'Revisar':item.state==='pending'?'Pendiente':'Entregado'}
                </p>)}
                {active&&<div className="space-y-3 rounded-xl bg-slate-800 p-3">
                  {draw.source==='astrea'&&<RecognitionPanel draw={draw as NativeDraw} entry={entry}/>}
                  <MemberDetails member={member} user={user} draw={draw}/>
                  <p className="text-xs text-slate-400">Autorización de inscripción · {entry.consent?.policyVersion} · {date(entry.consent?.acceptedAt)}</p>
                </div>}
              </li>;
            })}
          </ul>
        </>}
      </section>
    </div>
    <details key={user.uid+tenantId} className="rounded-xl border border-slate-700 p-3 text-sm">
      <summary className="cursor-pointer font-semibold text-slate-300">Comprobar avisos pendientes en Sorteapp</summary>
      <p className="my-2 text-xs text-slate-300">Astrea comprueba los avisos automáticamente. Un aviso puede seguir en la cola de origen hasta que Sorteapp reciba la confirmación. No se suma dos veces al tablero.</p>
      <PendingDraws tenants={tenants} home={tenantId}/>
    </details>
  </section>;
}

type PendingEntry={drawId:string;title:string;prize:string;name:string;email?:string;phone?:string;registeredAt:string;delivery?:{address:{line1:string;municipality:string;department:string};location?:{latitude:number;longitude:number}}};
function PendingDraws({tenants,home}:{tenants:Tenant[];home:string}){
 const active=tenants.filter(t=>t.active);
 const [org,setOrg]=useState(active.find(t=>t.tenantId===home)?.tenantId||active[0]?.tenantId||'');
 const [items,setItems]=useState<PendingEntry[]>([]);
 const [note,setNote]=useState('');
 const [busy,setBusy]=useState(false);
 async function load(){
  setBusy(true);setNote('Consultando…');setItems([]);
  try{
   const res=await authenticatedFetch('/api/sorteapp-rewards',{method:'POST',headers:{'x-sorteapp-view':'pending','x-sorteapp-tenant':org},body:'{}',cache:'no-store'});
   const data=await res.json();
   if(!res.ok){setNote(data.error||'Consulta no disponible.');return;}
   setItems(data.entries);
   setNote(data.more?'Se muestran los primeros 50 avisos.':data.entries.length?'Avisos pendientes de confirmación en Sorteapp.':'Sin inscripciones pendientes.');
  }catch{setNote('No se pudo conectar a SorteApp.')}finally{setBusy(false)}
 }
 if(!active.some(t=>t.tenantId===org))return null;
 return <section className="rounded-2xl border border-teal-700 bg-slate-900 p-4">
 <h2 className="font-bold">Inscripciones pendientes de SorteApp</h2>
 <div className="mt-2 flex flex-wrap items-center gap-3">
 <label>Organización<select className={field} disabled={busy} value={org} onChange={e=>{setOrg(e.target.value);setItems([]);setNote('')}}>{active.map(t=><option key={t.tenantId} value={t.tenantId}>{t.name}</option>)}</select></label>
 <button type="button" className="min-h-11 rounded-xl bg-teal-700 px-4 font-bold text-white" disabled={busy} onClick={load}>Consultar pendientes</button></div>
 <p role="status" className="mt-2 text-sm text-teal-200">{note}</p>
 {Array.from(new Set(items.map(i=>i.drawId))).map(id=>{
 const rows=items.filter(i=>i.drawId===id);
 return <div key={id} className="mt-3 rounded-xl bg-slate-800 p-4"><h3 className="font-bold">{rows[0].title} · {rows[0].prize} · {rows.length}</h3>
 {rows.map((r,i)=><details className="mt-2 break-words border-t border-slate-700 py-2" key={i}><summary className="cursor-pointer">{r.name} · {date(r.registeredAt)}</summary>
 <p>{r.email} {r.phone&&<a className="underline" href={'tel:+'+r.phone}>+{r.phone}</a>}</p>
 {r.delivery?<p>{r.delivery.address.line1} · {r.delivery.address.municipality}, {r.delivery.address.department} {r.delivery.location&&<a className="underline" target="_blank" rel="noreferrer" href={'https://www.google.com/maps/search/?api=1&query='+r.delivery.location.latitude+','+r.delivery.location.longitude}>Ver punto de entrega</a>}</p>:<p>Sin dirección de entrega.</p>}
 </details>)}</div>
 })}
 </section>
}
