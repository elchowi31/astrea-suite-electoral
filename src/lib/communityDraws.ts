import type {PointPlan} from './drawProgress.js';
import type {RewardDelivery,RewardLocation} from './rewardDelivery.js';
import type {Draw} from './rewardMap.js';

export const nativeDrawId=/^astrea-[a-f0-9]{32}$/;
export const sorteappDrawId=/^[a-f0-9]{64}$/;
export const publicSlug=/^(?!astrea-)[a-z][a-z0-9-]{4,38}[a-z0-9]$/;
export const validPublicId=(id:string)=>nativeDrawId.test(id)||publicSlug.test(id);
export const publicHost='sorteos-comunitarios-astrea.vercel.app';
export const receiptId=/^[a-f0-9]{32}$/;
export const communityPolicy='comunidad-2';
export type PublicDraw={pointPlan?:PointPlan;name:string;organization:string;prize:string;quantity:number;state:'open'|'closed'|'live'|'drawn'|'cancelled';scheduledAt?:string;revealed?:string};
export type NativeDraw=Draw & {source:'astrea';kind:'community_free';state:PublicDraw['state'];quantity:number;registered:number;
  pointPlan?:PointPlan;invites?:Record<number,number>;
  organizer?:string;publicTitle?:string;publicSlug?:string;shareSlug?:string;sorteappPrize?:string;
  scheduledAt?:string;revealed?:string;liveStartedAt?:string;
  editRevision?:number;editedAt?:string;editedBy?:string;
  createdBy:string;createdAt:string;closedAt?:string;closedBy?:string;drawnBy?:string;cancelledBy?:string};
export const registrationPath=(id:string)=>'/sorteos/'+id;
export function nativeDrawPath(path:string){
  const id=path.match(/^\/sorteos\/([^/]+)\/?$/)?.[1];
  return id&&validPublicId(id)?id:undefined;
}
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
export function deliveryForRegistration(input:NativeSignup,now:string):RewardDelivery {
  const address=typeof input.address==='string'?input.address.trim():'';
  const municipality=typeof input.municipality==='string'?input.municipality.trim():'';
  const gps=input.location;
  if(!gps&&(address.length<4||!municipality))throw new Error('Indique el lugar de entrega con su ubicación o escriba el municipio y la dirección.');
  if(input.deliveryAccepted!==true)throw new Error('Autorice el uso del lugar de entrega.');
  if(address.length>250||municipality.length>100)throw new Error('Revise la dirección y el municipio.');
  if(gps&&(!Number.isFinite(gps.latitude)||!Number.isFinite(gps.longitude)||Math.abs(gps.latitude)>90||Math.abs(gps.longitude)>180||
    (gps.latitude===0&&gps.longitude===0)||gps.confirmedForDelivery!==true||gps.source!=='device_geolocation'||
    !Number.isFinite(gps.accuracyMeters)||gps.accuracyMeters<0||gps.accuracyMeters>100000||
    !Number.isFinite(Date.parse(gps.capturedAt))||Date.parse(gps.capturedAt)>Date.parse(now)+300000))
    throw new Error('Vuelva a tomar la ubicación o escriba la dirección.');
  return {address:{countryCode:'CO',department:'',municipality,line1:address},
    consent:{accepted:true,acceptedAt:now,policyVersion:communityPolicy,purpose:'reward_delivery',scopes:gps?['address','location']:['address']},
    ...(gps?{location:{latitude:gps.latitude,longitude:gps.longitude,accuracyMeters:gps.accuracyMeters,
      capturedAt:new Date(gps.capturedAt).toISOString(),source:'device_geolocation' as const,confirmedForDelivery:true as const}}:{})};
}

// El formulario administrativo utiliza siempre la hora civil de Bogotá.
export const drawDate=(value?:string)=>value?
  new Date(value).toLocaleString('es-CO',{dateStyle:'long',timeStyle:'short',timeZone:'America/Bogota',hour12:true}):'Fecha por confirmar';
export const drawDateInput=(value?:string)=>value?new Date(Date.parse(value)-5*3600000).toISOString().slice(0,16):'';
