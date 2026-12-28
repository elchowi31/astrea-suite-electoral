import {test} from 'node:test';import assert from 'node:assert/strict';
import {liveCommunicationAt,liveStatus,livePositionId,normalizeColombianPhone,whatsappInviteUrl,smsInviteUrl,routeInviteText,recentLiveClosures,staleAlerts,visibleLivePositions,type LivePosition} from '../src/lib/livePosition';

const at=Date.parse('2026-10-10T12:00:00Z');
const position=(secondsAgo:number,extra:Partial<LivePosition>={}):LivePosition=>({id:'t1--u1',tenantId:'t1',userId:'u1',routeId:'r1',deviceId:'d1',latitude:9.5,longitude:-74,accuracy:8,speed:null,heading:null,battery:80,source:'android',capturedAt:new Date(at-secondsAgo*1000).toISOString(),capturedAtMillis:at-secondsAgo*1000,...extra});

test('Live status separates live, delayed and lost signal by the age of the last fix',()=>{
  assert.equal(liveStatus(position(20),at),'en-vivo');assert.equal(liveStatus(position(90),at),'en-vivo');
  assert.equal(liveStatus(position(91),at),'demorado');assert.equal(liveStatus(position(300),at),'demorado');
  assert.equal(liveStatus(position(301),at),'sin-senal');
});
test('One live document per member and organization',()=>{assert.equal(livePositionId('t1','u1'),'t1--u1');});
test('A stationary heartbeat is fresh without inventing a new movement timestamp',()=>{
  const resting=position(600,{motion:'stationary',observedAtMillis:at-10000});assert.equal(liveStatus(resting,at),'en-reposo');assert.equal(resting.capturedAtMillis,at-600000);
  assert.equal(liveStatus({...resting,observedAtMillis:at-310000},at),'sin-senal');
});
const own={id:'t1--vivo-abc',tenantId:'t1',userId:'u1',deviceId:'d1',status:'En curso',employeeName:'Ana',name:'Mi ubicación'};
test('Recent personal closures are isolated from other tenants, routes and users and expose only the closure metadata',()=>{
  const done={...own,kind:'automatic',createdBy:'u1',status:'Finalizado',startedAtMillis:at-60_000,finishedAtMillis:at-900,latitude:9.5,longitude:-74};
  const older={...done,id:'t1--vivo-old',finishedAtMillis:at-30_000};
  const excluded=[{tenantId:'t2'},{id:'t2--vivo-xyz'},{id:'t1--auto-abc'},{createdBy:'u2'},{kind:'manual'},
    {status:'Pausado'},{status:'Cancelado'},{status:'En curso'},{finishedAtMillis:undefined},
    {finishedAtMillis:at+3600_000},{finishedAtMillis:at-120_000},{finishedAtMillis:at-12*3600_000,startedAtMillis:at-13*3600_000}];
  assert.deepEqual(recentLiveClosures('t1',[older,done,...excluded.map(other=>({...done,...other}))],at),[
    {routeId:done.id,userId:done.userId,finishedAtMillis:done.finishedAtMillis},
    {routeId:older.id,userId:older.userId,finishedAtMillis:older.finishedAtMillis},
  ]);
  assert.deepEqual(recentLiveClosures('t2',[done],at),[]);
  assert.deepEqual(staleAlerts([done],[],at),[]);
});
test('A previous session and wrong document cannot count as a new session receiving GPS',()=>{
  const previous={...own,id:'t1--vivo-previous',status:'Finalizado'};
  const reopened=[previous,own];
  const delayed=position(2,{routeId:previous.id});
  const wrong=position(1,{routeId:own.id,id:'t1--u2'});
  const visible=visibleLivePositions('t1',reopened,[delayed,wrong],at);
  assert.deepEqual(visible,[]);
  assert.deepEqual(staleAlerts(reopened,visible,at).map(alert=>[alert.routeId,alert.reason]),[[own.id,'sin-datos']]);
  const signalLost=visibleLivePositions('t1',reopened,[position(301,{routeId:own.id})],at);
  assert.deepEqual(staleAlerts(reopened,signalLost,at).map(alert=>[alert.routeId,alert.reason]),[[own.id,'sin-senal']]);
});
test('A personal live session disappears on pause, cancel or completion, including late position updates',()=>{
  const live=position(2,{routeId:own.id,motion:'stationary',observedAtMillis:at});
  assert.deepEqual(visibleLivePositions('t1',[own],[live],at),[live]);
  for(const status of ['Pausado','Cancelado','Finalizado','Asignado']){
    assert.deepEqual(visibleLivePositions('t1',[{...own,status}],[live],at),[]);
  }
  assert.deepEqual(visibleLivePositions('t1',[],[live],at),[]);
});
test('Positions, routes and active devices must belong to the same session and organization',()=>{
  const live=position(8,{routeId:own.id});
  for(const other of [{tenantId:'t2'},{userId:'u2'},{deviceId:'d2'}]){
    assert.deepEqual(visibleLivePositions('t1',[own],[{...live,...other}],at),[]);
    assert.deepEqual(visibleLivePositions('t1',[{...own,...other}],[live],at),[]);
  }
  assert.deepEqual(visibleLivePositions('t2',[own],[live],at),[]);
  assert.deepEqual(visibleLivePositions('t1',[own],[{...live,observedAtMillis:at+90_000}],at),[]);
  const others=[{...live,userId:'u2'},{...live,tenantId:'t2'}];
  assert.deepEqual(staleAlerts([own],others,at).map(a=>a.reason),['sin-datos']);
});
test('Legacy rest heartbeats keep an older GPS visible for 12 h after the last communication',()=>{
  const closed={...own,id:'t1--auto-legacy',status:'Finalizado'};
  const resting=position(13*3600,{routeId:closed.id,motion:'stationary',observedAtMillis:at-5_000});
  const other={...own,id:'t1--vivo-other',userId:'u2'};
  const moving=position(20,{id:'t1--u2',userId:'u2',routeId:other.id});
  assert.deepEqual(visibleLivePositions('t1',[closed,other],[moving,resting],at),[resting,moving]);
  assert.deepEqual(visibleLivePositions('t1',[closed],[resting],at+12*3600000),[]);
  assert.equal(liveCommunicationAt(resting),at-5_000);
  assert.equal(liveCommunicationAt(moving),moving.capturedAtMillis);
});
test('Loss of signal alerts use the latest communication while retaining the original GPS timestamp',()=>{
  const resting=position(1200,{routeId:own.id,motion:'stationary',observedAtMillis:at-320_000});
  const [alert]=staleAlerts([own],[resting],at);
  assert.equal(alert.lastAt,new Date(at-320_000).toISOString());
  assert.equal(resting.capturedAtMillis,at-1_200_000);
});
test('Colombian mobile numbers are normalized for WhatsApp and SMS',()=>{
  assert.equal(normalizeColombianPhone('300 123 4567'),'573001234567');assert.equal(normalizeColombianPhone('+57 (300) 123-4567'),'573001234567');
  assert.equal(normalizeColombianPhone('573001234567'),'573001234567');assert.equal(normalizeColombianPhone('123'),'');assert.equal(normalizeColombianPhone(undefined),'');
  const url=whatsappInviteUrl('3001234567','Hola Ana');assert.equal(url,'https://wa.me/573001234567?text=Hola%20Ana');
  assert.equal(smsInviteUrl('3001234567','Hola'),'sms:+573001234567?body=Hola');assert.equal(whatsappInviteUrl('x','y'),'');
});
test('The invitation explains consent and how to start, without hidden tracking',()=>{
  const text=routeInviteText({employee:'Ana',route:'Ruta Arjona',date:'2026-10-12',appUrl:'https://astrea.example'});
  for(const fragment of ['Ana','Ruta Arjona','https://astrea.example','primera apertura','autorización de seguimiento','ubicación precisa','una sola vez','Solo los administradores'])assert.ok(text.includes(fragment),fragment);
  assert.equal(text.includes('Iniciar recorrido GPS'),false);
});
test('Alerts list only routes in progress whose phone stopped reporting',()=>{
  const routes=[{id:'r1',status:'En curso',name:'A',employeeName:'Ana',userId:'u1'},{id:'r2',status:'En curso',name:'B',employeeName:'Luis',userId:'u2'},{id:'r3',status:'Pausado',name:'C',employeeName:'Eva',userId:'u3'},{id:'r4',status:'En curso',name:'D',employeeName:'Sol',userId:'u4'}];
  const positions=[position(400,{routeId:'r1'}),position(10,{routeId:'r2',userId:'u2',id:'t1--u2'}),position(900,{routeId:'r3',userId:'u3',id:'t1--u3'})];
  assert.deepEqual(staleAlerts(routes,positions,at).map(alert=>[alert.routeId,alert.reason]),[['r1','sin-senal'],['r4','sin-datos']]);
});
