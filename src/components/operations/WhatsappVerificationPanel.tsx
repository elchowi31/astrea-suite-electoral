import React,{useEffect,useRef,useState} from 'react';
import {doc,onSnapshot} from 'firebase/firestore';
import {db} from '../../lib/firebase';
import {testChatUrl,verifiedTest} from '../../lib/whatsappVerification';
import {WhatsappQr} from './WhatsappQr';
import {useOperations} from './OperationsContext';
import {useWhatsappConnection} from './WhatsappConnectionContext';
import {approvedTrial,type ApprovedTrial} from '../../lib/whatsappRequests';
import {requestReference} from '../../lib/requestReference';
import {WhatsappTrialPanel} from './WhatsappTrialPanel';
import {secondary} from './OperationsUI';

function ResumeApprovedTrial(){
 const {user,tenant,readOnly,whatsappTrials=[]}=useOperations();
 const {config,verify,busy,running}=useWhatsappConnection();
 if(readOnly||user?.role!=='AdminGlobal'||running||busy)return null;
 const eligible:ApprovedTrial[]=[];
 const groups=new Map<string,typeof whatsappTrials>();
 for(const item of whatsappTrials){
  if(!item.whatsappTestId)continue;
  const list=groups.get(item.whatsappTestId)??[];
  list.push(item);groups.set(item.whatsappTestId,list);
 }
 for(const group of groups.values()){
  const batch=approvedTrial(group,user.uid,tenant.tenantId,config.eventId,config.leaderId);
  if(batch)eligible.push(batch);
 }
 if(!eligible.length)return null;
 return <section aria-label="Recuperación de pruebas" className="space-y-2 rounded-xl border border-teal-700 p-3 text-sm">
  <h3 className="font-semibold">Pruebas aprobadas sin cerrar</h3>
  <p>Retome las tres solicitudes de $0. Al vincular WhatsApp podrá verificar el chat antes de enviar el aviso de cierre.</p>
  {eligible.map(batch=><div key={batch.id} className="space-y-1">
   {batch.ids.map(id=><p key={id} className="break-all text-xs">{requestReference(id)}</p>)}
   <button type="button" className={secondary} onClick={()=>void verify(true,batch)}>Retomar avisos de prueba</button>
  </div>)}
 </section>;
}
export function WhatsappVerificationPanel(){
 const {user,tenant,readOnly}=useOperations();
 const {verify,verification:run,trial,connected,running,busy,config,stop}=useWhatsappConnection();
 const [snapshot,setSnapshot]=useState<{id:string;reply:string;time:string}|null>(null);
 const [warning,setWarning]=useState('');
 const {id,messageId,step}=run||{};
 const prompt=useRef<HTMLDivElement>(null);
 const showChat=!!(run&&running&&connected&&!step);
 const chatUrl=showChat&&id?testChatUrl(config.phone,id):'';
 useEffect(()=>{
  if(!showChat&&!step)return;
  const frame=requestAnimationFrame(()=>prompt.current?.scrollIntoView({block:'nearest',behavior:'instant'}));
  return()=>cancelAnimationFrame(frame);
 },[showChat,step]);
 const uid=user?.uid,tenantId=tenant.tenantId;
 useEffect(()=>{
  setSnapshot(null);setWarning('');
  if(readOnly||!uid||user?.role!=='AdminGlobal'||!id||!messageId)return;
  const ref=doc(db,'usuarios',uid,'agent_conversations',id);
  const expected={uid,tenantId,id,messageId};
  let draft:Record<string,any>|undefined,receipt:Record<string,any>|undefined;
  let active=true;
  const fail=()=>{if(active)setWarning('No se pudo verificar el borrador en directo. Revise la conexión.');};
  const watch=(path:typeof ref,kind:'draft'|'receipt')=>onSnapshot(path,{includeMetadataChanges:true},s=>{
   if(!active||s.metadata.fromCache||s.metadata.hasPendingWrites)return;
   if(kind==='draft')draft=s.data();else receipt=s.data();
   if(!draft||!receipt)return;
   if(!verifiedTest(draft,receipt,expected)){fail();return;}
   setSnapshot({id,reply:draft.messages[1].text,time:new Date(draft.updatedAt).toLocaleTimeString('es-CO')});
   setWarning('');
  },fail);
  const off=watch(ref,'draft'),offReceipt=watch(doc(ref,'receipts',messageId),'receipt');
  return()=>{active=false;off();offReceipt();};
 },[uid,tenantId,readOnly,user?.role,id,messageId]);
 if(readOnly||user?.role!=='AdminGlobal'||(running&&!run))return null;
 if(run&&trial)return <><WhatsappTrialPanel run={run} trial={trial}/><ResumeApprovedTrial/></>;
 const sent=step==='sent'||step==='delivered';
 return <section aria-label="Prueba de WhatsApp en Astrea" className="min-w-0 space-y-2 rounded-xl border border-teal-700/70 bg-teal-950/20 p-3 text-sm">
  <ResumeApprovedTrial/>
  <h3 className="font-semibold">Prueba de extremo a extremo · {tenant.name}</h3>
  <p>Solo se procesa la frase indicada, una vez. La prueba guarda el mensaje y la respuesta como borrador en Firestore, sin generar solicitudes. El vínculo de prueba no se reanuda automáticamente.</p>
  {!running&&<button type="button" className={secondary} disabled={busy} onClick={()=>void verify()}>Probar con otro WhatsApp</button>}
  {!running&&<button type="button" className={secondary} disabled={busy} onClick={()=>void verify(true)}>Probar las tres solicitudes</button>}
  {!running&&<p className="text-xs">Transporte, comida y publicidad. Al confirmar en el celular se crean tres registros de prueba de $0, separados de los indicadores. Los cambios de estado se envían al mismo chat.</p>}
  {run&&showChat&&<div ref={prompt} className="grid items-center gap-3 sm:grid-cols-[1fr_192px]" role="status">
   <div className="space-y-2">
    <h4 className="font-semibold text-teal-200">Ahora use el segundo celular</h4>
    <p>Escanee este QR con la cámara normal. Abra el chat del número terminado en {config.phone.replace(/\D/g,'').slice(-4)} y pulse Enviar.</p>
    <p>También puede escribir este mensaje completo en WhatsApp.</p>
    <strong className="block select-all rounded-lg bg-slate-950 p-3 text-xl tracking-wide text-teal-200">{run.phrase}</strong>
   </div>
   {chatUrl&&<WhatsappQr value={chatUrl} chat/>}
  </div>}
  {run&&step&&<div ref={prompt} aria-live="polite" className="space-y-1">
   <p>Mensaje recibido · referencia {run.id.slice(-6).toUpperCase()}</p>
   <p>{step==='received'?'Comprobando Firestore…':'Astrea verificó el borrador y su recibo en Firestore.'}</p>
   {snapshot&&snapshot.id===run.id&&<><p className="text-emerald-300">Lectura en vivo confirmada · {snapshot.time}</p><p className="break-words">{snapshot.reply}</p></>}
   <p>{step==='delivered'?'WhatsApp confirmó la entrega al segundo celular.':sent?'Respuesta enviada. Falta confirmar la entrega en el celular.':'Envío pendiente.'}</p>
  </div>}
  {warning&&<p role="alert" className="compact-alert">{warning}</p>}
  {running&&<button type="button" className={secondary} onClick={stop}>Detener prueba</button>}
  {sent&&<p className="text-xs">Cuando termine, puede retirar el dispositivo de prueba en WhatsApp → Dispositivos vinculados.</p>}
 </section>;
}
