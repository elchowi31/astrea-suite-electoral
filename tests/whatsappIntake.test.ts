import {test} from 'node:test';
import assert from 'node:assert/strict';
import {advanceAgent,type AgentContext,type AgentTurn,type AgentConversation} from '../src/lib/requestAgent';
import {advanceWhatsapp,parseWhatsappItems,whatsappItems,whatsappRequestIds} from '../src/lib/whatsappIntake';
import {leaderWhatsapp} from '../src/lib/leaderWhatsapp';
import {filterRequests,colombiaRequestDay} from '../src/lib/requestFilters';
import type {ResourceRequest} from '../src/lib/operations';
const context:AgentContext={uid:'operator',tenantId:'team',leaders:[{id:'real-leader',name:'María Torres'}],events:[{id:'event',name:'Jornada'}]};
const base:AgentTurn={conversationId:'bundle-conversation',messageId:'bundle-message',revision:0,action:'edit',patch:{municipality:'Astrea',leaderId:'real-leader',eventId:'event',unitCost:0,direction:'Ida'}};
const initial=()=>advanceAgent(undefined,base,context);
const turn=(c:AgentConversation,text:string)=>advanceWhatsapp(c,{...base,patch:undefined,action:'message',revision:c.revision,text},context);
const full='Necesito transporte para tres personas, cinco almuerzos y 10 refrigerios mañana en el parque a las 8 am, desde Arjona a Astrea, con regreso.';
test('compound natural request keeps three quantities, real leader and one cost-free review',()=>{
 const c=turn(initial(),full);assert.equal(c.status,'review');assert.deepEqual(whatsappItems(c).map(i=>i.quantity),[3,5,10]);
 assert.ok(whatsappItems(c).every(i=>i.leaderId==='real-leader'));assert.match(c.messages.at(-1)!.text,/María Torres/);
 assert.doesNotMatch(c.messages.at(-1)!.text,/\$|COP|costo/i);
 const saved=turn(c,'confirmo todo');assert.equal(saved.status,'submitted');assert.equal(new Set(whatsappRequestIds(saved)).size,3);
 assert.doesNotMatch(saved.messages.at(-1)!.text,/\$|COP|costo/i);
});
test('resource-specific edit, add, removal and numbered edit preserve other lines',()=>{
 let c=turn(initial(),full);c=turn(c,'cambia los almuerzos a 15');assert.deepEqual(whatsappItems(c).map(i=>i.quantity),[3,15,10]);
 c=turn(c,'cambia los almuerzos a 15 y los refrigerios a 20');assert.deepEqual(whatsappItems(c).map(i=>i.quantity),[3,15,20]);
 c=turn(c,'agrega 2 servicios de publicidad');assert.equal(whatsappItems(c).length,4);
 c=turn(c,'quita 3');assert.equal(whatsappItems(c).length,3);assert.equal(whatsappItems(c)[1].quantity,15);
 c=turn(c,'editar 2');assert.equal(c.status,'draft');c=turn(c,'20 almuerzos');assert.equal(c.status,'review');assert.equal(whatsappItems(c)[1].quantity,20);
 c=turn(c,'detalles: mañana en la sede a las 9 am, desde Arjona a Astrea, sin regreso');assert.equal(c.status,'review');assert.doesNotMatch(c.messages.at(-1)!.text,/parque/);
 c=turn(c,'detalles: mañana en la sede a las 9 am desde Astrea a Arjona, solo regreso');assert.equal(whatsappItems(c)[0].direction,'Regreso');
 c=turn(c,'detalles: mañana en la sede a las 9 am desde Arjona a Astrea, solo ida');assert.equal(whatsappItems(c)[0].direction,'Ida');
});
test('negated and ambiguous corrections never confirm; cancellation creates no requests',()=>{
 let c=turn(initial(),full);c=turn(c,'no, son cinco');assert.equal(c.status,'draft');assert.equal(c.requestId,'');
 assert.throws(()=>turn(c,'confirmo todo'),/revise/);c=turn(c,'cambia los almuerzos a cinco');assert.equal(c.status,'review');
 const cancelled=advanceWhatsapp(c,{...base,patch:undefined,action:'cancel',revision:c.revision},context);assert.equal(cancelled.status,'cancelled');assert.equal(cancelled.requestId,'');
});
test('dates and times are not quantities, missing details are requested together and furniture uses days',()=>{
 assert.deepEqual(parseWhatsappItems('treinta y cinco almuerzos y ciento veinte refrigerios',base.patch!).items.map(i=>i.quantity),[35,120]);
 const parsed=parseWhatsappItems('Transporte mañana a las 8 am desde Arjona a Astrea, solo ida.',base.patch!);assert.equal(parsed.items[0].quantity,undefined);
 let c=turn(initial(),'5 almuerzos y 10 refrigerios');assert.equal(c.status,'draft');assert.match(c.messages.at(-1)!.text,/fecha, hora, lugar/);
 c=turn(c,'Mañana en el parque a las 12');assert.equal(c.status,'review');assert.equal(parseWhatsappItems('20 sillas',base.patch!).items[0].quantity,undefined);
});
test('Colombian WhatsApp formats normalize without confusing opaque LIDs or different countries',()=>{
 assert.equal(leaderWhatsapp('300 123 4567'),'573001234567');assert.equal(leaderWhatsapp('+57 (300) 123-4567'),'573001234567');
 assert.equal(leaderWhatsapp('12345@lid'),'');assert.notEqual(leaderWhatsapp('+1 415 555 0123'),leaderWhatsapp('4155550123'));
});
test('request filters combine tenant, type, place, leader, status and inclusive Colombian dates',()=>{
 const row={id:'r',tenantId:'a',leaderId:'leader',resource:'Alimentación',municipality:'Astrea',description:'Entrega en Arjona',notes:'Parque central',status:'Pendiente',createdAt:'2026-12-16T02:00:00Z'} as ResourceRequest;
 const rows=[row,{...row,id:'foreign',tenantId:'b'},{...row,id:'other',leaderId:'other'},{...row,id:'type',resource:'Combustible'}];
 const selected=filterRequests(rows,'a',{resource:'Alimentación',municipality:'Astrea',leaderId:'leader',place:'ARJONA',status:'Pendiente',from:'2026-12-15',to:'2026-12-15'});
 assert.deepEqual(selected.map(r=>r.id),['r']);assert.equal(colombiaRequestDay(row.createdAt),'2026-12-15');assert.equal(filterRequests(rows,'a',{from:'2026-12-16'}).length,0);
 assert.equal(filterRequests(rows,'a',{place:'inexistente'}).length,0);
});
