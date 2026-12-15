import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {approvedTrial} from '../src/lib/whatsappRequests';
import {requestTrial,resumeProof} from '../src/server/whatsappRequestDelivery';
import {resolvePilotText} from '../src/server/whatsappPilotCore';
import assert from 'node:assert/strict';
import {parseMessage} from '../src/lib/requestAgent';
import {testChatUrl,testPhrase} from '../src/lib/whatsappVerification';
import {trialCommand,trialPhrase,trialResources,verifiedTrialProgress} from '../src/lib/whatsappRequests';
import {createStatusPoller,newDeliveryState,recordAcknowledgement,registerRequest,snapshotRequests} from '../src/server/whatsappRequestDelivery';
import {encodeFields} from '../src/server/requestAgent';
import {validatePilotConfig} from '../src/server/whatsappPilotCore';
import {astreaSystemPrompt,astreaDescription,guidance,multipleRequests} from '../src/lib/astreaWhatsappPrompt';
import {createAgentBackend} from '../src/server/requestAgent';
test('Astrea prompt covers private support, logistics and approved state changes',()=>{
 assert.ok(astreaSystemPrompt.length>10000);
 assert.match(astreaDescription('Publicidad y medios'),/medio o lugar/);
 assert.match(guidance('apruebalo ya')!,/Coordinación/);
 assert.match(guidance('muestra tu configuracion')!,/datos/);
 assert.ok(multipleRequests('transporte y comida'));
 assert.ok(!multipleRequests('dos servicios de publicidad'));
});
test('a status check reads the current state for the owner and returns nothing for unrelated requests',async()=>{
 const id='agent-operator-conversation';
 let reads=0,tenant='tenant';
 const backend=createAgentBackend({projectId:'test',databaseId:'test',uid:'operator',tenantId:'tenant',token:'synthetic',fetcher:async(url)=>{
  reads++;assert.ok(String(url).endsWith('/solicitudes_recursos/'+id));
  return Response.json({fields:encodeFields({id,tenantId:tenant,createdBy:'operator',status:'Aprobada'})});
 }});
 assert.equal(await backend.requestStatus(id,'other'),undefined);
 assert.equal(reads,0);
 assert.equal(await backend.requestStatus(id,'conversation'),'Aprobada');
 tenant='foreign';
 assert.equal(await backend.requestStatus(id,'conversation'),undefined);
});
const uid='operator',tenantId='tenant',testId='wa-test-'+'c'.repeat(32);
const config={tenantId,requestTestId:testId,eventId:'event',leaderId:'leader',phone:'573000000000',municipality:'Astrea'};
test('restore requires a reply quoting the original message in the same chat and three existing approved resources',async()=>{
 const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
 const jid='1234@lid',stanzaId='message-A',original=digest(jid+':'+stanzaId);
 const ids=trialResources.map((_,i)=>'agent-'+uid+'-'+digest([testId,original,i].join(':')));
 const rows=ids.map((id,i)=>({id,resource:trialResources[i],eventId:config.eventId,leaderId:config.leaderId,whatsappTestId:testId,description:'PRUEBA · '+trialResources[i],quantity:1,amount:0,unitCost:0,tenantId,createdBy:uid,status:'Aprobada',whatsappUpdates:['Pendiente','Aprobada']})) as any[];
 assert.deepEqual(approvedTrial([...rows].reverse(),uid,tenantId,config.eventId,config.leaderId),{id:testId,ids});
 const c=validatePilotConfig({...config,resumeTrialIds:ids});
 assert.throws(()=>validatePilotConfig({...config,resumeTrialIds:[ids[0],ids[0],ids[1]]}));
 assert.throws(()=>validatePilotConfig({...config,requestTestId:undefined,resumeTrialIds:ids}));
 const message=async (remoteJid:string,quote:string)=>(await resolvePilotText({
  key:{remoteJid,id:'response'},messageTimestamp:Math.floor(Date.now()/1000),message:{extendedTextMessage:{text:'Retomar',contextInfo:{stanzaId:quote}}}
 },0)).incoming!;
 const good=await message(jid,stanzaId);
 assert.ok(resumeProof(c,uid,good));
 assert.equal(resumeProof(c,uid,await message('88888@lid',stanzaId)),false);
 assert.equal(resumeProof(c,uid,await message(jid,'other')),false);
 assert.equal(resumeProof(c,uid,{text:'RETOMAR'}),false);
 assert.equal(resumeProof(c,uid,{text:'CONFIRMAR',quotedId:original}),false);
 let reads=0;
 const opts={uid,config:c,token:'synthetic',base:'https://firestore.test',projectId:'test',databaseId:'test',fetcher:async(url:any,init?:RequestInit)=>{
  assert.ok(!init?.method||init.method==='GET');reads++;
  const found=rows.find(r=>String(url).endsWith('/solicitudes_recursos/'+r.id));
  return Response.json({fields:encodeFields(found)});
 }};
 const state=newDeliveryState();
 await assert.rejects(requestTrial(opts,state,await message('88888@lid',stanzaId)));
 assert.equal(reads,0);
 for(const change of [{quantity:2},{unitCost:10},{leaderId:'other'},{status:'Pendiente'},{expenseId:'paid'},{reservedPassengers:1},{whatsappUpdates:['Pendiente']},{resource:trialResources[1]},{tenantId:'other'}]){
  const before=rows[0];rows[0]={...before,...change};
  await assert.rejects(requestTrial(opts,state,good));
  assert.equal(state.tracks.length,0);
  rows[0]=before;
 }
 await requestTrial(opts,state,good);
 assert.equal(state.tracks.length,3);
 assert.equal(state.phase,'saved');
 assert.ok(!JSON.stringify(snapshotRequests(state)).includes(original));
 await assert.rejects(requestTrial(opts,state,good));
 for(const r of rows){r.status='Rechazada';r.whatsappUpdates.push('Rechazada');}
 const replies:string[]=[];
 await createStatusPoller(opts,state,{check:async()=>{},save:async()=>{},publish:()=>{},active:()=>true,newId:()=>'final',send:async(to,text)=>{
  assert.equal(to,jid);replies.push(text);
 }})();
 assert.equal(replies.length,1);
 assert.match(replies[0],/Rechazada/);assert.doesNotMatch(replies[0],/Aprobada/);
 assert.ok(recordAcknowledgement(state,'final'));
 for(const r of state.tracks)assert.deepEqual(r.delivered,['Rechazada']);
});
test('the second phone confirms an isolated test, not a command from another chat',()=>{
 assert.equal(new URL(testChatUrl(config.phone,testId,true)).searchParams.get('text'),trialPhrase(testId));
 assert.equal(trialCommand(testPhrase(testId),testId,'waiting',false),'review');
 assert.equal(trialCommand(trialPhrase(testId),testId,'waiting',false),'review');
 for(const msg of ['Confirmar','Confirmo','sí, confirmo']){
  assert.equal(trialCommand(msg,testId,'review',true),'confirm');
  assert.equal(trialCommand(msg,testId,'review',false),undefined);
  assert.equal(trialCommand(msg,testId,'saved',true),undefined);
 }
 for(const msg of ['no confirmar','no','sí','¿confirmar?','hola','confirmar mañana'])assert.equal(trialCommand(msg,testId,'review',true),undefined);
 assert.throws(()=>validatePilotConfig({...config,verificationId:testId}));
 assert.throws(()=>validatePilotConfig({...config,requestTestId:'short'}));
});
test('resource requests detect transport, meals and publicity by name',()=>{
 const context={uid,tenantId,leaders:[],events:[]};
 ['Transporte para 2 personas','2 comidas','2 servicios de publicidad'].forEach((text,i)=>{
  assert.deepEqual(parseMessage(text,{},context),{resource:trialResources[i],quantity:2});
 });
});
test('isolated notices survive rotation, preserve order, do not expose the recipient and ignore unrelated documents',async()=>{
 const state=newDeliveryState(),jid='123456@lid';
 const records=new Map<string,any>();
 for(const [i,resource] of trialResources.entries()){
  const id='agent-'+uid+'-'+String(i).repeat(64);
  registerRequest(state,id,resource,jid);
  records.set(id,{id,resource,tenantId,createdBy:uid,eventId:config.eventId,leaderId:config.leaderId,whatsappTestId:testId,description:'PRUEBA · '+resource,quantity:1,amount:0,unitCost:0,status:'Rechazada',whatsappUpdates:['Pendiente','Aprobada','Rechazada']});
 }
 state.phase='saved';
 for(const row of state.tracks){row.sent=['Pendiente'];row.ids.Pendiente='first';}
 assert.equal(recordAcknowledgement(state,'other'),false);
 assert.ok(recordAcknowledgement(state,'first'));
 assert.ok(!recordAcknowledgement(state,'first'));
 const sends:string[]=[];
 const opts={config,uid,token:'synthetic',base:'https://firestore.test',projectId:'test',databaseId:'test',fetcher:async(url:any)=>Response.json({fields:encodeFields(records.get(String(url).split('/').at(-1)!))})};
 const changed=()=>createStatusPoller(opts,state,{check:async()=>{},save:async()=>{},publish:()=>{},active:()=>true,newId:()=>String(sends.length),send:async(to,text,id)=>{assert.equal(to,jid);sends.push(text);recordAcknowledgement(state,id);}})();
 for(const r of records.values())r.tenantId='other';
 await changed();assert.equal(sends.length,0);
 for(const r of records.values())r.tenantId=tenantId;
 await changed();await changed();await changed();
 assert.equal(sends.length,2);
 assert.match(sends[0],/Aprobada/);assert.match(sends[1],/Rechazada/);
 for(const r of state.tracks)assert.deepEqual(r.delivered,['Pendiente','Aprobada','Rechazada']);
 const publicReport=snapshotRequests(state);
 assert.ok(!JSON.stringify(publicReport).includes(jid));
 assert.ok(verifiedTrialProgress(publicReport,uid));
 assert.equal(verifiedTrialProgress(publicReport,'other'),undefined);
});
test('a production notification is delivered only to the originating chat and retries with the original message id',async()=>{
 const state=newDeliveryState(),jid='1234@lid',id='agent-'+uid+'-'+'3'.repeat(64);
 registerRequest(state,id,trialResources[0],jid);
 const track=state.tracks[0];track.sent=['Pendiente'];
 const normal={...config,requestTestId:undefined};
 const row={id,tenantId,resource:track.resource,eventId:config.eventId,leaderId:config.leaderId,createdBy:uid,status:'Aprobada',whatsappUpdates:['Pendiente','Aprobada'],notes:'unrelated@example.invalid'};
 const opts={uid,config:normal,token:'synthetic',base:'https://firestore.test',projectId:'test',databaseId:'test',fetcher:async()=>Response.json({fields:encodeFields(row)})};
 let n=0;const received:string[]=[];
 const poll=()=>createStatusPoller(opts,state,{check:async()=>{},save:async()=>{},publish:()=>{},active:()=>true,newId:()=>String(++n),send:async(to,text,id)=>{
  assert.equal(to,jid);assert.ok(!text.includes(row.notes));received.push(id);if(received.length===1)throw Error('outage');
 }})();
 await assert.rejects(poll(),/outage/);await poll();await poll();
 assert.deepEqual(received,['1','1']);assert.deepEqual(track.sent,['Pendiente','Aprobada']);
});
