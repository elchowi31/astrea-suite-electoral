import type {TerritoryPoint} from './territorialMaps';

export type PointGroup = {members:TerritoryPoint[]; total:number};

/**
 * Agrupa por el par que ya puede mostrar la capa. No redondea, no usa píxeles ni
 * deduce que dos envíos de la misma zona sean de la misma casa o persona.
 * Solo la cobertura agregada de pavimentación entrega pesos en vez de fichas.
 */
export function displayGroups(points:TerritoryPoint[], selectedId='', weights?:Record<string,string>) {
  const positions=new Map<string,PointGroup>();
  const byId=new Map<string,PointGroup>();
  let total=0;
  for(const point of points) {
    const key=point.latitude+','+point.longitude;
    let group=positions.get(key);
    if(!group) {
      group={members:[],total:0};
      positions.set(key,group);
    }
    const weight=weights ? Number(weights[point.id]) : 1;
    group.members.push(point);
    group.total+=weight;
    total+=weight;
    byId.set(point.id,group);
  }
  const labels:Record<string,string>={};
  const markers:TerritoryPoint[]=[];
  let singles=0;
  for(const group of positions.values()) {
    const representative=(selectedId && group.members.find(p=>p.id===selectedId))||group.members[0];
    const n=group.total;
    labels[representative.id]=String(n);
    if(n===1) singles++;
    const unit=weights?'visitas':representative.type==='survey'?'envíos':'registros';
    markers.push(n===1?representative:{...representative,name:n+' '+unit+' en este punto'});
  }
  return {markers,labels,byId,total,singles};
}

/** Etiquetas locales para comparar los GPS sin revelar coordenadas originales ni identificadores. */
export function gpsBreakdown(members:TerritoryPoint[]) {
  const known=new Map<string,{number:number;count:number}>();
  const byId=new Map<string,{number:number;count:number}>();
  for(const p of members) {
    if(!p.gpsKey || p.gpsKey.startsWith('individual:')) continue;
    let bucket=known.get(p.gpsKey);
    if(!bucket) {
      bucket={number:known.size+1,count:0};
      known.set(p.gpsKey,bucket);
    }
    bucket.count++;
    byId.set(p.id,bucket);
  }
  return {byId,distinct:known.size,pending:members.length-byId.size};
}
