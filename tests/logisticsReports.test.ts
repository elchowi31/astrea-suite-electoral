import test from 'node:test';
import assert from 'node:assert/strict';
import {eventsReport,passengersReport,requestsReport,routesReport,transportReport} from '../src/lib/logisticsReports';
import {TRANSPORT_RESOURCE,type ResourceRequest,type TransportTrip,type OperationalEvent} from '../src/lib/operations';
import type {PassengerEvent,Passenger,PassengerTrip} from '../src/lib/passengerLogistics';
import type {TransportVehicle} from '../src/types';
import type {AssignedRoute} from '../src/lib/routeTracking';

const stamp='2026-12-18T16:00:00Z';
const event={id:'privado-evento',tenantId:'A',name:'Jornada municipal',startAt:stamp,endAt:stamp,municipality:'Astrea',status:'En curso',expectedAttendance:18,destination:'privado'} as OperationalEvent;
const request={id:'privado-1',tenantId:'A',eventId:event.id,resource:TRANSPORT_RESOURCE,municipality:'Astrea',status:'Aprobada',quantity:5,
  unitCost:100,amount:500,reservedPassengers:3,arrivedPassengers:1,createdAt:stamp,notes:'privado'} as ResourceRequest;

test('Solicitudes usa todas las páginas, separa jornadas y descarta otras organizaciones y pruebas',()=>{
  const data=[...Array.from({length:15},()=>request),{...request,tenantId:'B'},{...request,whatsappTestId:'prueba'}];
  const r=requestsReport('A',data,[event],['Aprobada'])!;
  assert.equal(r.tables[1].rows.length,15);
  assert.deepEqual(r.tables[0].rows[0],[TRANSPORT_RESOURCE,15,75,7500]);
  const e=eventsReport('A',[event,{...event,tenantId:'B'}],data)!;
  assert.equal(e.tables[0].rows.length,1);
  assert.equal(e.tables[0].rows[0].at(-1),15);
  assert.doesNotMatch(JSON.stringify([r,e]),/privado/);
});

test('Transporte excluye del aforo los vehículos en mantenimiento y discrimina la ida del regreso',()=>{
  const v={id:'privado-vehículo',tenantId:'A',capacity:12,vehicleType:'Moto Enlace',dailyCost:800,fuelBudget:200,municipality:'Astrea',status:'Reservado',driverPhone:'privado'} as TransportVehicle;
  const fleet={vehicles:[v,{...v,status:'En Mantenimiento' as const},{...v,tenantId:'B'}],municipality:'Astrea',type:'TODOS'};
  const trip={tenantId:'A',eventId:event.id,startAt:stamp,endAt:stamp,status:'En curso',allocations:[{requestId:request.id,passengers:3,arrived:1},{requestId:'otro',passengers:5,arrived:5}]} as TransportTrip;
  const r=transportReport('A',fleet,event,'Ida',[request,{...request,id:'otro',direction:'Regreso'}],[trip],[])!;
  assert.equal(r.metrics![1].value,12);
  assert.deepEqual(r.charts![0].points.map(p=>p[1]),[2,2,1]);
  assert.deepEqual(r.tables.at(-1)!.rows[0].slice(-3),[1,3,1]);
  assert.doesNotMatch(JSON.stringify(r),/privado/);
});

test('Pasajeros y recorridos conservan solo la selección y omiten identidades y ubicaciones precisas',()=>{
  const p={name:'privado',outboundState:'assigned',outboundTripId:'privado',places:2,pickup:'privado',locality:'Centro'} as Passenger;
  const trip={id:'privado',direction:'outbound',startAt:stamp,endAt:stamp,hireCost:300,capacity:4,status:'scheduled'} as PassengerTrip;
  const passengerEvent={tenantId:'A',title:'Jornada',passengers:[p],trips:[trip,{...trip,id:'otro'}]} as PassengerEvent;
  const report=passengersReport('A',passengerEvent,[p],['Centro'],false)!;
  assert.equal(report.tables[1].rows.length,1);
  assert.equal(report.metrics![1].value,2);
  assert.equal(passengersReport('B',passengerEvent,[p],[],false),null);
  const route={tenantId:'A',employeeName:'privado',vehiclePlate:'privado',createdAt:stamp,status:'En curso'} as AssignedRoute;
  const routes=routesReport('A',[route,{...route,tenantId:'B'}],'Historial')!;
  assert.equal(routes.tables[0].rows.length,1);
  assert.doesNotMatch(JSON.stringify([report,routes]),/privado/);
});
