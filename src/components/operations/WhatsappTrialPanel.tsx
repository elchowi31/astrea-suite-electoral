import React,{useEffect,useRef,useState} from 'react';
import {doc,getDocFromServer,onSnapshot} from 'firebase/firestore';
import {dailyQuotaMessage,dailyWriteLimit} from '../../lib/whatsappQuota';
import {db} from '../../lib/firebase';
import type {ResourceRequest} from '../../lib/operations';
import {changeRequest} from '../../lib/operationsStore';
import {requestReference} from '../../lib/requestReference';
import {testPhrase,testChatUrl,type WhatsappVerification} from '../../lib/whatsappVerification';
import {validTrialRequest,trialResources,type TrialProgress} from '../../lib/whatsappRequests';
import {useOperations} from './OperationsContext';
import {useWhatsappConnection} from './WhatsappConnectionContext';
import {WhatsappQr} from './WhatsappQr';
import {button,secondary} from './OperationsUI';

export function WhatsappTrialPanel({run,trial}:{run:WhatsappVerification;trial:TrialProgress}){
 const {user,tenant,readOnly}=useOperations();
 const {running,connected,config,stop,verify,busy}=useWhatsappConnection();
 const [docs,setDocs]=useState<Record<string,ResourceRequest>>({});
 const [pending,setPending]=useState(false),[error,setError]=useState('');
 const anchor=useRef<HTMLDivElement>(null);
 const uid=user?.uid,tenantId=tenant.tenantId,{eventId,leaderId}=config;
 const ids=trial.requests.map(r=>r.id).join('|');
 useEffect(()=>{
  setDocs({});setError('');
  if(!uid||!ids||readOnly)return;
  let active=true;
  const failed=()=>{if(active)setError('Revise la conexión. No se pudo verificar la lectura en Firestore.');};
  const off=ids.split('|').map(id=>onSnapshot(doc(db,'solicitudes_recursos',id),{includeMetadataChanges:true},s=>{
   if(!active)return;
   const record=s.data() as ResourceRequest|undefined;
   if(s.metadata.fromCache||s.metadata.hasPendingWrites||!record||record.id!==id||record.leaderId!==leaderId||!validTrialRequest(record,uid,tenantId,eventId,run.id)){
    setDocs(old=>{const next={...old};delete next[id];return next;});return;
   }
   setDocs(old=>({...old,[id]:record}));
  },failed));
  return()=>{active=false;off.forEach(stopListening=>stopListening());};
 },[uid,ids,readOnly,run.id,tenantId,eventId,leaderId]);
 const visible=connected&&running;
 const resuming=run.phrase==='RETOMAR';
 useEffect(()=>{
  if(!visible)return;
  const frame=requestAnimationFrame(()=>anchor.current?.scrollIntoView({block:'nearest',behavior:'instant'}));
  return()=>cancelAnimationFrame(frame);
 },[visible,trial.phase]);
 if(!user||user.role!=='AdminGlobal'||readOnly)return null;
 const rows=trial.requests;
 const verified=rows.length===3&&trialResources.every(name=>rows.some(r=>r.resource===name&&docs[r.id]?.resource===name));
 const canApprove=verified&&rows.some(r=>docs[r.id].status==='Pendiente');
 const canReject=verified&&rows.some(r=>['Pendiente','Aprobada'].includes(docs[r.id].status));
 const complete=verified&&rows.every(r=>docs[r.id].status==='Rechazada'&&r.delivered.includes('Rechazada'));
 const change=async(status:'Aprobada'|'Rechazada')=>{
  if(!verified||!visible||pending)return;
  setPending(true);setError('');
  try{
   const targets=rows.map(r=>docs[r.id]).filter(d=>d.status==='Pendiente'||status==='Rechazada'&&d.status==='Aprobada');
   const results=await Promise.allSettled(targets.map(async d=>{
    try{await changeRequest(d,status,user);}
    catch(error){
     // A transaction can commit before its confirmation read was throttled.
     const snap=await getDocFromServer(doc(db,'solicitudes_recursos',d.id));
     const fresh=snap.data() as ResourceRequest|undefined;
     if(!fresh||snap.metadata.hasPendingWrites||snap.metadata.fromCache||fresh.id!==d.id||fresh.leaderId!==leaderId||
       !validTrialRequest(fresh,user.uid,tenantId,eventId,run.id)||fresh.status!==status||
       fresh.whatsappUpdates?.join('|')!==[...(d.whatsappUpdates||[]),status].join('|'))throw error;
    }
   }));
   if(results.some(x=>x.status==='rejected'&&dailyWriteLimit(x.reason)))setError(dailyQuotaMessage);
   else if(results.some(x=>x.status==='rejected'))setError('Algún registro cambió o no se pudo verificar. Revise los estados antes de reintentar.');
  }finally{setPending(false);}
 };
 return <section aria-label="Validación de solicitudes de WhatsApp" className="min-w-0 space-y-3 rounded-xl border border-teal-700 bg-teal-950/20 p-3 text-sm">
  <h3 className="font-semibold">PRUEBA · Transporte, comida y publicidad · {tenant.name}</h3>
  <div ref={anchor} className="space-y-2" aria-live="polite">
   {visible&&trial.phase==='waiting'&&resuming&&<div className="space-y-2">
    <h4 className="font-semibold text-teal-200">Retomar desde el mismo chat</h4>
    <p>En el segundo celular, mantenga pulsado el primer mensaje que usted envió para iniciar la prueba, «{testPhrase(run.id)}». Elija Responder y envíe <strong>RETOMAR</strong>.</p>
    <p>La cita permite comprobar que es el chat original. Se conservarán las tres referencias y el valor de $0.</p>
   </div>}
   {visible&&!resuming&&trial.phase==='waiting'&&<div className="grid items-center gap-3 sm:grid-cols-[1fr_192px]">
    <div className="space-y-2"><h4 className="font-semibold text-teal-200">Ahora use el segundo celular</h4>
     <p>Escanee con la cámara normal y pulse Enviar. O escriba al número terminado en {config.phone.replace(/\D/g,'').slice(-4)}.</p>
     <strong className="block select-all text-xl text-teal-200">{run.phrase}</strong>
     <p>Revise el resumen de las tres solicitudes en WhatsApp y responda CONFIRMAR.</p></div>
    <WhatsappQr value={testChatUrl(config.phone,run.id,true)} chat/>
   </div>}
   {trial.phase==='review'&&<p>Resumen preparado. En el mismo chat responda CONFIRMAR para registrar las tres solicitudes de $0 o CANCELAR para salir.</p>}
   {trial.phase==='saved'&&<>
    <p className="font-medium text-teal-200">{verified?'Firestore confirmó los tres registros en vivo.':'Verificando los registros en Firestore…'}</p>
    {rows.map(r=><article key={r.id} className="rounded-lg border border-slate-700 p-2">
     <p className="font-semibold">{r.resource} · {docs[r.id]?.status||'Verificando'} · $0</p>
     <p className="break-all text-xs">{requestReference(r.id)}</p>
     <p className="text-xs">{r.sent.map(status=>status+(r.previous?.includes(status)?' previa':r.delivered.includes(status)?' entregada':' enviada')).join(' · ')||'Preparando confirmación'}</p>
    </article>)}
    {visible&&verified&&<div className="flex flex-wrap gap-2">
     {canApprove&&<button type="button" className={button} disabled={pending} onClick={()=>void change('Aprobada')}>Aprobar solicitudes de prueba</button>}
     {canReject&&<button type="button" className={secondary} disabled={pending} onClick={()=>void change('Rechazada')}>Cerrar prueba como rechazada</button>}
    </div>}
   </>}
   {complete?<p className="text-emerald-300">Prueba cerrada. WhatsApp confirmó la entrega de los tres avisos de cierre.</p>:<p className="text-xs">Solo para validación. Una unidad por recurso, sin gastos, reservas ni entregas. Mantenga la pestaña abierta hasta recibir los avisos.</p>}
  </div>
  {error&&<p role="alert">{error}</p>}
  {running?<button type="button" className={secondary} onClick={stop}>Detener prueba</button>:(resuming||rows.length>0)&&!complete?null:<button type="button" className={secondary} disabled={busy} onClick={()=>void verify(true)}>Repetir prueba de solicitudes</button>}
 </section>;
}
