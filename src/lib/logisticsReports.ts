import type { PageReport } from './pageReportModel';
import type { TransportVehicle } from '../types';
import { TRANSPORT_RESOURCE, type OperationalEvent, type ResourceRequest, type TransportTrip } from './operations';
import { occupied, tripCost, type Passenger, type PassengerEvent } from './passengerLogistics';
import { colombiaRequestDay } from './requestFilters';
import { routeDateTime, routeTime } from './routePresentation';
import type { AssignedRoute } from './routeTracking';

const when=(iso:string)=>Number.isFinite(Date.parse(iso))?routeDateTime(Date.parse(iso)):null;
const sums=(rows:ResourceRequest[],key:'quantity'|'amount'|'reservedPassengers'|'arrivedPassengers')=>rows.reduce((sum,row)=>sum+row[key],0);

// Recibe la selección completa, antes de paginar. Los nombres de responsables, las
// descripciones y las notas de campo no se copian a los archivos.
export function requestsReport(tenantId:string,selection:ResourceRequest[],events:OperationalEvent[],filters:string[]):PageReport|null {
  const rows=selection.filter(r=>r.tenantId===tenantId&&!r.whatsappTestId);
  if(!rows.length)return null;
  const eventMap=new Map(events.filter(e=>e.tenantId===tenantId).map(e=>[e.id,e.name]));
  const groups=[...new Set(rows.map(r=>r.resource))].map(resource=>{
    const group=rows.filter(r=>r.resource===resource);
    return {resource,count:group.length,quantity:sums(group,'quantity'),amount:sums(group,'amount')};
  });
  return {
    title:'Solicitudes de recursos',filters,
    metrics:[{label:'Solicitudes',value:rows.length},{label:'Por aprobar',value:rows.filter(r=>r.status==='Pendiente').length},
      {label:'Presupuesto aprobado (COP)',value:sums(rows.filter(r=>r.status==='Aprobada'),'amount')},
      {label:'Entregadas',value:rows.filter(r=>r.status==='Entregada').length},
      {label:'Jornadas con solicitudes',value:new Set(rows.map(r=>r.eventId).filter(Boolean)).size}],
    charts:[{title:'Solicitudes por recurso',points:groups.map(g=>[g.resource,g.count])}],
    tables:[
      {title:'Totales por recurso',columns:['Recurso','Solicitudes','Cantidad','Valor estimado (COP)'],rows:groups.map(g=>[g.resource,g.count,g.quantity,g.amount])},
      {title:'Solicitudes seleccionadas',columns:['N.º','Fecha','Municipio','Recurso','Cantidad','Unitario (COP)','Total (COP)','Estado'],
        rows:rows.map((r,i)=>[i+1,colombiaRequestDay(r.createdAt),r.municipality,r.resource,r.quantity,r.unitCost,r.amount,r.status])},
      {title:'Seguimiento de solicitudes',columns:['N.º','Jornada','Gasto vinculado','Sentido','Con cupo','Llegadas'],
        rows:rows.map((r,i)=>[i+1,eventMap.get(r.eventId)||'Operación general',r.expenseId?'Sí':'No',
          ...(r.resource===TRANSPORT_RESOURCE?[r.direction||'Ida',r.reservedPassengers,r.arrivedPassengers]:[null,null,null])])}
    ],
    note:'Los valores estimados incluyen todos los estados seleccionados. La aprobación no acredita el desembolso.',
  };
}

export function eventsReport(tenantId:string,events:OperationalEvent[],requests:ResourceRequest[]):PageReport|null {
  const rows=events.filter(e=>e.tenantId===tenantId);
  if(!rows.length)return null;
  const counts=new Map<string,number>();
  for(const r of requests)if(r.tenantId===tenantId&&!r.whatsappTestId)counts.set(r.eventId,(counts.get(r.eventId)||0)+1);
  return {title:'Jornadas operativas',
    metrics:[{label:'Jornadas',value:rows.length},{label:'En curso',value:rows.filter(e=>e.status==='En curso').length},
      {label:'Asistencia prevista sin cancelaciones',value:rows.reduce((n,e)=>n+(e.status==='Cancelado'?0:e.expectedAttendance),0)}],
    tables:[{title:'Jornadas',columns:['Jornada','Tipo','Municipio','Inicio','Final','Estado','Asistentes previstos','Solicitudes'],
      rows:rows.map(e=>[e.name,e.type,e.municipality,when(e.startAt),when(e.endAt),e.status,e.expectedAttendance,counts.get(e.id)||0])}]};
}

export type FleetSelection={vehicles:TransportVehicle[];municipality:string;type:string};
export function transportReport(tenantId:string,fleet:FleetSelection,event:OperationalEvent|undefined,direction:string,
  needs:ResourceRequest[],trips:TransportTrip[],available:TransportVehicle[]):PageReport|null {
  const rows=fleet.vehicles.filter(v=>v.tenantId===tenantId);
  const current=event?.tenantId===tenantId?event:undefined;
  const requests=current?needs.filter(r=>r.tenantId===tenantId&&r.eventId===current.id&&!r.whatsappTestId&&(r.direction||'Ida')===direction):[];
  if(!rows.length&&!requests.length&&!current)return null;
  const free=new Set(available.filter(v=>v.tenantId===tenantId).map(v=>v.id));
  const capacity=rows.reduce((sum,v)=>sum+(v.status==='En Mantenimiento'?0:v.capacity),0);
  const costs=rows.reduce((total,v)=>({hire:total.hire+v.dailyCost,fuel:total.fuel+v.fuelBudget}),{hire:0,fuel:0});
  const report:PageReport={title:'Transporte y capacidad de la flota',
    filters:[fleet.municipality!=='TODOS'?'Municipio de la flota · '+fleet.municipality:'',fleet.type!=='TODOS'?fleet.type:''].filter(Boolean),
    metrics:[{label:'Vehículos en la selección',value:rows.length},{label:'Capacidad por salida',value:capacity,detail:'Excluye mantenimiento'},
      {label:'Alquiler diario (COP)',value:costs.hire},
      {label:'Combustible (COP)',value:costs.fuel}],
    charts:costs.hire+costs.fuel>0?[{title:'Presupuesto de la flota (COP)',points:[['Alquiler diario',costs.hire],['Combustible',costs.fuel]]}]:[],
    tables:rows.length?[{title:'Flota seleccionada',columns:['N.º','Tipo','Municipio','Estado','Plazas','Alquiler (COP)','Combustible (COP)'],
      rows:rows.map((v,i)=>[i+1,v.vehicleType,v.municipality||null,v.status,v.capacity,v.dailyCost,v.fuelBudget])}]:[]};
  if(current){
    const demand=sums(requests,'quantity'),reserved=sums(requests,'reservedPassengers'),arrivals=sums(requests,'arrivedPassengers');
    const ids=new Set(requests.map(r=>r.id));
    const dispatches=trips.filter(t=>t.tenantId===tenantId&&t.eventId===current.id).flatMap(t=>{
      const selected=t.allocations.filter(a=>ids.has(a.requestId));
      return selected.length?[[when(t.startAt),when(t.endAt),t.status,selected.length,selected.reduce((n,a)=>n+a.passengers,0),selected.reduce((n,a)=>n+a.arrived,0)]]:[];
    });
    report.filters!.push('Jornada · '+current.name+' ('+current.municipality+')','Sentido · '+direction);
    report.metrics!.push({label:'Pasajeros solicitados',value:demand},{label:'Sin cupo',value:Math.max(0,demand-reserved)},
      {label:'Llegadas',value:arrivals},{label:'Disponibles en la flota seleccionada para la jornada',value:rows.filter(v=>free.has(v.id)).length});
    if(requests.length){
      report.charts!.unshift({title:'Cobertura de pasajeros · '+direction,points:[['Sin cupo',Math.max(0,demand-reserved)],['Asignados por viajar',Math.max(0,reserved-arrivals)],['Llegadas',arrivals]]});
      report.tables.push({title:'Solicitudes de la jornada',columns:['N.º','Estado','Solicitados','Con cupo','Sin cupo','Llegadas'],
        rows:requests.map((r,i)=>[i+1,r.status,r.quantity,r.reservedPassengers,Math.max(0,r.quantity-r.reservedPassengers),r.arrivedPassengers])});
    }
    if(dispatches.length)report.tables.push({title:'Viajes con asignaciones de la selección',columns:['Inicio','Fin','Estado','Solicitudes','Plazas','Llegadas'],rows:dispatches});
    report.note='Los filtros de la flota delimitan los vehículos y sus costos. Los cupos y viajes corresponden a la jornada y al sentido seleccionados.';
  }
  return report;
}

const tripStates={scheduled:'Programado',running:'En curso',completed:'Finalizado',cancelled:'Cancelado'};
export const passengerStates={waiting:'Pendiente',assigned:'Con cupo',boarded:'A bordo',arrived:'Llegó',cancelled:'Cancelado'};
export function passengersReport(tenantId:string,event:PassengerEvent,filtered:Passenger[],filters:string[],cached:boolean):PageReport|null {
  if(event.tenantId!==tenantId)return null;
  const active=filtered.filter(p=>p.outboundState!=='cancelled');
  const people=(rows:Passenger[])=>rows.reduce((n,p)=>n+p.places,0);
  const linked=new Set(filtered.flatMap(p=>[p.outboundTripId,p.returnTripId]).filter(Boolean));
  const trips=event.trips.filter(t=>!filters.length||linked.has(t.id));
  if(!filtered.length&&!trips.length)return null;
  return {title:'Pasajeros y eventos',filters:[event.title,...filters,...(cached?['Datos locales pendientes de sincronizar']:[])],
    metrics:[{label:'Reservas en la selección',value:filtered.length},{label:'Personas activas',value:people(active)},
      {label:'Ida sin cupo',value:people(active.filter(p=>p.outboundState==='waiting'))},
      {label:'Regreso por asegurar',value:people(active.filter(p=>p.returnRequired&&p.returnState==='waiting'))},
      {label:'Llegadas confirmadas',value:people(active.filter(p=>p.outboundState==='arrived'))},
      {label:'Costo previsto de trayectos (COP)',value:trips.reduce((n,t)=>n+(t.status==='cancelled'?0:tripCost(t)),0)}],
    charts:active.length?[{title:'Personas por estado de la ida',points:(['waiting','assigned','boarded','arrived'] as const)
      .map(state=>[passengerStates[state],people(active.filter(p=>p.outboundState===state))])}]:[],
    tables:[{title:'Reservas',columns:['N.º','Localidad','Plazas','Ida','Regreso'],rows:filtered.map((p,i)=>[i+1,p.locality||null,p.places,passengerStates[p.outboundState],p.returnRequired?passengerStates[p.returnState]:'No solicitado'])},
      {title:'Trayectos',columns:['Sentido','Inicio','Fin','Estado','Plazas','Ocupadas','Costo (COP)'],rows:trips.map(t=>[t.direction==='outbound'?'Ida':'Regreso',when(t.startAt),when(t.endAt),tripStates[t.status],t.capacity,occupied(event,t.id),t.status==='cancelled'?0:tripCost(t)])}],
    note:'Las plazas incluyen acompañantes. Cada trayecto asociado conserva su costo y ocupación completos, aunque se filtren las reservas.'};
}

export function routesReport(tenantId:string,routes:AssignedRoute[],title:string,filters:string[]=[]):PageReport|null {
  const rows=routes.filter(r=>r.tenantId===tenantId);
  if(!rows.length)return null;
  return {title,filters,
    metrics:[{label:'Recorridos',value:rows.length},{label:'En curso',value:rows.filter(r=>r.status==='En curso').length},
      {label:'Finalizados',value:rows.filter(r=>r.status==='Finalizado').length},{label:'Con vehículo',value:rows.filter(r=>r.vehiclePlate).length}],
    tables:[{title:'Recorridos',columns:['N.º','Tipo','Fecha prevista','Inicio o creación','Estado','Vehículo asociado'],
      rows:rows.map((r,i)=>[i+1,r.kind==='automatic'?'Automático':'Programado',r.kind==='automatic'?null:r.scheduledDate||null,
        routeDateTime(routeTime(r)),r.status,r.vehiclePlate?'Sí':'No'])}]};
}
