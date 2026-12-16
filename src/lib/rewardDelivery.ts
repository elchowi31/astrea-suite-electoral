/** Shared contract for free-draw delivery. No Firebase or electoral dependencies. */
export type RewardLocation={latitude:number;longitude:number;accuracyMeters:number;capturedAt:string;source:'device_geolocation';confirmedForDelivery:true};
export type RewardDelivery={
 /** Optional when the person shares a confirmed device location instead of typing an address. */
 address?:{countryCode:'CO';department:string;municipality:string;line1:string;neighborhood?:string;instructions?:string};
 consent:{accepted:true;purpose:'reward_delivery';policyVersion:string;acceptedAt:string;scopes:('address'|'location')[]};
 location?:RewardLocation;
};
export function deliveryAddress(delivery?:RewardDelivery){
 const address=delivery?.address;
 return address?[address.line1,address.neighborhood,address.municipality,address.department,'Colombia'].filter(Boolean).join(', '):'';
}
/** Short text for lists and map cards: the written address, or the shared location when there is none. */
export function deliveryLabel(delivery?:RewardDelivery){
 if(!delivery)return '';
 return deliveryAddress(delivery)||(delivery.location?`Ubicación compartida con el botón (precisión ~${Math.round(delivery.location.accuracyMeters)} m)`:'');
}
export function deliveryMapsUrl(delivery:RewardDelivery){
 const destination=delivery.location?`${delivery.location.latitude},${delivery.location.longitude}`:deliveryAddress(delivery);
 return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}
export async function captureRewardLocation(options:{consented:boolean;geolocation?:Pick<Geolocation,'getCurrentPosition'>;now?:()=>number}):Promise<Omit<RewardLocation,'confirmedForDelivery'>>{
 if(!options.consented)throw new Error('Autorice el uso de la ubicación para la entrega antes de capturarla.');
 const geo=options.geolocation??globalThis.navigator?.geolocation;
 if(!geo)throw new Error('Este dispositivo no permite obtener la ubicación. Puede escribir su dirección.');
 return new Promise((resolve,reject)=>geo.getCurrentPosition(position=>{
  const {latitude,longitude,accuracy}=position.coords;
  if(!Number.isFinite(latitude)||Math.abs(latitude)>90||!Number.isFinite(longitude)||Math.abs(longitude)>180||!Number.isFinite(accuracy)||accuracy<0||accuracy>100000){reject(new Error('No se pudo obtener una ubicación válida. Intente de nuevo o escriba su dirección.'));return;}
  resolve({latitude,longitude,accuracyMeters:accuracy,capturedAt:new Date((options.now??Date.now)()).toISOString(),source:'device_geolocation'});
 },error=>reject(new Error(error.code===1?'No se autorizó la ubicación. Puede continuar escribiendo su dirección.':error.code===3?'La ubicación tardó demasiado. Intente de nuevo o escriba su dirección.':'No se pudo obtener la ubicación. Puede continuar con su dirección.')),{enableHighAccuracy:true,timeout:15000,maximumAge:0}));
}
