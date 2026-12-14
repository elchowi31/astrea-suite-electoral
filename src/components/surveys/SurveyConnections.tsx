import React,{useEffect,useState} from 'react';
import {CloudDownload,FileUp,RefreshCw,Send} from 'lucide-react';
import type {UserProfile} from '../../types';
import {koboForm,koboForms,koboStatus,koboSubmissions,deployToKobo,followUp,koboReception,type KoboForm,type KoboStatus} from '../../lib/koboApi';
import {FOLLOW_UP_PAGE_SIZE} from '../../lib/surveyFollowUp';
import {currentWorkspaceApi,getWorkspaceAccessToken,signInWithGoogleWorkspace} from '../../lib/googleWorkspace';
import {subscribeFormDesigns,type SavedFormDesign} from '../../lib/workspaceDrafts';
import {googleFormToSurvey,googleResponseRecord,recordFromExportRow,sha256Hex,toSurveyResponse,type SurveyDefinition,type SurveyResponse} from '../../lib/surveys';
import {newSurveyId,saveImportedResponses,saveSurvey,type StoredSurvey} from '../../lib/surveyStore';
import {importTableFile} from '../../lib/tableImport';

const message=(error:unknown)=>error instanceof Error?error.message:String(error);
/** Acepta el ID del formulario o el enlace de edición de Google Forms. */
export function googleFormIdFrom(text:string){
  const value=text.trim();
  if(/\/forms\/d\/e\//.test(value))return null;
  const match=value.match(/\/forms\/d\/([A-Za-z0-9_-]{10,})/);
  return match?.[1]||(/^[A-Za-z0-9_-]{10,}$/.test(value)?value:null);
}

async function googleApi(){
  if(!getWorkspaceAccessToken()&&!(await signInWithGoogleWorkspace()))throw new Error('No se vinculó la cuenta de Google.');
  return currentWorkspaceApi();
}

/** Trae las respuestas de Google Forms y las guarda sin datos personales. */
async function syncGoogle(survey:StoredSurvey,onProgress:(text:string)=>void){
  const formId=survey.externalId;if(!formId)throw new Error('La encuesta no tiene un formulario de Google asociado.');
  const api=await googleApi();
  onProgress('Leyendo respuestas de Google Forms…');
  const {responses:rows,limited}=await api.formResponseRows(formId);
  const responses=(await Promise.all(rows.map(row=>toSurveyResponse(googleResponseRecord(row),survey.definition,{source:'google-forms',hash:text=>sha256Hex(`${survey.id}:${text}`)})))).filter(Boolean) as SurveyResponse[];
  const saved=await saveImportedResponses(survey,responses,count=>onProgress(`Guardando ${count} de ${responses.length}…`));
  await saveSurvey({...survey,lastSync:{at:new Date().toISOString(),received:rows.length,imported:responses.length,origin:'Google Forms'}});
  return `${saved} respuestas actualizadas desde Google Forms${limited?' (se leyeron las primeras 5.000)':''}.`;
}

async function syncKobo(survey:StoredSurvey,onProgress:(text:string)=>void){
  const uid=survey.externalId;if(!uid)throw new Error('La encuesta no tiene un formulario de Kobo asociado.');
  const {responses,total,complete,signedIds}=await koboSubmissions(survey.tenantId,uid,(loaded,count)=>onProgress(`Descargando ${loaded} de ${count} envíos de Kobo…`));
  const saved=await saveImportedResponses(survey,responses,count=>onProgress(`Guardando ${count} de ${responses.length}…`));
  await saveSurvey({...survey,lastSync:{at:new Date().toISOString(),received:total,imported:responses.length,origin:'KoboToolbox'}});
  if(['nombre_encuestado','ubicacion_gps'].every(name=>survey.definition.questions.some(q=>q.name===name))){
    try{
      for(let i=0;i<signedIds.length;i+=FOLLOW_UP_PAGE_SIZE){
        onProgress('Comprobando las firmas de Kobo…');
        const cards=await followUp(survey.tenantId,survey.id,{action:'register',ids:signedIds.slice(i,i+FOLLOW_UP_PAGE_SIZE)});
        if(cards.some(c=>c.problem))throw new Error();
      }
    }catch{return saved+' envíos guardados. Abra el seguimiento para reintentar la verificación de las firmas.';}
  }
  return `${saved} envíos actualizados desde KoboToolbox${complete?'':' (la descarga se detuvo antes de terminar; vuelva a sincronizar)'}.`;
}

/** Sincronización y carga de archivos para una encuesta existente. */
export function SurveySyncPanel({survey,canManage}:{survey:StoredSurvey;canManage:boolean}){
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[result,setResult]=useState(''),[error,setError]=useState('');
  const [kobo,setKobo]=useState<KoboStatus|null>(null);
  const [automatic,setAutomatic]=useState<boolean|null>(null);
  useEffect(()=>{
    let live=true;
    setAutomatic(null);
    if(canManage&&survey.source==='kobo')void koboReception(survey.tenantId,survey.id)
      .then(enabled=>{if(live)setAutomatic(enabled)})
      .catch(e=>{if(live){setAutomatic(false);setError(message(e));}});
    return ()=>{live=false;};
  },[survey.id,survey.tenantId,survey.source,canManage]);
  useEffect(()=>{if(canManage&&survey.source==='app')void koboStatus(survey.tenantId).then(setKobo);},[canManage,survey.source,survey.tenantId]);
  const run=async(task:()=>Promise<string>)=>{setBusy(true);setError('');setResult('');try{setResult(await task());}catch(e){setError(message(e));}finally{setBusy(false);setProgress('');}};
  const importFile=(file:File)=>run(async()=>{
    const table=await importTableFile(file);
    const rows=table.tables.flatMap(t=>t.rows);
    const prepared=(await Promise.all(rows.map((row,index)=>{const record=recordFromExportRow(survey.definition,row);if(!record._id)record._id=`${file.name}-${index+1}`;return toSurveyResponse(record,survey.definition,{source:'file',hash:text=>sha256Hex(`${survey.id}:${text}`)});}))).filter(Boolean) as SurveyResponse[];
    if(!prepared.length)throw new Error('El archivo no tiene filas con respuestas reconocibles para esta encuesta. Use la exportación de Kobo o Google Forms con encabezados de pregunta.');
    const saved=await saveImportedResponses(survey,prepared,count=>setProgress(`Guardando ${count} de ${prepared.length}…`));
    await saveSurvey({...survey,lastSync:{at:new Date().toISOString(),received:rows.length,imported:prepared.length,origin:`Archivo ${file.name}`}});
    return `${saved} respuestas cargadas desde ${file.name}. Los datos personales del archivo no se guardaron.`;
  });
  const deploy=()=>run(async()=>{
    const created=await deployToKobo(survey.tenantId,survey.definition);
    await saveSurvey({...survey,source:'kobo',externalId:created.uid,definition:{...survey.definition,source:'kobo',externalId:created.uid}});
    await koboReception(survey.tenantId,survey.id,true);
    return `Formulario publicado en KoboToolbox. Ábralo en ${created.url} para compartir el enlace o usarlo en KoboCollect.`;
  });
  return <section aria-labelledby="encuesta-conexiones" className="grid gap-3">
    <h3 id="encuesta-conexiones" className="text-sm font-bold">Conexiones y carga de respuestas</h3>
    {survey.source==='kobo'&&canManage&&<div className="grid gap-2 rounded-lg border border-slate-700 p-3">
      <strong className={automatic?'text-emerald-300':'text-slate-200'} role="status">
        {automatic===null?'Verificando recepción de Kobo…':automatic?'Recepción automática activa':'Recepción automática sin confirmar'}
      </strong>
      {automatic?<p className="text-sm text-slate-300">Los envíos nuevos llegan aunque Astrea esté cerrada. Use la actualización manual para recuperar envíos anteriores o correcciones.</p>:
        automatic===false&&<button type="button" disabled={busy} className="compact-button is-primary" onClick={()=>run(async()=>{
          const enabled=await koboReception(survey.tenantId,survey.id,true);
          setAutomatic(enabled);
          return enabled?'Kobo enviará los registros nuevos a esta encuesta.':'No se confirmó la recepción automática.';
        })}>Activar recepción automática</button>}
    </div>}
    {survey.lastSync&&<p className="text-xs text-slate-400">Última carga: {new Date(survey.lastSync.at).toLocaleString('es-CO')} desde {survey.lastSync.origin}: {survey.lastSync.imported} de {survey.lastSync.received} registros.</p>}
    <div className="module-actions">
      {survey.source==='kobo'&&canManage&&<button type="button" className="compact-button" disabled={busy} onClick={()=>run(()=>syncKobo(survey,setProgress))}><RefreshCw size={16}/>Actualizar historial de Kobo</button>}
      {survey.source==='google-forms'&&<button type="button" className="compact-button is-primary" disabled={busy} onClick={()=>run(()=>syncGoogle(survey,setProgress))}><RefreshCw size={16}/>Sincronizar con Google Forms</button>}
      <label className="compact-button cursor-pointer"><FileUp size={16}/>Cargar exportación (XLSX o CSV)<input type="file" accept=".xlsx,.xls,.csv,.json" className="sr-only" disabled={busy} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void importFile(file);}}/></label>
      {survey.source==='app'&&canManage&&kobo?.connected&&<button type="button" className="compact-button" disabled={busy} onClick={()=>{if(window.confirm('Se creará y publicará un formulario nuevo en la cuenta de KoboToolbox de la organización. ¿Continuar?'))void deploy();}}><Send size={16}/>Publicar en KoboToolbox</button>}
    </div>
    {busy&&<p className="compact-state" role="status">{progress||'Trabajando…'}</p>}
    {result&&<p className="compact-state is-success" role="status">{result}</p>}
    {error&&<p className="compact-alert" role="alert">{error}</p>}
  </section>;
}

/** Crear encuestas a partir de KoboToolbox o de Google Forms. */
export function SurveyImportPanel({user,tenantId,canManage,onCreated}:{user:UserProfile;tenantId:string;canManage:boolean;onCreated:(survey:StoredSurvey)=>void}){
  const [kobo,setKobo]=useState<KoboStatus|null>(null),[forms,setForms]=useState<KoboForm[]|null>(null);
  const [designs,setDesigns]=useState<SavedFormDesign[]>([]),[googleInput,setGoogleInput]=useState('');
  const [busy,setBusy]=useState(false),[progress,setProgress]=useState(''),[result,setResult]=useState(''),[error,setError]=useState(''),[warnings,setWarnings]=useState<string[]>([]);
  useEffect(()=>{if(canManage)void koboStatus(tenantId).then(setKobo);},[canManage,tenantId]);
  useEffect(()=>subscribeFormDesigns(tenantId,user.uid,rows=>setDesigns(rows.filter(row=>row.remote?.formId)),()=>setDesigns([])),[tenantId,user.uid]);
  const run=async(task:()=>Promise<string>)=>{setBusy(true);setError('');setResult('');setWarnings([]);try{setResult(await task());}catch(e){setError(message(e));}finally{setBusy(false);setProgress('');}};
  const create=async(definition:SurveyDefinition,source:StoredSurvey['source'],externalId:string)=>saveSurvey({id:newSurveyId(tenantId),tenantId,title:definition.title.slice(0,200),status:'cerrada',source,externalId,definition,excludedIds:[]});
  const importKobo=(form:KoboForm)=>run(async()=>{
    setProgress('Leyendo el formulario de Kobo…');
    const {survey:definition,warnings:found}=await koboForm(tenantId,form.uid);
    setWarnings(found);
    const stored=await create(definition,'kobo',form.uid);
    const connected=await koboReception(stored.tenantId,stored.id,true).catch(()=>false);
    const sync=await syncKobo(stored,setProgress);
    onCreated(stored);
    return `«${definition.title}» quedó en la plataforma. ${sync}`+(connected?'':' Revise la recepción automática en Conexiones.');
  });
  const importGoogle=(formId:string)=>run(async()=>{
    const api=await googleApi();
    setProgress('Leyendo el formulario de Google…');
    const {survey:definition,warnings:found}=googleFormToSurvey(await api.formContent(formId));
    setWarnings(found);
    if(!definition.questions.length)throw new Error('El formulario no tiene preguntas compatibles.');
    const stored=await create(definition,'google-forms',formId);
    const sync=await syncGoogle(stored,setProgress);
    onCreated(stored);
    return `«${definition.title}» quedó en la plataforma. ${sync}`;
  });
  return <section aria-labelledby="encuesta-importar" className="grid gap-4">
    <h3 id="encuesta-importar" className="text-sm font-bold">Traer encuestas existentes</h3>
    {canManage&&<div className="grid gap-2 rounded-lg border border-slate-700 p-3">
      <p className="text-sm font-semibold">KoboToolbox</p>
      {!kobo&&<p className="compact-state">Comprobando la conexión…</p>}
      {kobo&&!kobo.configured&&<p className="text-sm text-slate-400">Esta organización aún no tiene una cuenta de Kobo conectada. Puede consultar las encuestas guardadas y crear sondeos internos.</p>}
      {kobo?.configured&&!kobo.connected&&<p className="compact-alert">{kobo.error||'No fue posible conectar con KoboToolbox.'}</p>}
      {kobo?.connected&&<>
        <button type="button" className="compact-button justify-self-start" disabled={busy} onClick={()=>run(async()=>{const list=await koboForms(tenantId);setForms(list);return list.length?`${list.length} formularios encontrados.`:'La cuenta de Kobo no tiene formularios.';})}><CloudDownload size={16}/>Ver formularios de Kobo</button>
        {forms&&forms.length>0&&<ul className="grid gap-1">{forms.map(form=><li key={form.uid} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-700 px-3 py-2 text-xs"><span><strong className="block text-sm">{form.name}</strong>{form.submissions} envíos · {form.deployed?'publicado':'sin publicar'} · código {form.uid}</span><button type="button" className="compact-button" disabled={busy} onClick={()=>void importKobo(form)}>Traer a la plataforma</button></li>)}</ul>}
      </>}
    </div>}
    <div className="grid gap-2 rounded-lg border border-slate-700 p-3">
      <p className="text-sm font-semibold">Google Forms</p>
      {designs.length>0&&<ul className="grid gap-1">{designs.map(d=><li key={d.id} className="flex flex-wrap items-center justify-between gap-2 text-xs"><span>{d.name}</span><button type="button" className="compact-button" disabled={busy} onClick={()=>void importGoogle(d.remote!.formId)}>Traer con respuestas</button></li>)}</ul>}
      <label className="text-xs">Enlace de edición o ID de un formulario creado desde la plataforma<input className="compact-input mt-1" value={googleInput} placeholder="https://docs.google.com/forms/d/…/edit" onChange={e=>setGoogleInput(e.target.value)}/></label>
      <button type="button" className="compact-button justify-self-start" disabled={busy||!googleInput.trim()} onClick={()=>{const id=googleFormIdFrom(googleInput);if(!id){setError('Use el enlace de edición (…/forms/d/ID/edit). El enlace para responder (…/d/e/…) no sirve para leer resultados.');return;}void importGoogle(id);}}>Traer formulario</button>
      <p className="text-xs text-slate-400">Google solo permite leer formularios creados o abiertos desde la plataforma con la cuenta vinculada.</p>
    </div>
    {busy&&<p className="compact-state" role="status">{progress||'Trabajando…'}</p>}
    {result&&<p className="compact-state is-success" role="status">{result}</p>}
    {warnings.length>0&&<details className="compact-disclosure"><summary>{warnings.length} avisos de conversión</summary><ul className="list-disc py-2 pl-5 text-xs">{warnings.slice(0,30).map(w=><li key={w}>{w}</li>)}</ul></details>}
    {error&&<p className="compact-alert" role="alert">{error}</p>}
  </section>;
}
