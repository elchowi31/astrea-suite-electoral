import type {RewardDelivery,RewardLocation} from './rewardDelivery.js';
import type {Draw} from './rewardMap.js';

export const nativeDrawId=/^astrea-[a-f0-9]{32}$/;
export const receiptId=/^[a-f0-9]{32}$/;
export const communityPolicy='comunidad-1';
export type PublicDraw={name:string;organization:string;prize:string;quantity:number;state:'open'|'closed'|'drawn'|'cancelled'};
export type NativeDraw=Draw & {source:'astrea';kind:'community_free';state:PublicDraw['state'];quantity:number;registered:number;
  createdBy:string;createdAt:string;closedAt?:string;closedBy?:string;drawnBy?:string;cancelledBy?:string};
export const registrationPath=(id:string)=>'/sorteos/'+id;
export const nativeDrawPath=(path:string)=>path.match(/^\/sorteos\/(astrea-[a-f0-9]{32})\/?$/)?.[1];
export function conversionPercent(confirmed:number,total:number){
  return total>0?(confirmed/total*100).toLocaleString('es-CO',{maximumFractionDigits:2})+' %':'—';
}
export function teamMemberRole(role:string){
  return ['LiderVeredal','Operador','Supervisor','JefePolitico','Alcalde','Gobernador','Concejal','Diputado','AdminTenant'].includes(role);
}
export type NativeSignup={
  name:string;phone:string;accepted:boolean;receipt:string;policy:string;
  deliveryAccepted?:boolean;address?:string;municipality?:string;location?:RewardLocation;
};
export function deliveryForRegistration(input:NativeSignup,now:string):RewardDelivery|undefined {
  const address=typeof input.address==='string'?input.address.trim():'';
  const municipality=typeof input.municipality==='string'?input.municipality.trim():'';
  const gps=input.location;
  if(!gps&&!address&&!municipality)return;
  if(input.deliveryAccepted!==true)throw new Error('Autorice los datos de entrega o retírelos.');
  if(address.length>250||municipality.length>100)throw new Error('Revise la dirección y el municipio.');
  if(gps&&(!Number.isFinite(gps.latitude)||!Number.isFinite(gps.longitude)||Math.abs(gps.latitude)>90||Math.abs(gps.longitude)>180||
    (gps.latitude===0&&gps.longitude===0)||gps.confirmedForDelivery!==true||gps.source!=='device_geolocation'||
    !Number.isFinite(gps.accuracyMeters)||gps.accuracyMeters<0||gps.accuracyMeters>100000||
    !Number.isFinite(Date.parse(gps.capturedAt))||Date.parse(gps.capturedAt)>Date.parse(now)+300000))
    throw new Error('Confirme un punto válido para la entrega o quite el GPS.');
  return {address:{countryCode:'CO',department:'',municipality,line1:address},
    consent:{accepted:true,acceptedAt:now,policyVersion:communityPolicy,purpose:'reward_delivery',scopes:gps?['address','location']:['address']},
    ...(gps?{location:{latitude:gps.latitude,longitude:gps.longitude,accuracyMeters:gps.accuracyMeters,
      capturedAt:new Date(gps.capturedAt).toISOString(),source:'device_geolocation' as const,confirmedForDelivery:true as const}}:{})};
}
