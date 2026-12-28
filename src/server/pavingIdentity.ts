import type {KoboContent} from '../lib/surveys.js';
import {normalizeKeyText} from '../lib/surveys.js';

export type PavingAsset={
  uid:string;name?:string;asset_type?:string;content?:KoboContent;owner__username?:string;
  deployment__active?:boolean;has_deployment?:boolean;deployment__submission_count?:number;
  deployment__links?:{offline_url?:string};
  version_id?:string;deployed_version_id?:string;
};

export const isPavingName=(name:unknown)=>{
  const key=normalizeKeyText(name);
  return /\bprevia\b/.test(key)&&/\bpavimentacion\b/.test(key)&&/\bastrea\b/.test(key);
};

// El identificador de versión se calcula en Kobo. No es un código solicitado al encuestado.
export const printedLayout='papel11';
export function hasPrintedLayout(content?:KoboContent){
  const names=new Set(content?.survey?.map(q=>q.name||q.$autoname));
  return ['visita','fecha','formato_impreso','autoriza_gps','zona_gps','ubicacion_gps',
    'q01_conoce','q02_medios','q04_problema','q05_apoyo','q06_garaje','q07_conexiones',
    'cantidad_m_6','cantidad_f_6','total_poblacion','q10_con_dato','q11_con_dato',
    'q12_expectativa','q13_con_dato'].every(k=>names.has(k));
}

export function isPavingContent(content?:KoboContent){
  const settings=Array.isArray(content?.settings)?content.settings[0]:content?.settings;
  if([settings?.form_id,settings?.id_string].includes('astrea_previa_pavimentacion'))return true;
  const names=new Set(content?.survey?.map(q=>q.name||q.$autoname));
  return hasPrintedLayout(content)||['participa','tipo_registro','id_unidad','q01_conoce','q04_problema','q11_canal','q12_expectativa'].every(k=>names.has(k));
}

export function hasPavingSchema(asset:PavingAsset){
  if(asset.asset_type!=='survey'||!isPavingContent(asset.content))return false;
  const names=new Set(asset.content?.survey?.map(q=>q.name||q.$autoname));
  return hasPrintedLayout(asset.content)||['inicio','visita','participa','tipo_registro','tipo_unidad','predio','id_unidad','q01_conoce',
    'q04_problema','q05_apoyo','q09_informa','total_poblacion','q11_canal','q12_expectativa'].every(k=>names.has(k));
}
