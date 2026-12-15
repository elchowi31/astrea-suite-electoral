import {AgentError} from '../src/lib/requestAgent';
import {createCipheriv,randomBytes} from 'node:crypto';
import {BufferJSON} from '@whiskeysockets/baileys';
import {dailyWriteLimit,dailyQuotaMessage} from '../src/lib/whatsappQuota';
import {pilotLease} from '../src/server/whatsappPilotCore';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {initAuthCreds} from '@whiskeysockets/baileys';
import {sealSession,openSession,loadWhatsappSession,validateTabSession,type SessionState} from '../src/server/whatsappSessionStore';
import {runWhatsappTab} from '../src/lib/whatsappTabConnection';
import {runWhatsappPilot} from '../src/server/whatsappPilot';

const config={phone:'573001234567',tenantId:'tenant',leaderId:'leader',eventId:'event',municipality:'Astrea'};
const session={id:'a'.repeat(32),key:'b'.repeat(64),resumeId:'c'.repeat(32)};
function state():SessionState{return {version:1,startedAt:Date.now(),creds:initAuthCreds(),keys:{test:Buffer.from('private-key')},conversations:{phone:'conversation-2'},inbox:[],handled:[]};}
test('encrypted session restores binary keys and rejects tampering, wrong owner and wrong key',()=>{
 const initial=state();const sealed=sealSession(initial,session.key,'operator:scope');
 assert.ok(!sealed.includes('private-key'));assert.ok(!sealed.includes('conversation-2'));
 const restored=openSession(sealed,session.key,'operator:scope');assert.deepEqual(restored.keys.test,initial.keys.test);assert.deepEqual(restored.creds.noiseKey,initial.creds.noiseKey);
 assert.notEqual(sealed,sealSession(initial,session.key,'operator:scope'));
 assert.throws(()=>openSession(sealed,'c'.repeat(64),'operator:scope'));
 assert.throws(()=>openSession(sealed,session.key,'another:scope'));
 const changed=Buffer.from(sealed,'base64');changed[20]^=1;assert.throws(()=>openSession(changed.toString('base64'),session.key,'operator:scope'));
 assert.throws(()=>validateTabSession({id:'../other',key:session.key}));
});
test('compact WhatsApp snapshots keep the original format readable, encrypted and bounded',()=>{
 const original=state(),aad='scope';
 original.conversations.contact='logistics'.repeat(1200);
 const plain=Buffer.from(JSON.stringify(original,BufferJSON.replacer));
 const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',Buffer.from(session.key,'hex'),iv);
 cipher.setAAD(Buffer.from(aad));
 const previous=Buffer.concat([iv,cipher.update(plain),cipher.final(),cipher.getAuthTag()]).toString('base64');
 const compact=sealSession(original,session.key,aad);
 assert.ok(compact.length<previous.length/2);
 for(const blob of [previous,compact]){
  const restored=openSession(blob,session.key,aad);
  assert.equal(restored.conversations.contact,original.conversations.contact);
  assert.deepEqual(restored.creds.noiseKey,original.creds.noiseKey);
  assert.ok(!blob.includes('logistics'));
  assert.throws(()=>openSession(blob,session.key,'other scope'));
 }
 original.conversations.contact='a'.repeat(650001);
 assert.throws(()=>sealSession(original,session.key,aad),/capacidad/);
});
test('daily write exhaustion stops before pairing, with no retry storm or raw provider details',async()=>{
 const detail="Quota exceeded for quota metric 'Free daily write units per project (free tier database)' for consumer 'synthetic'.";
 assert.ok(dailyWriteLimit(new Error(detail)));
 assert.ok(!dailyWriteLimit('Quota exceeded for requests per second.'));
 assert.ok(!dailyWriteLimit('Free daily read units per project'));
 let attempts=0;
 const fetcher:typeof fetch=async(url,init)=>{
  if(init?.method!=='POST')return new Response('{}',{status:404});
  attempts++;
  return Response.json({error:{message:detail}},{status:429});
 };
 const args={fetcher,token:'synthetic',base:'https://firestore.test/documents',phone:config.phone,uid:'admin',session,config};
 const daily=(err:any)=>err.status===507&&err.message===dailyQuotaMessage&&!err.message.includes('synthetic');
 await assert.rejects(pilotLease(args).acquire(),daily);
 await assert.rejects(loadWhatsappSession(args),daily);
 assert.equal(attempts,2);
 let connections=0;const events:any[]=[];
 await runWhatsappTab({body:{},signal:new AbortController().signal,request:async()=>{
  connections++;return Response.json({error:dailyQuotaMessage},{status:507});
 },onEvent:e=>events.push(e),wait:async()=>{throw Error('unexpected retry');}});
 assert.equal(connections,1);assert.equal(events.at(-1).type,'fatal');assert.equal(events.at(-1).message,dailyQuotaMessage);
});
test('Firestore checkpoint survives a new invocation, serializes writes and refuses stale overwrites',async()=>{
 let doc:any=null,revision=0,fail=false;const writes:string[]=[];
 const fetcher:typeof fetch=async(url,init)=>{
  if(init?.method!=='POST')return new Response(JSON.stringify(doc||{}),{status:doc?200:404});
  const write=JSON.parse(String(init.body)).writes[0],guard=write.currentDocument;
  if(fail)return new Response('{}',{status:503});
  if((guard.exists===false&&doc)||(guard.updateTime&&guard.updateTime!==doc?.updateTime))return new Response('{}',{status:409});
  writes.push(String(init.body));doc={fields:write.update.fields,updateTime:String(++revision)};return new Response(JSON.stringify({writeResults:[{updateTime:doc.updateTime}]}));
 };
 const options={base:'https://firestore.test/documents',uid:'admin',token:'test',config,session,fetcher};
 const first=await loadWhatsappSession(options);
 assert.ok(doc.fields.expiresAt.timestampValue,'retention uses a Firestore timestamp');
 await first.auth.keys.set({'pre-key':{'1':{private:Buffer.from('secret'),public:Buffer.from('pub')}}});
 first.state.conversations.contact='new-draft';first.state.inbox.push({phone:'573009999999',jid:'573009999999@s.whatsapp.net',messageId:'in-1',text:'confirmar'});await first.save();
 first.state.startedAt=1000;await first.save();
 const beforeRenewal=writes.length,previousExpiry=Date.parse(doc.fields.expiresAt.timestampValue);
 const second=await loadWhatsappSession(options);assert.equal(writes.length,beforeRenewal+1);assert.ok(Date.parse(doc.fields.expiresAt.timestampValue)>=previousExpiry);assert.equal(second.state.inbox[0].messageId,'in-1');assert.equal(second.state.conversations.contact,'new-draft');assert.deepEqual((await second.auth.keys.get('pre-key',['1']))['1'].private,Buffer.from('secret'));
 assert.equal(second.state.startedAt,1000,'automatic renewals retain the admitted time range');
 assert.ok(writes.every(w=>!w.includes('secret')&&!w.includes('new-draft')&&!w.includes(session.key)));
 await second.auth.keys.set({'pre-key':{'1':null}});assert.equal((await second.auth.keys.get('pre-key',['1']))['1'],undefined);
 await assert.rejects(first.save(),/conservar/);
 await assert.rejects(loadWhatsappSession({...options,config:{...config,tenantId:'other'}}),/ámbito/);
 const resumed=await loadWhatsappSession({...options,session:{...session,resumeId:'d'.repeat(32)}});
 assert.ok(resumed.state.startedAt>1000,'explicit resume excludes messages from the paused interval');
 assert.equal(resumed.state.inbox[0].messageId,'in-1','already accepted work remains pending');
 fail=true;await assert.rejects(resumed.save(),/conservar/);
});
test('durable receipts prevent replay beyond 1000 messages without growing the session cache',async()=>{
 const records=new Map<string,any>();let revision=0;
 const root='projects/test/databases/test/documents';
 const fetcher:typeof fetch=async(url,init)=>{
  if(init?.method!=='POST'){
   const path=new URL(String(url)).pathname.replace('/v1/','');const value=records.get(path);
   return new Response(JSON.stringify(value||{}),{status:value?200:404});
  }
  const write=JSON.parse(String(init.body)).writes[0],previous=records.get(write.update.name),guard=write.currentDocument;
  if((guard.exists===false&&previous)||(guard.updateTime&&guard.updateTime!==previous?.updateTime))return new Response('{}',{status:409});
  const record={fields:write.update.fields,updateTime:String(++revision)};records.set(write.update.name,record);
  return new Response(JSON.stringify({writeResults:[{updateTime:record.updateTime}]}));
 };
 const options={base:`https://firestore.test/v1/${root}`,uid:'admin',token:'test',config,session,fetcher};
 const first=await loadWhatsappSession(options);
 for(let i=0;i<1002;i++)await first.markHandled(`message-${i}`);
 assert.equal(first.state.handled.length,500);assert.ok(!first.state.handled.includes('message-0'));
 await first.save();const second=await loadWhatsappSession(options);
 assert.equal(await second.wasHandled('message-0'),true);assert.equal(await second.wasHandled('message-1001'),true);
 assert.equal(await second.wasHandled('not-received'),false);
 await second.markHandled('message-0');await second.save();
 assert.equal(records.size,1003,'one session and one durable receipt per message');
});
const response=(events:unknown[])=>new Response(events.map(e=>JSON.stringify(e)+'\n').join(''),{headers:{'Content-Type':'application/x-ndjson'}});
test('pairing waits for the registration QR event and does not race the initial handshake',async()=>{
 const persisted=state();persisted.creds.registered=false;
 const events:any[]=[];let requests=0,requestsAtConnecting=-1;
 const ev=new EventEmitter();
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(line:string){const event=JSON.parse(line);events.push(event);if(event.type==='pairing')queueMicrotask(()=>res.emit('close'));},end(){this.writableEnded=true;}});
 const socket={ev,end(){},requestPairingCode:async()=>{requests++;return 'TEST1234';}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{createDiagnostics:(()=>({record:async()=>{},flush:async()=>{}})) as any,segmentMs:1000,
  makeSocket:(()=>{queueMicrotask(()=>{ev.emit('connection.update',{connection:'connecting'});requestsAtConnecting=requests;ev.emit('connection.update',{qr:'synthetic-registration-challenge'});ev.emit('connection.update',{qr:'repeated-challenge'});});return socket;}) as any,
  loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{},flush:async()=>{}})) as any,
  lease:(()=>({owner:'test',acquire:async()=>{},release:async()=>{}})) as any});
 assert.equal(requestsAtConnecting,0,'connecting happens before registration has finished');
 assert.equal(requests,1);assert.equal(events.filter(e=>e.type==='pairing').length,1);
});
test('tab renews with fresh authorized requests and unchanged session; stop prevents another request',async()=>{
 const abort=new AbortController();const bodies:unknown[]=[];const events:string[]=[];let calls=0;
 await runWhatsappTab({body:{config,session},signal:abort.signal,request:async init=>{calls++;bodies.push(JSON.parse(String(init.body)));return response([{type:'connected'},{type:'renew'}]);},onEvent:e=>{events.push(e.type);if(calls===3&&e.type==='connected')abort.abort();},wait:async()=>{}});
 assert.equal(calls,3);assert.deepEqual(bodies[0],bodies[2]);assert.equal(events.filter(e=>e==='connected').length,3);
});
test('tab backs off for exclusive lease, retries broken streams and stops on permission revocation',async()=>{
 const delays:number[]=[];const events:string[]=[];let calls=0;
 await runWhatsappTab({body:{},signal:new AbortController().signal,request:async()=>{calls++;if(calls===1)return new Response('{}',{status:409});if(calls===2)throw Error('connection lost');return new Response(JSON.stringify({error:'Acceso revocado'}),{status:403});},onEvent:e=>events.push(e.type),wait:async ms=>{delays.push(ms);}});
 assert.deepEqual(delays,[2000,4000]);assert.equal(calls,3);assert.equal(events.at(-1),'fatal');
});
test('rotation closes socket without logout and signals renewal only after checkpoint and exclusive lease release',async()=>{
 const order:string[]=[];const events:any[]=[];const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(line:string){const event=JSON.parse(line);events.push(event);order.push(event.type);},end(){this.writableEnded=true;}});
 const persisted=state();persisted.creds.me={id:config.phone+':1@s.whatsapp.net'};persisted.creds.account={accountSignature:Buffer.from('signed'),deviceSignature:Buffer.from('signed')};persisted.inbox=[{phone:'573009999999',jid:'573009999999@s.whatsapp.net',messageId:'pending',text:'confirmar',result:{reply:'Guardado',requestId:'request-1'}}];
 let logouts=0,sends=0;const ev=new EventEmitter();
 const socket={ev,user:{id:config.phone+'@s.whatsapp.net'},end(){order.push('socket-end');},logout:async()=>{logouts++;},sendMessage:async()=>{sends++;}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{segmentMs:25,makeSocket:(()=>{queueMicrotask(()=>ev.emit('connection.update',{connection:'open'}));return socket;}) as any,loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{order.push('save');},markHandled:async(id:string)=>{persisted.handled.push(id);},wasHandled:async(id:string)=>persisted.handled.includes(id),flush:async()=>{order.push('flush');}})) as any,lease:(()=>({owner:'lease',acquire:async()=>{},release:async()=>{order.push('release');}})) as any});
 assert.equal(logouts,0);assert.equal(sends,1);assert.equal(persisted.inbox.length,0);assert.ok(persisted.handled.includes('pending'));assert.ok(order.indexOf('renew')>order.indexOf('flush'));assert.ok(order.indexOf('renew')>order.indexOf('release'));assert.equal(events.at(-1).type,'renew');
});
for(const mappingAvailable of [true,false])test(`a private LID message with mapping=${mappingAvailable} is answered and receipted once`,async()=>{
 const persisted=state();persisted.creds.me={id:config.phone+':1@s.whatsapp.net'};persisted.creds.account={accountSignature:Buffer.from('signed'),deviceSignature:Buffer.from('signed')};persisted.startedAt=Date.now()-5000;
 const ev=new EventEmitter(),events:any[]=[],activity:string[]=[],intakes:string[]=[],sent:any[]=[];
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(line:string){events.push(JSON.parse(line));},end(){this.writableEnded=true;}});
 const socket={ev,user:{id:config.phone+'@s.whatsapp.net'},signalRepository:{lidMapping:{getPNForLID:async()=>mappingAvailable?'573009999999@s.whatsapp.net':null}},end(){},sendMessage:async(jid:string,message:any)=>{sent.push({jid,...message});}};
 const msg={key:{id:'new-lid-message',remoteJid:'11122233344455@lid'},messageTimestamp:Math.floor(Date.now()/1000),message:{ephemeralMessage:{message:{conversation:'Necesito 3 almuerzos'}}}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{segmentMs:80,
  makeSocket:(()=>{queueMicrotask(()=>{ev.emit('connection.update',{connection:'open'});ev.emit('messages.upsert',{type:'notify',messages:[msg,msg]});});return socket;}) as any,
  loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{},flush:async()=>{},wasHandled:async(id:string)=>persisted.handled.includes(id),markHandled:async(id:string)=>{persisted.handled.push(id);}})) as any,
  lease:(()=>({acquire:async()=>{},release:async()=>{}})) as any,
  createDiagnostics:(()=>({record:async(stage:string)=>{activity.push(stage);},flush:async()=>{}})) as any,
  intake:async(senderKey,_id,text,phone)=>{assert.match(senderKey,/^lid:[a-f0-9]{64}$/);assert.equal(phone,mappingAvailable?'573009999999':'');intakes.push(text);return {reply:'Indique la descripción de la necesidad.',requestId:''};}
 });
 assert.deepEqual(intakes,['Necesito 3 almuerzos']);assert.equal(sent.length,1);assert.equal(sent[0].jid,'11122233344455@lid');assert.equal(persisted.handled.length,1);assert.equal(persisted.inbox.length,0);
 assert.ok(activity.includes('received'));assert.ok(activity.includes('prepared'));assert.ok(activity.includes('replied'));assert.ok(activity.includes('duplicate'));assert.ok(!activity.includes('saved'),'a question is not yet a submitted request');
});



test('an undeliverable reply preserves its chat order and does not block another sender',async()=>{
 const persisted=state();persisted.creds.me={id:config.phone+':1@s.whatsapp.net'};persisted.creds.account={accountSignature:Buffer.from('signed'),deviceSignature:Buffer.from('signed')};
 const item=(id:string,phone:string)=>({messageId:id,phone,senderKey:phone,jid:phone+'@s.whatsapp.net',text:'detalle',receivedAt:Date.now()-1000,result:{reply:id}});
 persisted.inbox=[item('blocked-first','573000000001'),item('other-chat','573000000002'),item('blocked-second','573000000001')];
 const ev=new EventEmitter(),sent:string[]=[],traces:any[]=[];
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(){},end(){this.writableEnded=true;}});
 const socket={ev,user:{id:config.phone+'@s.whatsapp.net'},end(){},sendMessage:async(jid:string,message:any)=>{if(jid.startsWith('573000000001'))throw Error('temporary delivery failure');sent.push(message.text);}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{segmentMs:80,
  makeSocket:(()=>{queueMicrotask(()=>ev.emit('connection.update',{connection:'open'}));return socket;}) as any,
  loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{},flush:async()=>{},wasHandled:async(id:string)=>persisted.handled.includes(id),markHandled:async(id:string)=>{persisted.handled.push(id);}})) as any,
  lease:(()=>({acquire:async()=>{},release:async()=>{}})) as any,
  createDiagnostics:(()=>({record:async(stage:string,details:any)=>{traces.push({stage,...details});},flush:async()=>{}})) as any
 });
 assert.deepEqual(sent,['other-chat']);assert.deepEqual(persisted.inbox.map(i=>i.messageId),['blocked-first','blocked-second']);
 assert.deepEqual(persisted.handled,['other-chat']);
 const reply=traces.find(row=>row.stage==='replied');assert.ok(reply.responseMs>=1000);assert.ok(reply.processingMs>=0);
});
test('unsupported media gets a text response without entering the resource form',async()=>{
 const persisted=state();persisted.startedAt=Date.now()-3000;persisted.creds.me={id:config.phone+':1@s.whatsapp.net'};persisted.creds.account={accountSignature:Buffer.from('signed'),deviceSignature:Buffer.from('signed')};
 const ev=new EventEmitter(),sent:string[]=[];let intakeCalls=0;
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(){},end(){this.writableEnded=true;}});
 const socket={ev,user:{id:config.phone+'@s.whatsapp.net'},end(){},sendMessage:async(_jid:string,message:any)=>{sent.push(message.text);}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{segmentMs:80,
  makeSocket:(()=>{queueMicrotask(()=>{ev.emit('connection.update',{connection:'open'});ev.emit('messages.upsert',{type:'notify',messages:[{key:{id:'audio-message',remoteJid:'573000000001@s.whatsapp.net'},messageTimestamp:Math.floor(Date.now()/1000),message:{audioMessage:{}}}]});});return socket;}) as any,
  loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{},flush:async()=>{},wasHandled:async(id:string)=>persisted.handled.includes(id),markHandled:async(id:string)=>{persisted.handled.push(id);}})) as any,
  lease:(()=>({acquire:async()=>{},release:async()=>{}})) as any,
  createDiagnostics:(()=>({record:async()=>{},flush:async()=>{}})) as any,
  intake:async()=>{intakeCalls++;return {reply:'wrong form',requestId:''};}
 });
 assert.equal(intakeCalls,0);assert.equal(sent.length,1);assert.match(sent[0],/mensajes de texto/);assert.equal(persisted.handled.length,1);
});

function checkpointFixture(){
 let record:any=null,revision=0,posts=0;
 let fault:''|'lost-response'|'transient'|'forbidden'|'missing-version'='';
 const fetcher:typeof fetch=async(_url,init)=>{
  if(init?.method!=='POST')return new Response(JSON.stringify(record||{}),{status:record?200:404});
  posts++;
  if(fault==='forbidden')return new Response('{}',{status:403});
  if(fault==='transient'){fault='';return new Response('{}',{status:503});}
  const write=JSON.parse(String(init.body)).writes[0],guard=write.currentDocument;
  if((guard.exists===false&&record)||(guard.updateTime&&guard.updateTime!==record?.updateTime))return new Response('{}',{status:409});
  record={fields:write.update.fields,updateTime:String(++revision)};
  if(fault==='lost-response'){fault='';throw new TypeError('Simulated lost response after commit');}
  if(fault==='missing-version'){fault='';return new Response('{}');}
  return new Response(JSON.stringify({writeResults:[{updateTime:record.updateTime}]}));
 };
 return {fetcher,options:{base:'https://firestore.test/documents',uid:'admin',token:'test',config,session,fetcher},setFault(value:typeof fault){fault=value;},get posts(){return posts;},get record(){return record;}};
}
for(const fault of ['lost-response','missing-version','transient'] as const)test('session checkpoint recovers '+fault+' and restores keys on renewal',async()=>{
 const fixture=checkpointFixture(),store=await loadWhatsappSession(fixture.options);
 fixture.setFault(fault);
 await store.auth.keys.set({'pre-key':{'recover':{private:Buffer.from('recoverable-key'),public:Buffer.from('public-recovery-key')}}});
 await store.flush();
 store.state.conversations.contact='retained-draft';await store.save();await store.flush();
 const beforeRenewal=fixture.posts;assert.equal(beforeRenewal,fault==='transient'?4:3,'uncertain successful commits must not be rewritten');
 const restored=await loadWhatsappSession(fixture.options);assert.equal(fixture.posts,beforeRenewal+1,'renewal refreshes retention once');
 assert.deepEqual((await restored.auth.keys.get('pre-key',['recover'])).recover.private,Buffer.from('recoverable-key'));
 assert.equal(restored.state.conversations.contact,'retained-draft');
});
test('permission failures stay visible, queued callers do not flood writes, and a later authorized save is possible',async()=>{
 const fixture=checkpointFixture(),store=await loadWhatsappSession(fixture.options);
 fixture.setFault('forbidden');
 const before=fixture.posts;
 const pending=Array.from({length:20},(_,i)=>{store.state.conversations['contact-'+i]='draft-'+i;return store.save();});
 const results=await Promise.allSettled(pending);
 assert.ok(results.every(r=>r.status==='rejected'));
 assert.equal(fixture.posts,before+1,'do not retry denied access for each queued notification');
 await assert.rejects(store.flush(),/HTTP 403/);
 fixture.setFault('');await store.save();await store.flush();
 const restored=await loadWhatsappSession(fixture.options);
 assert.equal(Object.keys(restored.state.conversations).length,20);
 assert.equal(restored.state.conversations['contact-19'],'draft-19');
});
test('a second Firestore 429 delays the same encrypted checkpoint without losing the connection',async()=>{
 const fixture=checkpointFixture(),attempts:string[]=[];
 const store=await loadWhatsappSession({...fixture.options,fetcher:async(url,init)=>{
  if(init?.method==='POST'&&attempts.length<2){
   attempts.push(String(init.body));
   return new Response('{}',{status:429});
  }
  if(init?.method==='POST'&&attempts.length===2)attempts.push(String(init.body));
  return fixture.fetcher(url,init);
 }});
 assert.deepEqual(attempts,[attempts[0],attempts[0],attempts[0]]);
 await store.flush();
 assert.equal(fixture.posts,1);
});
test('rapid key changes coalesce into a checkpoint with all values and no plaintext secrets',async()=>{
 const fixture=checkpointFixture(),store=await loadWhatsappSession(fixture.options),before=fixture.posts;
 await Promise.all(Array.from({length:40},(_,i)=>store.auth.keys.set({'pre-key':{[String(i)]:{private:Buffer.from('secret-'+i),public:Buffer.from('public-'+i)}}})));
 await store.flush();
 assert.equal(fixture.posts,before+1);
 const restored=await loadWhatsappSession(fixture.options);
 const keys=await restored.auth.keys.get('pre-key',Array.from({length:40},(_,i)=>String(i)));
 assert.equal(Object.keys(keys).length,40);assert.deepEqual(keys['39'].private,Buffer.from('secret-39'));
 assert.ok(!JSON.stringify(fixture.record).includes('secret-'));
 assert.ok(!JSON.stringify(fixture.record).includes(session.key));
});
test('lost acknowledgements never adopt a different writer checkpoint',async()=>{
 const fixture=checkpointFixture(),first=await loadWhatsappSession(fixture.options),second=await loadWhatsappSession(fixture.options);
 second.state.conversations.owner='newer';await second.save();
 first.state.conversations.owner='stale';
 await assert.rejects(first.save(),/otra conexión/);await assert.rejects(first.flush(),/otra conexión/);
 assert.equal((await loadWhatsappSession(fixture.options)).state.conversations.owner,'newer');
});
test('shutdown preserves the actual persistence error and ignores late credential events',async()=>{
 const persisted=state(),events:any[]=[];let saveCalls=0;
 const ev=new EventEmitter();
 const problem=new AgentError('No se pudo conservar la vinculación: Firestore rechazó el acceso (HTTP 403).',403);
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},write(line:string){events.push(JSON.parse(line));},end(){this.writableEnded=true;}});
 const socket={ev,end(){ev.emit('creds.update',{registrationId:999});}};
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'test',uid:'admin',config,session,res:res as any,checkActive:async()=>{}},{segmentMs:1000,
  makeSocket:(()=>{queueMicrotask(()=>ev.emit('creds.update',{registrationId:123}));return socket;}) as any,
  loadSession:(async()=>({state:persisted,auth:{creds:persisted.creds,keys:{}},save:async()=>{saveCalls++;throw problem;},flush:async()=>{throw problem;}})) as any,
  lease:(()=>({acquire:async()=>{},release:async()=>{}})) as any,
  createDiagnostics:(()=>({record:async()=>{},flush:async()=>{}})) as any
 });
 assert.equal(saveCalls,1);assert.equal(persisted.creds.registrationId,123);
 assert.equal(events.at(-1).type,'fatal');assert.match(events.at(-1).message,/HTTP 403/);
 assert.doesNotMatch(events.at(-1).message,/finalizar el guardado/);
});

test('expired encrypted checkpoints are rejected before recovery even while TTL deletion is pending',async()=>{
 const fetcher:typeof fetch=async()=>new Response(JSON.stringify({fields:{expiresAt:{timestampValue:'2000-01-01T00:00:00Z'},binding:{stringValue:'irrelevant'},ciphertext:{stringValue:'irrelevant'}},updateTime:'old'}));
 await assert.rejects(()=>loadWhatsappSession({base:'https://firestore.test/documents',uid:'admin',token:'synthetic',config,session,fetcher}),(e:any)=>e.status===410);
});
