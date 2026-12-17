import {checkSorteappQueue} from '../src/server/sorteappPending.ts';
import {prizeRoster,matchesPrizeFilter,confirmableAward} from '../src/lib/prizeRoster.ts';
import {entriesWithPending,deliveryPoints,isDrawEntry,isFreeDraw,type Draw,type Entry} from '../src/lib/rewardMap.ts';
import {groupMapMarkers} from '../src/lib/territorialMaps.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {parseSorteappRewardsEvent,processSorteappRewardsEvent,readSorteappRewardsEnvironment,validSorteappSignature,type SorteappRewardsEvent} from '../src/server/sorteappRewards.ts';
import {decodeFields,encodeFields} from '../src/server/requestAgent.ts';

const now=Date.now();
const federationEnvironment={GOOGLE_CLOUD_PROJECT_NUMBER:'123456789012',GOOGLE_WORKLOAD_IDENTITY_POOL_ID:'astrea-vercel',GOOGLE_WORKLOAD_IDENTITY_PROVIDER_ID:'vercel-production',GOOGLE_SERVICE_ACCOUNT_EMAIL:'astrea-firestore@demo.iam.gserviceaccount.com'};
const rewardsEnvironment=(extra:Record<string,string|undefined>={})=>readSorteappRewardsEnvironment({SORTEAPP_REWARDS_ENABLED:'true',SORTEAPP_WEBHOOK_SECRET:'sorteapp-webhook-secret-with-at-least-32-characters',SORTEAPP_REWARDS_TENANT_IDS:'tenant-astrea-2026',...federationEnvironment,...extra});
const created=()=>({schemaVersion:1,eventId:'event-001',eventType:'draw.entry.created',occurredAt:new Date(now).toISOString(),draw:{id:'draw-001',tenantId:'tenant-astrea-2026',title:'Sorteo de bienestar',prize:'Licuadora',kind:'employee_wellbeing_free',paid:false,entryPrice:0,currency:'COP',startsAt:new Date(now-86400000).toISOString(),endsAt:new Date(now+86400000).toISOString()},entry:{id:'entry-001',name:'Participante de prueba',email:'persona@example.com',phone:'+57 300 123 4567',registeredAt:new Date(now).toISOString()},consent:{accepted:true,purpose:'employee_reward_draw',policyVersion:'2026-01',acceptedAt:new Date(now-60000).toISOString()}});
const withDelivery=():any=>{const event:any=created();event.entry.delivery={address:{countryCode:'CO',department:'Cesar',municipality:'Astrea',line1:'Calle ficticia 1',neighborhood:'Centro',instructions:'Casa de prueba'},consent:{accepted:true,purpose:'reward_delivery',policyVersion:'delivery-2026-11',acceptedAt:new Date(now-50000).toISOString(),scopes:['address','location']},location:{latitude:9.4981,longitude:-73.9785,accuracyMeters:18,capturedAt:new Date(now-10000).toISOString(),source:'device_geolocation',confirmedForDelivery:true}};return event;};

test('delivery requires separate prior consent, valid coordinates and confirmation of the delivery place',()=>{
 const valid=parseSorteappRewardsEvent(withDelivery());if(valid.eventType!=='draw.entry.created')assert.fail();assert.equal(valid.entry.delivery?.location?.accuracyMeters,18);
 const addressOnly=withDelivery();delete addressOnly.entry.delivery.location;addressOnly.entry.delivery.consent.scopes=['address'];assert.doesNotThrow(()=>parseSorteappRewardsEvent(addressOnly));
 for(const change of [
  (event:any)=>delete event.entry.delivery.consent,
  (event:any)=>event.entry.delivery.consent.purpose='marketing',
  (event:any)=>event.entry.delivery.consent.scopes=['address'],
  (event:any)=>event.entry.delivery.location.confirmedForDelivery=false,
  (event:any)=>event.entry.delivery.location.latitude=91,
  (event:any)=>event.entry.delivery.location.longitude='-73',
  (event:any)=>event.entry.delivery.location.accuracyMeters=-1,
  (event:any)=>event.entry.delivery.location.capturedAt=new Date(now-60000).toISOString(),
  (event:any)=>event.entry.delivery.location.capturedAt=new Date(now+10000).toISOString(),
  (event:any)=>event.entry.delivery.address.municipality='',
  (event:any)=>event.entry.delivery.address.politicalPreference='candidate',
 ]){const event=withDelivery();change(event);assert.throws(()=>parseSorteappRewardsEvent(event));}
});

test('el mapa solo ubica inscripciones activas del sorteo y organización con GPS confirmado para entrega',()=>{
 const event=withDelivery();
 const draw:Draw={...event.draw,source:'sorteapp',name:event.draw.title};
 const entry:Entry={...event.entry,drawId:draw.id,tenantId:draw.tenantId,source:draw.source,kind:draw.kind,paid:false,entryPrice:0,consent:event.consent};
 assert.equal(isDrawEntry(entry,draw),true);
 for(const diff of [{status:'withdrawn' as const},{drawId:'otro'},{tenantId:'otro'},{paid:true},{entryPrice:1},{source:'otro'},{consent:undefined}])
   assert.equal(isDrawEntry({...entry,...diff},draw),false);
 assert.equal(isDrawEntry(entry,{...draw,paid:true}),false);
 const {delivery}=event.entry;
 for(const invalid of [undefined,{...delivery,location:undefined},{...delivery,consent:{...delivery.consent,scopes:['address']}},
  {...delivery,consent:{...delivery.consent,purpose:'otro'}},...[
   {confirmedForDelivery:false},{source:'otra'},{latitude:91},{longitude:NaN},{latitude:0,longitude:0},{accuracyMeters:-1},
  ].map(change=>({...delivery,location:{...delivery.location,...change}}))])
   assert.deepEqual(deliveryPoints([{...entry,delivery:invalid}]),[]);
 const points=deliveryPoints([entry,{...entry,id:'segunda'}]);
 assert.equal(points.length,2);
 assert.equal(points[0].type,'delivery');
 assert.equal(JSON.stringify(points).includes(event.entry.email),false);
 const {labels,markers}=groupMapMarkers(points,'segunda','participantes');
 assert.equal(markers.length,1);
 assert.equal(labels.segunda,'2');
 assert.match(markers[0].name,/2 participantes/);
});

test('Sorteapp signature authenticates the exact request bytes',()=>{
 const raw=Buffer.from('{"eventId":"event-001"}'),secret='sorteapp-webhook-secret-with-at-least-32-characters';
 const signature='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(validSorteappSignature(raw,signature,secret),true);
 assert.equal(validSorteappSignature(Buffer.from('{"eventId":"other"}'),signature,secret),false);
 assert.equal(validSorteappSignature(raw,'sha256=bad',secret),false);
});

test('only a free internal draw entry with prior consent and minimal contact data is accepted',()=>{
 const event=parseSorteappRewardsEvent(created());
 assert.equal(event.eventType,'draw.entry.created');
 assert.equal(event.draw.paid,false);
 assert.equal(event.consent.purpose,'employee_reward_draw');
 if(event.eventType==='draw.entry.created')assert.equal(event.entry.phone,'573001234567');
});

test('paid raffles, unrelated consent, political fields, and unapproved payload fields are rejected',()=>{
 const paid=created();paid.draw.paid=true;
 assert.throws(()=>parseSorteappRewardsEvent(paid),/gratuitos/);
 const charged=created();charged.draw.entryPrice=1000;
 assert.throws(()=>parseSorteappRewardsEvent(charged),/gratuitos/);
 const marketing=created();marketing.consent.purpose='marketing';
 assert.throws(()=>parseSorteappRewardsEvent(marketing),/consentimiento/);
 const political:any=created();political.entry.voterId='123';
 assert.throws(()=>parseSorteappRewardsEvent(political),/campos no permitidos/);
});

test('a registration without evidenced consent or a usable contact is rejected',()=>{
 const noConsent=created();noConsent.consent.accepted=false;
 assert.throws(()=>parseSorteappRewardsEvent(noConsent),/consentimiento/);
 const futureConsent=created();futureConsent.consent.acceptedAt=new Date(now+60000).toISOString();
 assert.throws(()=>parseSorteappRewardsEvent(futureConsent),/antes de la inscripción/);
 const noContact=created();delete noContact.entry.email;delete noContact.entry.phone;
 assert.throws(()=>parseSorteappRewardsEvent(noContact),/medio de contacto/);
});

test('participant withdrawal accepts identifiers only and cannot include personal data',()=>{
 const event={schemaVersion:1,eventId:'event-delete-1',eventType:'draw.entry.deleted',occurredAt:new Date(now).toISOString(),draw:{id:'draw-001',tenantId:'tenant-astrea-2026'},entry:{id:'entry-001'}};
 assert.equal(parseSorteappRewardsEvent(event).eventType,'draw.entry.deleted');
 const invalid={...event,entry:{id:'entry-001',email:'persona@example.com'}};
 assert.throws(()=>parseSorteappRewardsEvent(invalid),/campos no permitidos/);
});

test('integration remains off until server-side secrets are configured',()=>{
 assert.throws(()=>readSorteappRewardsEnvironment({}),/no está activada/);
 assert.throws(()=>readSorteappRewardsEnvironment({SORTEAPP_REWARDS_ENABLED:'true'}),/configuración segura/);
 const env=rewardsEnvironment();
 assert.equal(env.enabled,true);
 assert.equal(env.federation.poolId,'astrea-vercel');
});

function firestoreMock(){
 const docs=new Map<string,{fields:Record<string,any>;updateTime:string}>(),root='projects/demo/databases/(default)/documents/';let revision=0,commits=0;
 docs.set('organizaciones/tenant-astrea-2026',{fields:encodeFields({tenantId:'tenant-astrea-2026',active:true}),updateTime:'seed'});
 const fetcher=async(input:RequestInfo|URL,init:RequestInit={})=>{
  const path=new URL(String(input)).pathname;
  if(path.endsWith('/documents:commit')){
   commits++;const body=JSON.parse(String(init.body||'{}')),writes=body.writes||[];
   for(const write of writes){const docPath=String(write.update?.name||write.delete||'').slice(root.length),current=docs.get(docPath),precondition=write.currentDocument;if(precondition?.exists===false&&current)return new Response(JSON.stringify({error:{status:'ALREADY_EXISTS'}}),{status:409});if(precondition?.updateTime&&current?.updateTime!==precondition.updateTime)return new Response(JSON.stringify({error:{status:'FAILED_PRECONDITION'}}),{status:409});}
   const writeResults=[];for(const write of writes){const fullPath=String(write.update?.name||write.delete||''),docPath=fullPath.slice(root.length);if(write.delete)docs.delete(docPath);else docs.set(docPath,{fields:write.update.fields,updateTime:`rev-${++revision}`});writeResults.push({updateTime:`rev-${revision}`});}
   return new Response(JSON.stringify({writeResults}),{status:200,headers:{'Content-Type':'application/json'}});
  }
  const docPath=decodeURIComponent(path.split('/documents/')[1]||''),document=docs.get(docPath);
  return document?new Response(JSON.stringify({name:root+docPath,...document}),{status:200,headers:{'Content-Type':'application/json'}}):new Response('',{status:404});
 };
 return {docs,fetcher:fetcher as typeof fetch,get commits(){return commits;}};
}

test('server-to-server persistence is idempotent and withdrawal removes participant details atomically',async()=>{
 const mock=firestoreMock(),environment=rewardsEnvironment(),event=parseSorteappRewardsEvent(withDelivery());
 const process=(current:SorteappRewardsEvent)=>processSorteappRewardsEvent({projectId:'demo',databaseId:'(default)',environment,event:current,fetcher:mock.fetcher,bearerToken:'test-only-token'});
 const first=await process(event);assert.deepEqual(first,{accepted:true,duplicate:false});const afterFirst=mock.commits;
 assert.deepEqual(await process(event),{accepted:true,duplicate:true});assert.equal(mock.commits,afterFirst);
 const entryPath=[...mock.docs.keys()].find(path=>path.startsWith('sorteos_bienestar/')&&path.includes('/participantes/'))!;
 const saved=decodeFields(mock.docs.get(entryPath)!.fields);assert.equal(saved.participant.name,'Participante de prueba');assert.equal(saved.consent.accepted,true);
 assert.equal(saved.delivery.address.municipality,'Astrea');assert.equal(saved.delivery.location.latitude,9.4981);assert.equal(saved.delivery.consent.purpose,'reward_delivery');
 assert.ok([...mock.docs.keys()].every(path=>!path.startsWith('votantes_rasos/')&&!path.startsWith('lideres/')));
 const storedDraw=decodeFields(mock.docs.get(entryPath.split('/participantes/')[0])!.fields) as Draw;
 assert.ok(isDrawEntry(saved as Entry,storedDraw));
 assert.equal(deliveryPoints([saved as Entry]).length,1);
 const replayWithNewEvent=parseSorteappRewardsEvent({...created(),eventId:'event-002'});assert.deepEqual(await process(replayWithNewEvent),{accepted:true,duplicate:true});
 const deleted=parseSorteappRewardsEvent({schemaVersion:1,eventId:'event-delete-1',eventType:'draw.entry.deleted',occurredAt:new Date().toISOString(),draw:{id:'draw-001',tenantId:'tenant-astrea-2026'},entry:{id:'entry-001'}});
 assert.deepEqual(await process(deleted),{accepted:true,duplicate:false,deleted:true});
 const withdrawn=decodeFields(mock.docs.get(entryPath)!.fields);assert.equal(withdrawn.status,'withdrawn');assert.equal(withdrawn.participant,undefined);assert.equal(withdrawn.consent,undefined);
 assert.equal(isDrawEntry(withdrawn as Entry,storedDraw),false);
 assert.equal(withdrawn.delivery,undefined);assert.equal(JSON.stringify([...mock.docs.entries()]).includes('Calle ficticia'),false);
 assert.deepEqual(await process(parseSorteappRewardsEvent({...withDelivery(),eventId:'delayed-event'})),{accepted:true,duplicate:true});assert.equal(decodeFields(mock.docs.get(entryPath)!.fields).delivery,undefined);
});

test('the receiver rejects organizations outside the server-side allowlist before accessing Firestore',async()=>{
 const event=parseSorteappRewardsEvent(created()),environment=rewardsEnvironment({SORTEAPP_REWARDS_TENANT_IDS:'another-tenant'});
 await assert.rejects(processSorteappRewardsEvent({projectId:'demo',databaseId:'(default)',environment,event,fetcher:async()=>{throw new Error('Firestore should not be called');},bearerToken:'test-only-token'}),(error:any)=>error.status===403);
});

const community=()=>{
 const event=withDelivery();
 event.draw.kind='community_free'; event.consent.purpose='community_reward_draw';
 return event;
};
const results=(revision=1,entryId='entry-001')=>({
 schemaVersion:2,eventType:'draw.results.published',eventId:'results-'+revision,occurredAt:new Date(now).toISOString(),
 draw:{id:'draw-001',tenantId:'tenant-astrea-2026'},revision,status:'confirmed',
 winners:[{entryId,prizeId:'prize-1',prize:'Premio de prueba',position:1}],
});
function reception(){
 const mock=firestoreMock(),environment=rewardsEnvironment();
 const send=(input:unknown)=>processSorteappRewardsEvent({projectId:'demo',databaseId:'(default)',environment,
   event:parseSorteappRewardsEvent(input),fetcher:mock.fetcher,bearerToken:'test-only-token'});
 function state(){
  const records=[...mock.docs].filter(([key])=>key.startsWith('sorteos_bienestar/'));
  const draw=decodeFields(records.find(([key])=>!key.includes('/participantes/'))![1].fields) as Draw;
  const entries=records.filter(([key])=>key.includes('/participantes/')).map(([,doc])=>decodeFields(doc.fields) as Entry);
  return {draw,entries,roster:prizeRoster(draw,entries,[])};
 }
 return {send,state,mock};
}

test('modalidad comunitaria con consentimiento propio y sin pagos ni cambio de modalidad',async()=>{
 const {send,state}=reception();
 await send(community());
 const {draw,entries}=state();
 assert.equal(draw.kind,'community_free');
 assert.ok(isDrawEntry(entries[0],draw));
 for(const edit of [(x:any)=>x.draw.paid=true,(x:any)=>x.draw.entryPrice=2,(x:any)=>x.consent.purpose='employee_reward_draw',
   (x:any)=>x.draw.kind='paid',(x:any)=>x.draw.kind='employee_wellbeing_free']){
   const event=community();edit(event);assert.throws(()=>parseSorteappRewardsEvent(event));
 }
 await assert.rejects(send({...created(),eventId:'wrong-kind'}),/modalidad/);
});

test('resultado estricto con premios únicos, sin datos personales y sin anulaciones ambiguas',()=>{
 for(const edit of [(x:any)=>x.winners[0].phone='test',(x:any)=>x.winners.push(x.winners[0]),(x:any)=>x.revision=0,
  (x:any)=>x.revision=1.5,(x:any)=>x.revision='1',(x:any)=>x.status='cancelled',(x:any)=>x.status='preliminar',
  (x:any)=>x.draw.tenantId='../otra',(x:any)=>x.winners[0].position=0,(x:any)=>x.winners=[],(x:any)=>x.schemaVersion=1]){
   const event=results();edit(event);assert.throws(()=>parseSorteappRewardsEvent(event));
 }
});

test('resultado anticipado, reenvíos, alta tardía, sustitución, retiro y anulación',async()=>{
 const {send,state}=reception();
 await send(results());
 assert.equal(isFreeDraw(state().draw),false);
 assert.ok((await send(results())).duplicate);
 assert.ok((await send({...results(),eventId:'same-version'})).duplicate);
 await assert.rejects(send({...results(1,'otra'),eventId:'conflict'}),/revisión/);
 await send(community());
 const initial=state();
 assert.equal(initial.roster.winners,1);
 assert.equal(initial.roster.members[0].point?.color,'#d99a00');
 assert.equal(initial.draw.results?.winners[0].entryKey,initial.entries[0].id);
 assert.ok(!JSON.stringify(initial.draw.results).includes('entry-001'));
 await send(results(3,'otra'));
 await send(results(2));
 assert.equal(state().draw.results?.revision,3);
 assert.equal(state().roster.winners,0);
 assert.equal(state().roster.unmatched.length,1);
 const late=community();late.eventId='late';late.entry.id='otra';delete late.entry.delivery;
 await send(late);
 const current=state();
 assert.equal(current.roster.winners,1);
 assert.equal(current.roster.members[0].point,undefined);
 assert.equal(current.roster.members[0].prizes.length,1);
 const prize=initial.draw.results!.winners[0];
 assert.throws(()=>confirmableAward(current.draw,initial.entries[0],initial.draw,prize,false),/cambió/);
 await send({schemaVersion:1,eventType:'draw.entry.deleted',eventId:'retirar',occurredAt:new Date(now).toISOString(),draw:results().draw,entry:{id:'otra'}});
 assert.equal(state().roster.winners,0);
 assert.equal(state().roster.unmatched.length,1);
 await send({...results(4),status:'cancelled',winners:[]});
 assert.equal(state().roster.unmatched.length,0);
 assert.equal(state().roster.pending,0);
});

test('entrega por unidad, sin duplicados y comprobante conservado si cambia el resultado',async()=>{
 const {send,state}=reception();
 const event=results();
 event.winners.push({...event.winners[0],position:2,prizeId:'otro-premio'});
 await Promise.all([send(community()),send(event)]);
 const {draw,entries,roster}=state();
 assert.equal(roster.winners,1);
 assert.equal(roster.pending,2);
 const prize=draw.results!.winners[0],entry=entries[0];
 assert.equal(confirmableAward(draw,entry,draw,prize,false),prize);
 assert.throws(()=>confirmableAward(draw,entry,draw,prize,true),/Ya hay/);
 assert.throws(()=>confirmableAward(draw,{...entry,status:'withdrawn'},draw,prize,false));
 assert.throws(()=>confirmableAward(draw,{...entry,tenantId:'otra'},draw,prize,false));
 const receipt={...prize,tenantId:draw.tenantId,drawId:draw.id,deliveredAt:{toDate:()=>new Date()},recordedBy:'demo',revision:1};
 const partial=prizeRoster(draw,entries,[receipt]);
 assert.equal(partial.completed,1);assert.equal(partial.pending,1);
 assert.ok(matchesPrizeFilter(partial.members[0],'pending'));
 assert.ok(matchesPrizeFilter(partial.members[0],'delivered'));
 const complete=prizeRoster(draw,entries,[receipt,{...receipt,...draw.results!.winners[1]}]);
 assert.equal(complete.members[0].point?.color,'#059669');
 await send(results(2,'nueva'));
 const late=community();late.eventId='new';late.entry.id='nueva';await send(late);
 const changed=prizeRoster(state().draw,state().entries,[receipt]);
 assert.equal(changed.review.length,1);
 assert.equal(changed.members[0].prizes[0].state,'review');
 assert.equal(changed.completed,0);
 assert.equal(changed.pending,0);
});

test('el retiro anticipado prevalece sobre el alta y los resultados respetan la organización',async()=>{
 const {send,state}=reception();
 await send({schemaVersion:1,eventType:'draw.entry.deleted',eventId:'retiro',occurredAt:new Date(now).toISOString(),draw:results().draw,entry:{id:'entry-001'}});
 await send(community());
 assert.equal(state().entries[0].status,'withdrawn');
 await assert.rejects(send({...results(),draw:{...results().draw,tenantId:'otra'}}),/habilitada/);
});

function pendingServer(events:unknown[],verified=true){
 const mock=firestoreMock(),environment=rewardsEnvironment();
 let queries=0;
 const fetcher:typeof fetch=async(input,init:RequestInit={})=>{
   const url=new URL(String(input));
   if(url.host==='identitytoolkit.googleapis.com')
     return Response.json({users:[{email:'expcal@expcal.net',emailVerified:verified}]});
   if(url.host==='sorteapp-plataforma-rifas.vercel.app'){
     queries++;
     const {tenant,time,nonce}=JSON.parse(String(init.body));
     assert.equal(tenant,'tenant-astrea-2026');
     const expected=createHmac('sha256',environment.secret).update(JSON.stringify(['pending-v1',tenant,time,nonce])).digest('hex');
     const headers=new Headers(init.headers);
     assert.equal(headers.get('x-sorteapp-signature'),expected);
     assert.equal(headers.has('authorization'),false);
     assert.equal(init.redirect,'error');
     return Response.json({events,more:false});
   }
   assert.equal(url.host,'firestore.googleapis.com');
   assert.equal(new Headers(init.headers).get('authorization'),'Bearer sample-identity');
   return mock.fetcher(input,init);
 };
 const options={auth:'Bearer sample-identity',apiKey:'test',projectId:'demo',databaseId:'(default)',environment,fetcher};
 return {mock,options,get queries(){return queries;}};
}

test('cola automática y webhook comparten el recibo, sin duplicar fichas o reactivar retiros',async()=>{
 const sample=withDelivery();
 const {mock,options}=pendingServer([sample]);
 const sync=()=>checkSorteappQueue({...options,view:'reconcile'});
 const send=(raw:unknown)=>processSorteappRewardsEvent({...options,event:parseSorteappRewardsEvent(raw),bearerToken:'sample-identity'});
 assert.deepEqual(await sync(),{recovered:1,duplicates:0,rejected:0,errors:0,more:false});
 assert.equal((await send(sample)).duplicate,true);
 assert.deepEqual(await sync(),{recovered:0,duplicates:1,rejected:0,errors:0,more:false});
 assert.equal(mock.commits,1);
 await send({schemaVersion:1,eventId:'withdraw-queue',eventType:'draw.entry.deleted',occurredAt:sample.occurredAt,draw:{id:sample.draw.id,tenantId:sample.draw.tenantId},entry:{id:sample.entry.id}});
 await sync();
 const path=[...mock.docs.keys()].find(key=>key.includes('/participantes/'))!;
 const entry=decodeFields(mock.docs.get(path)!.fields);
 assert.equal(entry.status,'withdrawn');assert.equal(entry.participant,undefined);
});

test('la cola valida cada inscripción comunitaria y excluye otra organización o autorización',async()=>{
 const sample=created();
 const community={...sample,draw:{...sample.draw,kind:'community_free'},consent:{...sample.consent,purpose:'community_reward_draw'}};
 const {options,mock}=pendingServer([{}, {...sample,draw:{...sample.draw,tenantId:'otra'}},{...community,consent:sample.consent},community]);
 const diagnostic=await checkSorteappQueue({...options,view:'pending',tenant:sample.draw.tenantId});
 assert.ok('entries' in diagnostic && diagnostic.entries.length===1);
 assert.equal(mock.commits,0);
 const counts=await checkSorteappQueue({...options,view:'reconcile'});
 assert.deepEqual(counts,{recovered:1,duplicates:0,rejected:3,errors:0,more:false});
 assert.equal(mock.commits,1);
});

test('la recuperación exige administración verificada y organización habilitada y activa',async()=>{
 const unauth=pendingServer([created()],false);
 await assert.rejects(checkSorteappQueue({...unauth.options,view:'reconcile'}),(e:any)=>e.status===403);
 assert.equal(unauth.queries,0);
 const active=pendingServer([created()]);
 await assert.rejects(checkSorteappQueue({...active.options,view:'pending',tenant:'otra'}),(e:any)=>e.status===403);
 active.mock.docs.clear();
 const report=await checkSorteappQueue({...active.options,view:'reconcile'});
 assert.ok('errors' in report&&report.errors===1);
 assert.equal(active.queries,0);
 assert.equal(active.mock.commits,0);
});

test('un fallo de escritura conserva la vista con GPS sin duplicar, reactivar ni entregar',async()=>{
 const sample=withDelivery();
 const {options}=pendingServer([sample,sample]);
 const fetcher:typeof fetch=async(input,init)=>String(input).endsWith(':commit')
   ? Response.json({error:{status:'RESOURCE_EXHAUSTED',message:'Daily document write operations'}},{status:429})
   :options.fetcher(input,init);
 const result=await checkSorteappQueue({...options,view:'reconcile',fetcher});
 assert.ok('waiting' in result && result.waiting?.length===2);
 assert.equal(result.issue,'Cuota diaria de escrituras agotada');
 const {draw,entry}=result.waiting[0];
 const visible=entriesWithPending(draw,[],result.waiting);
 assert.equal(visible.length,1);
 assert.equal(prizeRoster(draw,visible,[]).located,1);
 draw.results={status:'confirmed',revision:1,occurredAt:sample.occurredAt,winners:[
   {entryKey:entry.id,prizeKey:'prize1',position:1,prize:'Premio'}]};
 assert.equal(prizeRoster(draw,visible,[]).winners,0);
 const stored={...entry,awaitingStorage:false};
 const after=entriesWithPending(draw,[stored],result.waiting);
 assert.equal(after.length,1);assert.equal(prizeRoster(draw,after,[]).winners,1);
 const withdrawn=entriesWithPending(draw,[{...stored,status:'withdrawn'}],result.waiting);
 assert.equal(prizeRoster(draw,withdrawn,[]).members.length,0);
 assert.equal(entriesWithPending({...draw,tenantId:'otra'},[],result.waiting).length,0);
});

test('un sorteo continuado admite avisos sin perder el formulario, respeta retiros y bloquea un resultado externo',async()=>{
 const mock=firestoreMock(),environment=rewardsEnvironment(),example=created();
 const send=(body:unknown)=>processSorteappRewardsEvent({projectId:'demo',databaseId:'(default)',environment,
   event:parseSorteappRewardsEvent(body),fetcher:mock.fetcher,bearerToken:'test-only-token'});
 await send(example);
 const key=[...mock.docs.keys()].find(k=>k.startsWith('sorteos_bienestar/')&&!k.includes('participantes'))!;
 const read=()=>decodeFields(mock.docs.get(key)!.fields);
 const update=(fields:object)=>mock.docs.set(key,{fields:encodeFields({...read(),...fields}),updateTime:'updated'});
 update({source:'astrea',sorteappKind:example.draw.kind,kind:'community_free',state:'open',publicSlug:'plancha',registered:1});
 const next={...example,eventId:'event-002',entry:{...example.entry,id:'entry-002',phone:'3000000009'}};
 await send(next);
 assert.equal(read().registered,2);assert.equal(read().publicSlug,'plancha');assert.equal(read().source,'astrea');
 const duplicate=await send({...next,eventId:'event-003',entry:{...next.entry,id:'entry-003'}});
 assert.equal(duplicate.duplicate,true);assert.equal(read().registered,2);
 const draw={id:example.draw.id,tenantId:example.draw.tenantId};
 await assert.rejects(send({schemaVersion:2,eventId:'result-003',eventType:'draw.results.published',occurredAt:example.occurredAt,
   draw,revision:1,status:'confirmed',winners:[{entryId:next.entry.id,prizeId:'a1',prize:example.draw.prize,position:1}]}),/Astrea/);
 update({state:'closed'});
 await assert.rejects(send({...next,eventId:'event-004',entry:{...next.entry,id:'entry-004'}}),/cerradas/);
 await send({schemaVersion:1,eventId:'delete-002',eventType:'draw.entry.deleted',occurredAt:example.occurredAt,draw,entry:{id:next.entry.id}});
 assert.equal(read().registered,1);assert.equal(read().state,'closed');
 assert.equal([...mock.docs.keys()].some(k=>k.includes('/celulares/')),false);
});
