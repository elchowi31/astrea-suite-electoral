import {test} from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {initAuthCreds} from '@whiskeysockets/baileys';
import {runWhatsappPilot} from '../src/server/whatsappPilot';
import {whatsappVersion} from '../src/server/whatsappPairing';
import {validatePilotConfig} from '../src/server/whatsappPilotCore';
import {verifyWhatsappTurn} from '../src/server/whatsappVerification';
import {testPhrase,verifiedTest} from '../src/lib/whatsappVerification';
import {runWhatsappTab} from '../src/lib/whatsappTabConnection';
import {encodeFields} from '../src/server/requestAgent';

const session={id:'a'.repeat(32),key:'b'.repeat(64),resumeId:'d'.repeat(32)};
const id='wa-test-'+session.resumeId, text=testPhrase(id), uid='operator', tenantId='tenant',messageId='f'.repeat(64);
const config={tenantId,phone:'573001234567',eventId:'event',leaderId:'leader',municipality:'Astrea',verificationId:id};
const input={base:'https://firestore.test/documents',uid,tenantId,token:'synthetic',id,messageId,text};
const reply='Respuesta del asistente.',updatedAt=new Date().toISOString();
const draft={id,ownerUid:uid,tenantId,revision:1,status:'draft',requestId:'',updatedAt,messages:[{role:'user',text},{role:'assistant',text:reply}]};
const receipt={ownerUid:uid,tenantId,revision:1,messageId,createdAt:updatedAt};
test('version lookup uses only supported tuples and a fallback on lookup failure',async()=>{
 const fallback=await whatsappVersion(false,async()=>{throw Error('offline');});
 assert.ok(fallback[2]>1043857760);
 assert.deepEqual(await whatsappVersion(true,async()=>({isLatest:true,version:[2,3000,1060000000]})),[2,3000,1060000000]);
 assert.deepEqual(await whatsappVersion(false,async()=>({isLatest:true,version:[5,8,-10]})),fallback);
});
test('verification scopes the draft and requires its own receipt and reply',async()=>{
 assert.equal(validatePilotConfig(config).verificationId,id);
 assert.throws(()=>validatePilotConfig({...config,verificationId:'../bad'}));
 assert.ok(verifiedTest(draft,receipt,input));
 for(const modified of [{tenantId:'foreign'},{ownerUid:'other'},{status:'submitted'},{requestId:'unexpected'},{messages:[]}]){
  assert.ok(!verifiedTest({...draft,...modified},receipt,input));
 }
 for(const modified of [{tenantId:'foreign'},{ownerUid:'other'},{revision:2},{messageId:'other'},{createdAt:'wrong'}]){
  assert.ok(!verifiedTest(draft,{...receipt,...modified},input));
 }
 await assert.rejects(verifyWhatsappTurn({...input,text:'confirmar'}),/frase/);
});
test('kit HTTP client submits one scoped message to production, then checks both documents independently',async()=>{
 let posts=0,reads=0,mismatch=false;
 const fetcher:typeof fetch=async(url,init)=>{
  assert.equal((init?.headers as any).Authorization,'Bearer synthetic');
  assert.equal(init?.redirect,'error');
  if(init?.method==='POST'){
   posts++;
   assert.equal(String(url),'https://astrea-suite-electoral.vercel.app/api/agent/turn');
   assert.deepEqual(JSON.parse(String(init.body)),{tenantId,conversationId:id,messageId,action:'message',revision:0,text});
   return Response.json({success:true,verified:true,conversation:draft,reply});
  }
  reads++;
  const path=input.base+'/usuarios/'+uid+'/agent_conversations/'+id;
  assert.ok(String(url)===path||String(url)===path+'/receipts/'+messageId);
  const fields=encodeFields(String(url)===path?draft:{...receipt,tenantId:mismatch?'other':tenantId});
  return Response.json({fields});
 };
 const result=await verifyWhatsappTurn({...input,fetcher});
 assert.equal(posts,1);assert.equal(reads,2);assert.ok(result.reply.endsWith(reply));
 mismatch=true;
 await assert.rejects(verifyWhatsappTurn({...input,fetcher}),/recibo/);
});
test('405 before QR refreshes once and the isolated stream only replies to the matching private chat',async()=>{
 const creds=initAuthCreds(),events:any[]=[],versions:boolean[]=[],sent:string[]=[],received:string[]=[];
 const state={version:1,startedAt:Date.now()-4000,creds,keys:{},conversations:{},inbox:[],handled:[]};
 const res=Object.assign(new EventEmitter(),{destroyed:false,writableEnded:false,statusCode:0,setHeader(){},flushHeaders(){},
  write(line:string){const e=JSON.parse(line);events.push(e);if(e.step==='delivered')queueMicrotask(()=>res.emit('close'));},end(){this.writableEnded=true;}});
 const jid='1234567890@lid';
 const msg=(value:string,chat=jid,fromMe=false)=>({key:{id:'message-'+value,remoteJid:chat,fromMe},messageTimestamp:Math.floor(Date.now()/1000),message:{conversation:value}});
 let opened=0;
 await runWhatsappPilot({projectId:'test',databaseId:'test',token:'synthetic',uid,config,session,res:res as any,checkActive:async()=>{}},{
  segmentMs:2000,
  version:async refresh=>{versions.push(!!refresh);return [2,3000,1060000000];},
  makeSocket:((opts:any)=>{
   const ev=new EventEmitter();
   const n=++opened;
   queueMicrotask(()=>{
    if(n===1){ev.emit('connection.update',{connection:'close',lastDisconnect:{error:{output:{statusCode:405}}}});return;}
    ev.emit('connection.update',{connection:'open'});
    ev.emit('messages.upsert',{type:'notify',messages:[msg('confirmar'),msg(text,'1234@g.us'),msg(text,jid,true),msg(text),msg(text,'2222222222@lid')]});
   });
   return {ev,end(){},user:{id:config.phone+'@s.whatsapp.net'},sendMessage:async(to:string,data:any,send:any)=>{
    sent.push(to);assert.equal(data.text,reply);
    ev.emit('messages.update',[{key:{id:send.messageId},update:{status:3}}]);
    return {key:{id:send.messageId},message:{conversation:reply}};
   }};
  }) as any,
  loadSession:(async()=>({state,auth:{creds,keys:{}},save:async()=>{},flush:async()=>{},wasHandled:async()=>false,markHandled:async()=>{}})) as any,
  lease:(()=>({acquire:async()=>{},release:async()=>{}})) as any,
  createDiagnostics:(()=>({record:async()=>{},flush:async()=>{}})) as any,
  intake:async()=>assert.fail('normal intake must remain disabled'),
  verify:async event=>{received.push(event.text);return {reply};}
 });
 assert.equal(opened,2);assert.deepEqual(versions,[false,true]);
 assert.deepEqual(received,[text]);assert.deepEqual(sent,[jid]);
 assert.deepEqual(events.filter(e=>e.type==='verification').map(e=>e.step),['received','stored','sent','delivered']);
});
test('completed verification never renews the receiver',async()=>{
 let attempts=0;
 await runWhatsappTab({body:{},signal:new AbortController().signal,onEvent:()=>{},
  request:async()=>{attempts++;return new Response('{"type":"complete"}\n',{headers:{'Content-Type':'application/x-ndjson'}});},
  wait:async()=>assert.fail('must not resume')});
 assert.equal(attempts,1);
});
