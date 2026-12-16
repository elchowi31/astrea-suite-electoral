/** Map points and filters for free wellbeing draws. Kept apart from electoral layers on purpose. */
import {deliveryLabel,type RewardDelivery} from './rewardDelivery';
import {validLocation,type TerritoryPoint} from './territorialMaps';

export const REWARD_DRAW_PALETTE=['#7c3aed','#0ea5e9','#f97316','#22c55e','#e11d48','#eab308','#14b8a6','#6366f1','#ec4899','#84cc16'];
export type RewardMapDraw={id:string;name:string;prize?:string};
export type RewardMapEntry={id:string;drawId:string;status?:string;registeredAt?:string;participant?:{name:string;email?:string;phone?:string};delivery?:RewardDelivery};
export type RewardMapFilters={drawId?:string;from?:string;to?:string};
export type RewardMapSummary={total:number;withLocation:number;addressOnly:number;withoutDelivery:number};

/** Only a location the person authorised for delivery and confirmed may be drawn. */
export function authorisedLocation(delivery?:RewardDelivery){
 const location=delivery?.location;
 if(!delivery||delivery.consent?.accepted!==true||delivery.consent.purpose!=='reward_delivery'||!delivery.consent.scopes?.includes('location')||!location||location.confirmedForDelivery!==true||!validLocation(location))return undefined;
 return location;
}
export function rewardDrawColors(draws:RewardMapDraw[]){
 return Object.fromEntries(draws.map((draw,index)=>[draw.id,REWARD_DRAW_PALETTE[index%REWARD_DRAW_PALETTE.length]])) as Record<string,string>;
}
const day=(value?:string)=>value&&/^\d{4}-\d\d-\d\d/.test(value)?value.slice(0,10):'';
export function filterRewardEntries(entries:RewardMapEntry[],filters:RewardMapFilters){
 return entries.filter(entry=>{
  if(entry.status==='withdrawn')return false;
  if(filters.drawId&&entry.drawId!==filters.drawId)return false;
  const registered=day(entry.registeredAt);
  if(filters.from&&(!registered||registered<filters.from))return false;
  if(filters.to&&(!registered||registered>filters.to))return false;
  return true;
 });
}
export function summarizeRewardEntries(entries:RewardMapEntry[]):RewardMapSummary{
 let withLocation=0,addressOnly=0,withoutDelivery=0;
 for(const entry of entries){if(authorisedLocation(entry.delivery))withLocation++;else if(entry.delivery?.address)addressOnly++;else withoutDelivery++;}
 return {total:entries.length,withLocation,addressOnly,withoutDelivery};
}
export function rewardMapPoints(entries:RewardMapEntry[],draws:RewardMapDraw[]):TerritoryPoint[]{
 const colors=rewardDrawColors(draws),names=Object.fromEntries(draws.map(draw=>[draw.id,draw.name]));
 return entries.flatMap(entry=>{
  const location=authorisedLocation(entry.delivery);if(!location)return [];
  return [{id:entry.id,recordId:entry.id,type:'import',name:entry.participant?.name||'Participante',subtitle:deliveryLabel(entry.delivery),municipality:entry.delivery?.address?.municipality||'Ubicación compartida',status:names[entry.drawId]||'Sorteo',latitude:location.latitude,longitude:location.longitude,capturedAt:location.capturedAt,color:colors[entry.drawId]} satisfies TerritoryPoint];
 });
}
