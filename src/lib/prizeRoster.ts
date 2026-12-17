import {deliveryPoints,isDrawEntry,isFreeDraw,type Draw,type Entry} from './rewardMap.js';
import type {Award} from './sorteappContract.js';
import type {TerritoryPoint} from './territorialMaps.js';

export type PrizeReceipt = Award & {
  drawId:string; tenantId:string; revision:number; recordedBy:string;
  deliveredAt:{toDate:()=>Date}; reference?:string;
};
export type PrizeState = 'pending' | 'delivered' | 'review';
export type PrizeItem = Award & {state:PrizeState; receipt?:PrizeReceipt};
export type PrizeFilter = 'all' | 'winners' | 'pending' | 'delivered' | 'review';
export type Member = {entry:Entry; prizes:PrizeItem[]; point?:TerritoryPoint};
const states = {
  pending:{label:'Premio pendiente',color:'#d99a00',priority:1},
  delivered:{label:'Entregado',color:'#059669',priority:2},
  review:{label:'Revisar entrega',color:'#ea580c',priority:0},
  participant:{label:'Participante',color:'#7c3aed',priority:3},
};

export function prizeRoster(draw:Draw,rows:Entry[],receipts:PrizeReceipt[]) {
  const entries=rows.filter(item=>isDrawEntry(item,draw)).map(entry=>{
    const number=draw.ticketNumbers?.[entry.id];
    return number&&!entry.ticketNumber?{...entry,ticketNumber:number}:entry;
  });
  const byId=new Map(entries.filter(entry=>!entry.awaitingStorage).map(entry=>[entry.id,entry]));
  const byPoint=new Map(deliveryPoints(entries).map(point=>[point.id,point]));
  const winners=draw.results?.status==='confirmed'?draw.results.winners:[];
  const stored=receipts.filter(receipt=>receipt.drawId===draw.id && receipt.tenantId===draw.tenantId);
  const delivered=new Map(stored.map(receipt=>[receipt.prizeKey,receipt]));
  const byMember=new Map<string,PrizeItem[]>();
  const unmatched:Award[]=[];
  const completed=new Set<string>();
  for (const award of winners) {
    if(!byId.has(award.entryKey)){unmatched.push(award);continue;}
    const receipt=delivered.get(award.prizeKey);
    const state:PrizeState=!receipt?'pending':receipt.entryKey===award.entryKey && receipt.prize===award.prize?'delivered':'review';
    if(state==='delivered')completed.add(award.prizeKey);
    const list=byMember.get(award.entryKey) || [];
    list.push({...award,state,receipt});
    byMember.set(award.entryKey,list);
  }
  const members:Member[]=entries.map(entry=>{
    const prizes=byMember.get(entry.id)||[];
    const point=byPoint.get(entry.id);
    if(!point)return {entry,prizes};
    const state=prizes.some(p=>p.state==='review')?'review':prizes.some(p=>p.state==='pending')?'pending':prizes.length?'delivered':'participant';
    const {color,label}=states[state];
    return {entry,prizes,point:{...point,color,status:label,name:prizes.length?'Ganador · '+point.name+' · '+label:point.name}};
  });
  // La lista refleja cada llegada, incluso si el sorteo ya tiene resultados.
  members.sort((a,b)=>(b.entry.receivedAt||b.entry.registeredAt||'').localeCompare(a.entry.receivedAt||a.entry.registeredAt||''));
  const prizes=members.flatMap(member=>member.prizes);
  return {members,unmatched,located:byPoint.size,winners:byMember.size,completed:completed.size,
    pending:prizes.filter(prize=>prize.state==='pending').length,
    review:stored.filter(receipt=>!completed.has(receipt.prizeKey))};
}

export function markerPriority(member:Member){
  return member.prizes.reduce((min,item)=>Math.min(min,states[item.state].priority),states.participant.priority);
}

export function matchesPrizeFilter(member:Member,filter:PrizeFilter) {
  return filter==='all'||(filter==='winners'?member.prizes.length>0:member.prizes.some(item=>item.state===filter));
}

/** Volver a comprobar los documentos vigentes dentro de la transacción, incluso si la ficha sigue abierta. */
export function confirmableAward(draw:Draw, entry:Entry, expected:Draw, prize:Award, alreadyDelivered:boolean) {
  if (!isFreeDraw(draw) || draw.id!==expected.id || draw.tenantId!==expected.tenantId ||
      draw.results?.status!=='confirmed' || draw.results.revision!==expected.results?.revision)
    throw new Error('El resultado cambió. Revise los ganadores antes de registrar la entrega.');
  const award=draw.results.winners.find(row=>row.prizeKey===prize.prizeKey && row.entryKey===prize.entryKey);
  if (!award || entry.id!==award.entryKey || !isDrawEntry(entry,draw))
    throw new Error('La inscripción ya no corresponde a un ganador vigente.');
  if (alreadyDelivered) throw new Error('Ya hay una entrega registrada para este premio. Revise el historial.');
  return award;
}
