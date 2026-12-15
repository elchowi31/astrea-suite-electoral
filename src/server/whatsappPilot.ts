import type {ServerResponse} from 'node:http';
import makeWASocket,{Browsers,DisconnectReason,generateMessageIDV2,type WASocket,type WAMessageContent,type WAVersion} from '@whiskeysockets/baileys';
import pino from 'pino';
import {createWhatsappDiagnostics,type DiagnosticStage,type DiagnosticDetails} from './whatsappDiagnostics.js';
import {PILOT_SECONDS,resolvePilotText,pilotIntake,pilotLease,type PilotConfig} from './whatsappPilotCore.js';
import {loadWhatsappSession,type TabSession} from './whatsappSessionStore.js';
import {hasPairedWhatsappIdentity,whatsappVersion} from './whatsappPairing.js';
import {verifyWhatsappTurn} from './whatsappVerification.js';
import {matchesTest,type VerificationStep} from '../lib/whatsappVerification.js';
import {AgentError} from '../lib/requestAgent.js';
import {acceptsTest,createStatusPoller,newDeliveryState,readTrackedRequest,recordAcknowledgement,registerRequest,requestTrial,resumeProof,snapshotRequests} from './whatsappRequestDelivery.js';

// Each invocation is bounded; only the user's open tab can renew it.
export async function runWhatsappPilot(options:{projectId:string;databaseId:string;token:string;uid:string;config:PilotConfig;session:TabSession;pairingMode?:'qr'|'code';res:ServerResponse;checkActive:()=>Promise<void>},dependencies:{makeSocket?:typeof makeWASocket;loadSession?:typeof loadWhatsappSession;lease?:typeof pilotLease;segmentMs?:number;createDiagnostics?:typeof createWhatsappDiagnostics;intake?:ReturnType<typeof pilotIntake>;verify?:typeof verifyWhatsappTurn;version?:typeof whatsappVersion}={}){
 const {res,config}=options;
 const base=`https://firestore.googleapis.com/v1/projects/${options.projectId}/databases/${encodeURIComponent(options.databaseId)}/documents`;
 const lease=(dependencies.lease||pilotLease)({base,token:options.token,phone:config.phone});await lease.acquire();
 let store:Awaited<ReturnType<typeof loadWhatsappSession>>;
 try{store=await (dependencies.loadSession||loadWhatsappSession)({...options,base});}catch(e){await lease.release().catch(()=>{});throw e;}
 let stopped=false,connected=false,socket:WASocket|undefined,pairRequested=false,restarts=0;
 let work=Promise.resolve(),finish!:()=>void,accepted=0,processing=false;
 let outcome:{type:string;message:string;resetSession?:boolean}={type:'renew',message:'Renovando la conexión…'};
 const ended=new Promise<void>(resolve=>{finish=resolve});
 const emit=(event:Record<string,unknown>)=>{if(!res.destroyed&&!res.writableEnded)res.write(JSON.stringify(event)+'\n');};
 const testId=config.verificationId;
 const requestTest=config.requestTestId;
 const deliveries=store.state.requests??=newDeliveryState();
 const requestOptions={...options,base};
 const progress=(step:VerificationStep)=>{
  emit({type:'verification',step,messageId:store.state.testMessageId});
  trace('heartbeat',{testStep:step,testMessageId:store.state.testMessageId});
 };
 const retryCache=new Map<string,WAMessageContent>();
 let version:WAVersion|undefined,refreshed=false,delivered=false,finishTimer:ReturnType<typeof setTimeout>|undefined;
 const stop=(type:string,message:string,resetSession=false)=>{if(stopped)return;stopped=true;connected=false;outcome={type,message,...(resetSession?{resetSession:true}:{})};finish();};
 const incomplete=(message:string)=>stop('fatal',message+(config.resumeTrialIds?' Pulse «Retomar avisos de prueba» para volver a vincular.':requestTest?' Puede repetir la prueba de solicitudes.':testId?' Pulse «Probar con otro WhatsApp» para volver a vincular.':' Pulse «Generar QR» o «Generar código» para volver a vincular.'),true);
 const failed=(error:unknown)=>stop(error instanceof AgentError&&error.status===429?'retry':'fatal',error instanceof AgentError?error.message:'Se detuvo la recepción. Revise la conexión antes de continuar.');
 const intake=dependencies.intake||pilotIntake({...options,runId:options.session.id,conversations:store.state.conversations,senderPhones:store.state.senderPhones??={},saveCursor:store.save});
 const queue=(task:()=>Promise<void>)=>{work=work.then(task).catch(failed);};
 const diagnostics=(dependencies.createDiagnostics||createWhatsappDiagnostics)({...options,base});
 let diagnosticWarning=false,pairingTraced=false,beats=0;
 const trace=(stage:DiagnosticStage,details:DiagnosticDetails={})=>{void diagnostics.record(stage,details).catch(error=>{if(error instanceof AgentError&&error.status===507){failed(error);return;}if(!diagnosticWarning){diagnosticWarning=true;emit({type:'notice',message:'No se pudo actualizar el diagnóstico de recepción. El receptor continúa activo.'});}});};
 trace('starting',{detail:testId?'Prueba aislada de WhatsApp en Astrea.':'Receptor iniciado; admite conversaciones con número o identificador privado.',queued:store.state.inbox.length,recoveredHandled:store.state.handled.length});
 res.statusCode=200;res.setHeader('Content-Type','application/x-ndjson; charset=utf-8');res.setHeader('Cache-Control','no-store, no-transform');res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('X-Accel-Buffering','no');res.flushHeaders();
 emit({type:'starting',message:hasPairedWhatsappIdentity(store.auth.creds)?'Recuperando la vinculación…':'Preparando la vinculación…'});
 const onClose=()=>{if(hasPairedWhatsappIdentity(store.auth.creds))stop('renew','La pestaña perdió la conexión.');else incomplete('La conexión se interrumpió antes de completar la vinculación.');};res.on('close',onClose);
 const deadline=setTimeout(()=>{if(hasPairedWhatsappIdentity(store.auth.creds))stop('renew','Renovando la conexión sin desvincular WhatsApp…');else incomplete('Terminó el tiempo de este intento sin completar la vinculación.');},dependencies.segmentMs||PILOT_SECONDS*1000);
 const nextId=()=>generateMessageIDV2(socket?.user?.id);
 const publishRequests=()=>{
  if(!requestTest)return;
  const requests=snapshotRequests(deliveries);
  emit({type:'requests',requests});
  trace('heartbeat',{requests});
  if(deliveries.tracks.length===3&&deliveries.tracks.every(row=>row.sent.includes('Rechazada')&&row.delivered.includes('Rechazada'))){
   clearTimeout(finishTimer);
   finishTimer=setTimeout(()=>stop('complete','Prueba cerrada. WhatsApp confirmó los tres avisos de cierre.'),2500);
  }
 };
 const poll=createStatusPoller(requestOptions,deliveries,{
  active:()=>!!socket&&connected&&!stopped,
  check:options.checkActive,save:store.save,publish:publishRequests,newId:nextId,
  send:async(jid,text,id)=>{
   const sent=await socket!.sendMessage(jid,{text},{messageId:id});
   if(sent?.key?.id!==id)throw new Error('No send confirmation');
   if(sent.message){retryCache.set(id,sent.message);if(retryCache.size>30)retryCache.delete(retryCache.keys().next().value!);}
   trace('replied',{detail:'Aviso de estado enviado al chat de origen.',reply:text,queued:store.state.inbox.length});
  }
 });
 let checking=false;
 const heartbeat=setInterval(()=>{
  emit({type:'heartbeat',connected});
  if(!connected||stopped)return;
  if(++beats%3===0)trace('heartbeat');
  if(checking)return;
  checking=true;
  queue(async()=>{
   try{
    await drain();
    if(!testId&&deliveries.tracks.length)try{await poll();}catch(e){
     if(e instanceof AgentError&&[401,403,409,507].includes(e.status))throw e;
     emit({type:'activity',message:'Se reintentará la consulta o el aviso de estado.'});
    }
   }finally{checking=false;}
  });
 },10000);
 const endTest=()=>{
  if(!testId||!store.state.testSentAt||stopped)return;
  clearTimeout(finishTimer);
  finishTimer=setTimeout(()=>stop('complete',delivered?'WhatsApp confirmó la entrega. Revise la respuesta en el segundo celular.':'Respuesta enviada. Compruebe la entrega en el segundo celular.'),delivered?2500:Math.max(0,store.state.testSentAt+45000-Date.now()));
 };
 function acknowledge(id?:string|null){
  if(id&&!stopped&&recordAcknowledgement(deliveries,id)){
   queue(async()=>{await store.save();publishRequests();});
  }
  if(!testId||!id||id!==store.state.testReplyId||stopped||delivered)return;
  delivered=true;
  if(store.state.testSentAt){progress('delivered');endTest();}
 }
 async function drain(){
  if(processing||stopped||!connected||!socket)return;processing=true;
  try{
   const blockedChats=new Set<string>();
   for(let remaining=store.state.inbox.length;remaining>0&&!stopped&&connected;remaining--){
    const item=store.state.inbox[0];
    if(!item)break;
    if(blockedChats.has(item.senderKey||item.phone)){store.state.inbox.push(store.state.inbox.shift()!);continue;}
    const processingStartedAt=Date.now();
    // Fresh intake checks access itself. Prepared replies still recheck revocation.
    if(testId||requestTest||item.result||item.unsupportedReply)await options.checkActive();
    if(await store.wasHandled(item.messageId)){store.state.inbox.shift();await store.save();continue;}
    if(!item.result){
     if(testId){
      if(item.messageId!==store.state.testMessageId||!matchesTest(item.text,testId))throw new AgentError('El mensaje no corresponde a esta prueba.');
      item.result=await (dependencies.verify||verifyWhatsappTurn)({base,uid:options.uid,token:options.token,tenantId:config.tenantId,id:testId,messageId:item.messageId,text:item.text});
      store.state.testReplyId=generateMessageIDV2(socket.user?.id);
     }else if(requestTest){
      item.result=await requestTrial(requestOptions,deliveries,item);
     }else{
      try{item.result=item.unsupportedReply?{reply:item.unsupportedReply}:await intake(item.senderKey||item.phone,item.messageId,item.text,item.phone);}
      catch(e){if(e instanceof AgentError&&e.status===400)item.result={reply:e.message};else throw e;}
     }
     const requestId=item.result.requestId;
     const requestIds=item.result.requestIds|| (requestId?[requestId]:[]);
     for(const requestId of requestIds)if(!testId&&requestId&&requestId.startsWith('agent-'+options.uid+'-')&&!deliveries.tracks.some(r=>r.id===requestId)){
      const record=await readTrackedRequest(requestOptions,requestId);
      if(record&&record.whatsappUpdates?.[0]==='Pendiente')registerRequest(deliveries,requestId,record.resource,item.jid);
     }
     if(requestTest||requestId){
      item.outgoingId=nextId();
      for(const row of deliveries.tracks)if(row.jid===item.jid&&!row.sent.length&&(requestTest||requestIds.includes(row.id)))row.ids.Pendiente=item.outgoingId;
     }
     await store.save();
     if(requestTest)publishRequests();
     trace('prepared',{detail:'Respuesta preparada; pendiente de envío.',reply:item.result.reply,queued:store.state.inbox.length});
    }
    for(const requestId of item.result.requestIds||(item.result.requestId?[item.result.requestId]:[])){emit({type:'saved',requestId});trace('saved',{detail:'Solicitud confirmada y guardada en Firestore.',requestId});}
    if(testId){progress('stored');await options.checkActive();}
    if(stopped||!connected)break;
    try{
     const outgoingId=testId?store.state.testReplyId:item.outgoingId;
     const reply=await socket.sendMessage(item.jid,{text:item.result.reply},outgoingId?{messageId:outgoingId}:undefined);
     if(item.outgoingId&&reply?.key?.id!==item.outgoingId&&requestTest)throw new Error('No send confirmation');
     if(testId&&(!reply?.key?.id||reply.key.id!==store.state.testReplyId))throw new Error('No send confirmation');
     if(reply?.key?.id&&reply.message){
      retryCache.set(reply.key.id,reply.message);
      if(retryCache.size>30)retryCache.delete(retryCache.keys().next().value!);
     }
    }
    catch(error){if(error instanceof AgentError&&error.status===507)throw error;trace('pending_reply',{detail:'WhatsApp no confirmó el envío; se reintentará.',queued:store.state.inbox.length});emit({type:'notice',message:'Una respuesta sigue pendiente de entrega. Se reintentará al recuperar la conexión.'});blockedChats.add(item.senderKey||item.phone);store.state.inbox.push(store.state.inbox.shift()!);await store.save();continue;}
    const replySentAt=Date.now();
    if(item.outgoingId&&deliveries.tracks.some(row=>row.ids.Pendiente===item.outgoingId&&!row.sent.length)){
     for(const row of deliveries.tracks)if(row.ids.Pendiente===item.outgoingId&&!row.sent.length)row.sent.push('Pendiente');
     await store.save();publishRequests();
    }
    if(testId)store.state.testSentAt=replySentAt;
    await store.markHandled(item.messageId);
    store.state.inbox.shift();await store.save();
    if(testId){progress('sent');if(delivered)progress('delivered');endTest();}
    trace('replied',{detail:'Respuesta enviada a WhatsApp. La lectura en el teléfono aún no está confirmada.',reply:item.result.reply,senderHint:item.phone?item.phone.slice(-4):'',conversationHint:(item.senderKey||item.phone).slice(-12),queued:store.state.inbox.length,processingMs:replySentAt-processingStartedAt,...(item.receivedAt?{responseMs:Math.max(0,replySentAt-item.receivedAt)}:{})});
    emit({type:'activity',message:config.resumeTrialIds?'Se retomaron las tres solicitudes. Esperando el cierre.':requestTest&&deliveries.phase==='saved'?'Tres solicitudes guardadas. Esperando cambios de estado.':item.result.requestId?'Solicitud creada y respuesta de cierre enviada con su número de requisición.':'Mensaje recibido y respuesta enviada.'});
   }
  }finally{processing=false;}
 }
 function connect(){
  if(stopped)return;connected=false;
  socket=(dependencies.makeSocket||makeWASocket)({auth:store.auth,...(version?{version}:{}),browser:Browsers.macOS('Desktop'),
   getMessage:async key=>retryCache.get(key.id||''),logger:pino({level:'silent'}) as any,markOnlineOnConnect:false,
   syncFullHistory:false,shouldSyncHistoryMessage:()=>false,connectTimeoutMs:25000,defaultQueryTimeoutMs:15000});
  const current=socket;
  current.ev.on('messages.update',updates=>{for(const {key,update} of updates)if((update.status??0)>=3)acknowledge(key.id);});
  current.ev.on('message-receipt.update',updates=>{for(const {key,receipt} of updates)if(receipt.receiptTimestamp||receipt.readTimestamp)acknowledge(key.id);});
  current.ev.on('creds.update',update=>{if(stopped||current!==socket)return;Object.assign(store.auth.creds,update);void store.save().catch(failed);});
  current.ev.on('connection.update',update=>{
   if(stopped||current!==socket)return;
   // requestPairingCode mutates creds.me before sending. Calling it on the
   // early 'connecting' event can race the registration handshake and make
   // Baileys attempt a login with an identity that is not paired yet.
   if(update.qr&&!hasPairedWhatsappIdentity(store.auth.creds)){
    if(options.pairingMode==='qr'){
     if(!pairingTraced){pairingTraced=true;trace('pairing',{detail:'QR actualizado; esperando el escaneo desde el teléfono receptor.'});}
     emit({type:'qr',qr:update.qr,message:'Escanee el QR desde Dispositivos vinculados de WhatsApp.'});
    }else if(!pairRequested){
     pairRequested=true;
     void current.requestPairingCode(config.phone).then(code=>{if(!stopped&&current===socket){trace('pairing',{detail:'Código generado; esperando confirmación desde el teléfono receptor.'});emit({type:'pairing',code,message:'Ingrese el código desde Dispositivos vinculados de WhatsApp.'});}}).catch(()=>incomplete('No se pudo generar el código de WhatsApp.'));
    }
   }
   if(update.isNewLogin&&hasPairedWhatsappIdentity(store.auth.creds)){
    trace('paired',{detail:'WhatsApp confirmó la vinculación; iniciando la recepción.'});emit({type:'paired',message:'Vinculación confirmada por WhatsApp. Iniciando la recepción…'});
   }
   if(update.connection==='open'){
    const phone=current.user?.id?.split('@')[0].split(':')[0];
    if(phone!==config.phone){stop('fatal','La cuenta vinculada no coincide con el número indicado.',true);return;}
    connected=true;trace('connected',{detail:requestTest?'Prueba de solicitudes y avisos de estado.':testId?'Esperando únicamente la frase de prueba.':'Vinculación activa; esperando mensajes privados nuevos.'});emit({type:'connected',message:requestTest?'WhatsApp conectado · prueba de solicitudes':testId?'WhatsApp conectado · prueba activa':'WhatsApp conectado · recepción activa'});
    if(requestTest)publishRequests();
    if(testId&&store.state.testSentAt){progress('sent');endTest();}else queue(drain);
   }
   if(update.connection==='close'){
    connected=false;const code=(update.lastDisconnect?.error as any)?.output?.statusCode;
    if(code===405&&!refreshed&&!pairRequested&&!store.auth.creds.me){
     refreshed=true;
     emit({type:'starting',message:'Actualizando la conexión con WhatsApp…'});
     queue(async()=>{
      version=await (dependencies.version||whatsappVersion)(true);
      if(stopped||current!==socket)return;
      socket=undefined;current.end(undefined);connect();
     });
    }else if(!hasPairedWhatsappIdentity(store.auth.creds)){
     incomplete(code===DisconnectReason.timedOut?'Venció el intento de vinculación (408) sin confirmación del teléfono.':`WhatsApp no completó la vinculación${Number.isInteger(code)?` (código ${code})`:''}.`);
    }else if(code===DisconnectReason.restartRequired&&restarts++===0){
     // The signed pairing credentials must be durable before opening a login socket.
     queue(async()=>{await store.flush();if(!stopped&&current===socket){socket=undefined;current.end(undefined);connect();}});
    }else if([DisconnectReason.loggedOut,DisconnectReason.badSession,DisconnectReason.connectionReplaced].includes(code))stop('fatal',`WhatsApp cerró o reemplazó la sesión (código ${code}). Pulse «Iniciar / reanudar recepción» para vincular de nuevo.`,true);
    else stop('retry',`WhatsApp interrumpió la conexión${Number.isInteger(code)?` (código ${code})`:''}. Se reintentará automáticamente.`);
   }
  });
  current.ev.on('messages.upsert',event=>{
   // Append includes offline messages from the renewal gap. Only this tab's time range is accepted.
   if(!['notify','append'].includes(event.type)||stopped||current!==socket)return;
   for(const message of event.messages){
    if(message.key.fromMe||!message.key.id)continue;
    const jid=message.key.remoteJid||'';
    if(!jid.endsWith('@s.whatsapp.net')&&!jid.endsWith('@lid'))continue;
    const receivedAt=Date.now();
    queue(async()=>{
     if(testId&&(store.state.testMessageId||stopped||!connected))return;
     const result=await resolvePilotText(message,store.state.startedAt,testId||requestTest?undefined:current.signalRepository?.lidMapping?.getPNForLID?.bind(current.signalRepository.lidMapping));
     const incoming=result.incoming;
     if(requestTest){
      if(!connected||stopped||!incoming||incoming.unsupportedReply)return;
      if(config.resumeTrialIds){
       if(deliveries.phase!=='waiting')return;
       if(!resumeProof(config,options.uid,incoming)){
        if(/^retomar[.!]?$/i.test(incoming.text))emit({type:'activity',message:'No coincidió la cita. En el segundo celular responda RETOMAR al primer mensaje que usted envió con la frase Astrea y las cuatro cifras.'});
        return;
       }
      }else if(!acceptsTest(deliveries,incoming,requestTest))return;
     }
     if(testId&&(!incoming||incoming.unsupportedReply||!matchesTest(incoming.text,testId))){
      if(incoming&&/^(prueba\s+)?astrea\s*$/i.test(incoming.text)){
       emit({type:'activity',message:'Faltan las cuatro cifras. Envíe la frase completa que aparece junto al QR.'});
      }
      return;
     }
     if(!incoming){
      const reasons={before_session:'El mensaje es anterior al inicio de esta recepción. Envíe uno nuevo.',invalid_timestamp:'La fecha del mensaje no es válida.',unsupported_content:'No se recibió contenido de usuario compatible. Envíe una frase de texto.',unresolved_sender:'WhatsApp no entregó un identificador válido de conversación privada.',own_or_missing_id:'Mensaje propio o sin identificador.',not_private:'Solo se atienden conversaciones privadas.'};
      // System and history packets are not messages from the user; do not flood the trace.
      if(result.reason==='unresolved_sender'||(result.reason==='unsupported_content'&&message.message)||result.reason==='invalid_timestamp'||result.reason==='before_session')trace('ignored',{detail:reasons[result.reason]});
      return;
     }
     if(++accepted>150){stop('renew','Renovando la conexión para continuar procesando mensajes.');return;}
     if(store.state.inbox.some(i=>i.messageId===incoming.messageId)||await store.wasHandled(incoming.messageId)){trace('duplicate',{detail:'Mensaje ya recibido; no se vuelve a registrar.'});return;}
     if(store.state.inbox.length>=100)throw new AgentError('Hay demasiados mensajes pendientes. Revise las solicitudes antes de reanudar.',429);
     if(testId)store.state.testMessageId=incoming.messageId;
     store.state.inbox.push({...incoming,receivedAt});await store.save();
     if(testId)progress('received');
     trace('received',{detail:incoming.phone?'Mensaje privado recibido y conservado para procesar.':'Mensaje recibido mediante identificador privado; no requiere compartir el número.',text:incoming.text,senderHint:incoming.phone?incoming.phone.slice(-4):'',conversationHint:incoming.senderKey.slice(-12),queued:store.state.inbox.length});
     emit({type:'activity',message:'Mensaje de WhatsApp recibido. Preparando respuesta.'});await drain();
    });
   }
  });
 }
 try{
  // requestPairingCode sets creds.me before pair-success. Never restore that
  // partial identity as a login after a broken stream, timeout or manual resume.
  if(store.auth.creds.me&&!hasPairedWhatsappIdentity(store.auth.creds))incomplete('El intento anterior quedó incompleto y su código ya no se puede reanudar.');
  else{
   if(!dependencies.makeSocket||dependencies.version)version=await (dependencies.version||whatsappVersion)();
   connect();
  }
  await ended;
 }
 finally{
  stopped=true;connected=false;clearTimeout(deadline);clearTimeout(finishTimer);clearInterval(heartbeat);res.off('close',onClose);
  // Close the transport without logout; the tab's next invocation restores authentication.
  socket?.end(undefined);
  try{
   await Promise.race([work.then(()=>store.flush()),new Promise<never>((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Drain timeout')),25000);timer.unref();})]);
  }catch(error){
   // Keep the actionable persistence error; do not hide it behind a generic shutdown message.
   if(error instanceof AgentError)outcome={...outcome,type:error.status===429?'retry':'fatal',message:error.message};
   else if(outcome.type!=='fatal')outcome={type:'fatal',message:'El guardado de la sesión no terminó a tiempo. Los guardados anteriores se conservan; intente reanudar la recepción.'};
  }
  trace('stopped',{detail:outcome.message,queued:store.state.inbox.length,...(testId&&outcome.type==='complete'?{testComplete:true}:{})});await diagnostics.flush();
  await lease.release().catch(()=>{});
  // Rotate only after writes and lease release complete.
  emit(outcome);if(!res.writableEnded&&!res.destroyed)res.end();
 }
}


