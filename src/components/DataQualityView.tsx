import {fileScope,saveFile} from '../lib/fileDelivery';
import {OperationMetricsPanel} from './OperationMetricsPanel';
import {usePageReport} from './PageReports';
import {operationMetricsSummary} from '../lib/operationMetrics';
import {MODULE_LABELS,type ActiveTab} from '../lib/moduleNavigation';
import React,{useMemo,useState} from 'react';
import type {GrassrootsVoter,UserProfile} from '../types';
import {inspectDataQuality,consentPatch,type ConsentChannel} from '../lib/dataQuality';
import {persistFirestoreBatch} from '../lib/firebase';
import {validateOperationalBackup,planOperationalRestore,type OperationalBackup} from '../lib/operationalBackup';
import {readOperationalBackup,restoreOperationalBackup} from '../lib/operationalRecoveryStore';
import {usePageBack} from './PageNavigation';
const button='min-h-11 rounded-lg border border-cyan-800 bg-cyan-950/60 px-4 py-2 text-sm text-cyan-100 disabled:opacity-40';
const input='min-h-11 w-full rounded-lg border border-slate-600 bg-slate-950 p-2 text-white';
export function DataQualityView({tenantId,user,voters,readOnly=false}:{key?:React.Key;tenantId:string;user:UserProfile;voters:GrassrootsVoter[];readOnly?:boolean}){
 const allowed=['AdminTenant','AdminGlobal'].includes(user.role)&&!readOnly;
 const quality=useMemo(()=>inspectDataQuality(voters,tenantId),[voters,tenantId]);
 const [busy,setBusy]=useState(false),[message,setMessage]=useState(''),[error,setError]=useState(''),[selected,setSelected]=useState<GrassrootsVoter|null>(null),[evidence,setEvidence]=useState(''),[channels,setChannels]=useState<ConsentChannel[]>([]),[accepted,setAccepted]=useState(false),[confirmed,setConfirmed]=useState(false);
 const [search,setSearch]=useState(''),[page,setPage]=useState(0);
 const matching=voters.filter(v=>v.tenantId===tenantId&&(!search||[v.fullName,v.documentNumber].some(value=>String(value||'').toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es')))));
 const pages=Math.max(1,Math.ceil(matching.length/30));
 const [backup,setBackup]=useState<OperationalBackup|null>(null),[preview,setPreview]=useState<ReturnType<typeof planOperationalRestore>|null>(null);
 usePageReport(()=>{
   const filtered=search?inspectDataQuality(matching,tenantId):quality;
   const session=operationMetricsSummary();
   return {
     title:'Calidad de datos y recuperación',
     filters:[search?'Fichas que coinciden con la búsqueda':'Todas las fichas de la organización'],
     metrics:[{label:'Fichas',value:matching.length},{label:'Sin autorización activa',value:filtered.missingConsent},
       {label:'Sin identificación',value:filtered.missingIdentity},{label:'Territorio incompleto',value:filtered.missingTerritory}],
     charts:[{title:'Fichas por alerta de calidad',points:[['Sin autorización activa',filtered.missingConsent],
       ['Sin identificación',filtered.missingIdentity],['Territorio incompleto',filtered.missingTerritory]]}],
     tables:[
       {title:'Revisión de las fichas seleccionadas',columns:['Control','Cantidad'],rows:[
         ['Documentos con coincidencias',filtered.duplicates.length],['Fichas con autorización registrada',matching.length-filtered.missingConsent],
         ['Sin autorización activa',filtered.missingConsent],['Sin identificación',filtered.missingIdentity],
         ['Territorio incompleto',filtered.missingTerritory]]},
       ...(backup&&preview?[{title:'Vista previa de recuperación',columns:['Estado','Registros'],
         rows:[['Faltantes',preview.missing.length],['Existentes',preview.existing.length],['Excluidos',preview.blocked.length]]}]:[]),
       ...(session.samples?[{title:'Guardados de la sesión',columns:['Módulo','Completados','Errores','Mediana (ms)','P95 (ms)'],
         rows:session.modules.map(m=>[MODULE_LABELS[m.module as ActiveTab]||'Otro',m.completed,m.errors,m.medianMs,m.p95Ms])}]:[]),
     ],
   };
 },['AdminTenant','AdminGlobal'].includes(user.role)&&!selected);
 usePageBack('Calidad de datos',()=>{setSelected(null);setEvidence('');},!!selected,20,busy);
 async function run(action:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{if(!allowed)throw new Error('Se requiere administración de la organización y datos reales.');await action();}catch(e){setError((e as Error).message);}finally{setBusy(false);}}
 function open(row:GrassrootsVoter){setSelected(row);setEvidence('');setChannels([]);setAccepted(false);setConfirmed(false);}
 async function download(){await run(async()=>{
   const scope=fileScope();
   const data=await readOperationalBackup(tenantId,setMessage);
   const ok=await saveFile(`astrea-respaldo-operativo-${new Date().toISOString().slice(0,10)}.json`,
     new Blob([JSON.stringify(data)],{type:'application/json'}),scope);
   setMessage(ok?`Respaldo preparado con ${data.records.length} registros. Consérvelo en un lugar privado.`:'');
 });}
 async function inspect(file?:File){if(!file)return;await run(async()=>{if(file.size>20*1024*1024)throw new Error('El archivo supera 20 MB.');const value=validateOperationalBackup(JSON.parse(await file.text()),tenantId),current=await readOperationalBackup(tenantId,setMessage);setBackup(value);setPreview(planOperationalRestore(value,current.records));setMessage('Vista previa lista. No se ha restaurado ningún registro.');});}
 return <section className="space-y-5 text-slate-200"><header><h1 className="text-2xl font-bold">Calidad de datos y recuperación</h1><p className="mt-2 text-sm text-slate-400">Revise registros y constancias antes de utilizarlos. Las coincidencias no se fusionan automáticamente.</p></header>{!allowed&&<p role="status">Disponible para administradores con datos reales.</p>}{error&&<p role="alert" className="rounded-xl bg-rose-950 p-3 text-rose-200">{error}</p>}{message&&<p role="status" className="rounded-xl bg-slate-900 p-3">{message}</p>}
 <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">{[['Coincidencias por documento',quality.duplicates.length],['Sin autorización activa',quality.missingConsent],['Sin identificación',quality.missingIdentity],['Territorio incompleto',quality.missingTerritory]].map(([label,value])=><article key={String(label)} className="rounded-xl border border-slate-700 p-4"><h2 className="text-xs text-slate-400">{label}</h2><strong className="text-2xl">{value}</strong></article>)}</div>
 {selected?<form className="space-y-3 rounded-xl border border-slate-600 p-4" onSubmit={e=>{e.preventDefault();void run(async()=>{if(!confirmed)throw new Error('Confirme que existe una constancia verificable.');const id=crypto.randomUUID(),now=new Date().toISOString();await persistFirestoreBatch(tenantId,[{collection:'votantes_rasos',id:selected.id,type:'update',data:{...consentPatch({accepted,channels,evidence,now}),...(!accepted?{verified:false}:{}),updatedAt:now,updatedBy:user.uid}},{collection:'auditoria',id,type:'set',data:{id,tenantId,actorId:user.uid,action:accepted?'consent_granted':'consent_revoked',entity:'votantes_rasos',entityId:selected.id,createdAt:now}}]);setSelected(null);setMessage('Cambio de autorización registrado con auditoría.');});}}><h2 className="font-bold">Autorización de {selected.fullName}</h2><label className="flex gap-2"><input type="checkbox" checked={accepted} onChange={e=>setAccepted(e.target.checked)}/>Registrar autorización expresa vigente; desmarcado registra retiro.</label>{accepted&&<fieldset className="space-y-2"><legend>Usos y canales acreditados</legend>{([['internal','Gestión interna'],['phone','Contacto telefónico'],['email','Correo electrónico']] as const).map(([id,label])=><label key={id} className="flex gap-2"><input type="checkbox" checked={channels.includes(id)} onChange={e=>setChannels(p=>e.target.checked?[...p,id]:p.filter(c=>c!==id))}/>{label}</label>)}</fieldset>}<label className="block">Referencia de la constancia o solicitud de retiro<textarea required minLength={8} maxLength={500} className={input} value={evidence} onChange={e=>setEvidence(e.target.value)}/></label><label className="flex gap-2"><input required type="checkbox" checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>Existe constancia verificable del titular para este cambio.</label><div className="flex flex-wrap gap-2"><button disabled={busy||!allowed} className={button}>Guardar cambio</button><button type="button" className={button} disabled={busy} onClick={()=>setSelected(null)}>Cancelar</button></div></form>:<details className="rounded-xl border border-slate-700 p-4"><summary className="cursor-pointer font-bold">Revisar autorizaciones y coincidencias</summary><label className="mt-3 block">Buscar ficha por nombre o documento<input className={input} value={search} onChange={e=>{setSearch(e.target.value);setPage(0);}}/></label><ul className="mt-3 space-y-2">{matching.slice(Math.min(page,pages-1)*30,(Math.min(page,pages-1)+1)*30).map(row=><li key={row.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 py-2"><span>{row.fullName} · {row.consentGiven?'Autorización registrada':'Sin autorización activa'}</span><button type="button" disabled={!allowed||busy} onClick={()=>open(row)} className={button}>Revisar autorización</button></li>)}</ul><div className="mt-3 flex flex-wrap items-center gap-2"><button type="button" className={button} disabled={page===0} onClick={()=>setPage(p=>Math.max(0,p-1))}>Anterior</button><span>Página {Math.min(page,pages-1)+1} de {pages} · {matching.length} fichas</span><button type="button" className={button} disabled={page>=pages-1} onClick={()=>setPage(p=>p+1)}>Siguiente</button></div>{quality.duplicates.map(group=><article key={group.document} className="mt-3 rounded-lg border border-amber-800 p-3"><h3>{group.records.length} coincidencias por documento</h3><p className="text-sm">{group.records.map(r=>r.fullName).join(' · ')}</p><p className="text-xs text-slate-400">Revise el origen y responsable de cada ficha. Este panel conserva los registros e identificadores.</p></article>)}</details>}
 <section className="space-y-3 rounded-xl border border-slate-700 p-4"><h2 className="font-bold">Respaldo operativo y restauración</h2><p className="text-sm text-slate-400">Incluye fichas y catálogos operativos seleccionados. No incluye cuentas, credenciales, historial de auditoría, sesiones, archivos binarios externos ni toda la base Firestore. La recuperación completa se administra por separado. El archivo contiene datos personales.</p><button type="button" className={button} disabled={busy||!allowed} onClick={download}>Descargar respaldo operativo</button><label className="block">Revisar archivo de respaldo<input type="file" accept="application/json,.json" disabled={busy||!allowed} onChange={e=>{setBackup(null);setPreview(null);void inspect(e.target.files?.[0]);e.target.value='';}} className={input}/></label>{backup&&preview&&<div className="space-y-3"><p>Faltantes para recuperar: {preview.missing.length}. Existentes que se conservarán: {preview.existing.length}. Fichas sin autorización que no se reactivarán: {preview.blocked.length}.</p><button type="button" disabled={busy||!allowed||!preview.missing.length} className={button} onClick={()=>void run(async()=>{const result=await restoreOperationalBackup(backup,tenantId,setMessage);setBackup(null);setPreview(null);setMessage(`Restauración terminada: ${result.restored} recuperados; ${result.existing} existentes conservados; ${result.blocked} sin autorización excluidos.`);})}>Restaurar únicamente registros faltantes</button><p className="text-xs text-slate-400">Se vuelve a consultar el servidor. Si cambia un registro, la operación se detiene para revisión. Una interrupción conserva lo ya confirmado y permite volver a revisar el archivo.</p></div>}</section><OperationMetricsPanel/></section>;
}
