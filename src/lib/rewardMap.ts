import {nativeDrawId,sorteappDrawId} from './communityDraws.js';
import {drawPurposes, isDrawKind, type DrawResults} from './sorteappContract.js';
import type {RewardDelivery} from './rewardDelivery.js';
import {validLocation, type TerritoryPoint} from './territorialMaps.js';

export type Draw={legacyTickets?:Record<string,number>;lastTicket?:number;awaitingStorage?:boolean;sorteappKind?:string;sourceDrawHash?:string;results?:DrawResults;id:string;tenantId:string;source?:string;kind?:string;paid?:boolean;name:string;prize:string;currency?:string;entryPrice?:number;updatedAt?:string};
export type PendingRegistration={draw:Draw;entry:Entry};
export type Entry={ticketNumber?:number;awaitingStorage?:boolean;id:string;tenantId:string;drawId:string;source?:string;kind?:string;paid?:boolean;entryPrice?:number;status?:'withdrawn';participant?:{name:string;email?:string;phone?:string};consent?:{accepted:boolean;purpose:string;policyVersion:string;acceptedAt:string};registeredAt?:string;receivedAt?:string;delivery?:RewardDelivery};

export const ticketLabel=(number?:number)=>number?'#'+String(number).padStart(4,'0'):'';

// Mantener los números de las inscripciones anteriores aunque la lista se filtre,
// cambie de orden o se retire alguien. Los nuevos se asignan al confirmar el alta.
export function initialTickets(entries:Entry[]){
  const legacyTickets:Record<string,number>={};
  let lastTicket=0;
  const rows=entries.slice().sort((a,b)=>(a.receivedAt||a.registeredAt||'').localeCompare(b.receivedAt||b.registeredAt||'')||a.id.localeCompare(b.id));
  for(const row of rows){
    if(row.ticketNumber)lastTicket=Math.max(lastTicket,row.ticketNumber);
    else legacyTickets[row.id]=++lastTicket;
  }
  return {legacyTickets,lastTicket};
}

export const continuedDraw=(draw:Draw)=>draw.source==='astrea' && draw.kind==='community_free'
  && sorteappDrawId.test(draw.id) && draw.id===draw.sourceDrawHash && isDrawKind(draw.sorteappKind);

export const isFreeDraw = (draw:Draw) => (draw.source === 'sorteapp'||continuedDraw(draw)
  ||(draw.source==='astrea'&&draw.kind==='community_free'&&nativeDrawId.test(draw.id))) && isDrawKind(draw.kind)
  && draw.paid === false && draw.entryPrice === 0;

export const isDrawEntry = (entry:Entry, draw:Draw) => isFreeDraw(draw) && entry.status !== 'withdrawn'
  && entry.tenantId === draw.tenantId && entry.drawId === draw.id
  && ((entry.source === draw.source && entry.kind === draw.kind)
    || (continuedDraw(draw) && entry.source==='sorteapp' && entry.kind===draw.sorteappKind))
  && entry.paid === false && entry.entryPrice === 0
  && entry.consent?.accepted === true && isDrawKind(entry.kind) && entry.consent.purpose === drawPurposes[entry.kind];

// El servidor de Astrea tiene prioridad sobre la cola, incluso en caso de retiro.
export function entriesWithPending(draw:Draw,stored:Entry[],queue:PendingRegistration[]):Entry[] {
  const byId=new Map(stored.map(entry=>[entry.id,entry]));
  for(const {entry} of queue){
    if(!byId.has(entry.id)&&entry.awaitingStorage&&isDrawEntry(entry,draw))byId.set(entry.id,entry);
  }
  return [...byId.values()];
}

export type RewardDeliveryEntry = Pick<Entry, 'id' | 'participant' | 'delivery'>;

/** El marcador representa el lugar de entrega confirmado, nunca la posición actual ni el resultado del sorteo. */
export function deliveryPoints(entries:RewardDeliveryEntry[]):TerritoryPoint[] {
  return entries.flatMap(entry => {
    const delivery = entry.delivery, location = delivery?.location;
    if (!delivery?.address || delivery.consent?.accepted !== true || delivery.consent.purpose !== 'reward_delivery'
      || !delivery.consent.scopes?.includes('address') || !delivery.consent.scopes.includes('location')
      || !location || location.confirmedForDelivery !== true || location.source !== 'device_geolocation'
      || !validLocation(location) || (location.latitude === 0 && location.longitude === 0)
      || !Number.isFinite(location.accuracyMeters) || location.accuracyMeters < 0) return [];
    const municipality = delivery.address.municipality;
    return [{id:entry.id, recordId:entry.id, type:'delivery', name:entry.participant?.name || 'Participante',
      subtitle:municipality, municipality, status:'Entrega', color:'#7c3aed',
      latitude:location.latitude, longitude:location.longitude, capturedAt:location.capturedAt}];
  });
}
