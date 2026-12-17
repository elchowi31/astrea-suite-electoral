export const referencePolicy='estadistica-voluntaria-1';
export type PointPlan={goal:number;step:number;reward:string;extra:string};
export const defaultPoints:PointPlan={goal:10,step:5,reward:'Reconocimiento por alcanzar la meta',extra:'Reconocimiento adicional'};
export function pointProgress(points:number,plan:PointPlan=defaultPoints){
  const earned=points<plan.goal?0:1+Math.floor((points-plan.goal)/plan.step);
  const next=plan.goal+earned*plan.step;
  return {earned,next,remaining:next-points};
}
export type Conversion={tenantId:string;voluntary:true;registeredOn:string;joinedOn:string;confirmedOn:string;origin:string;intake:string};
export function routeOf(row:Conversion){
  return !row.origin?'Sin enlace de líder':!row.intake?'Sin líder de alta':row.origin===row.intake?'Mismo líder':'Otro líder';
}
export function summarizeConversions(rows:Conversion[]){
  const counts=new Map<string,number>(),groups=new Map<string,{row:Conversion;count:number}>();
  for(const row of rows){
    const label=routeOf(row);
    counts.set(label,(counts.get(label)||0)+1);
    const key=JSON.stringify([row.registeredOn,row.joinedOn,row.confirmedOn,row.origin,row.intake]);
    const group=groups.get(key);
    if(group)group.count++;else groups.set(key,{row,count:1});
  }
  return {counts,groups:[...groups.values()].sort((a,b)=>b.row.confirmedOn.localeCompare(a.row.confirmedOn))};
}
