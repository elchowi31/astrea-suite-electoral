import React,{useEffect,useState} from 'react';
import {collection,doc,getDocFromServer,onSnapshot,query,where} from 'firebase/firestore';
import {auth,db,persistFirestoreBatch} from '../lib/firebase';
import {isTrackingAdministrator} from '../lib/trackingPermissions';
import {importTableFile,tableChunks,type TableImport,type StoredTable} from '../lib/tableImport';
import type {UserProfile} from '../types';
import {usePageReport} from './PageReports';
const button='min-h-11 rounded-xl border border-slate-600 bg-slate-800 px-4 py-2 text-sm disabled:opacity-40';
const input='mt-1 w-full rounded-lg border border-slate-600 bg-slate-950 p-3 text-white';
export function DataImportsView({user,tenantId,onMap}:{user:UserProfile;tenantId:string;onMap:()=>void}){
  const [preview,setPreview]=useState<TableImport|null>(null),[stored,setStored]=useState<StoredTable[]>([]),[selected,setSelected]=useState(''),[name,setName]=useState(''),[message,setMessage]=useState(''),[busy,setBusy]=useState(false),[consent,setConsent]=useState(false),[search,setSearch]=useState('');
  useEffect(()=>{setStored([]);setSelected('');setPreview(null);setConsent(false);const filters=[where('tenantId','==',tenantId)];if(!isTrackingAdministrator(user))filters.push(where('ownerId','==',user.uid));return onSnapshot(query(collection(db,'bases_datos'),...filters),s=>setStored(s.docs.map(d=>d.data() as StoredTable)),e=>setMessage(`No se pudieron consultar las bases: ${e.message}`));},[tenantId,user.uid,user.role]);
  const visible=stored.filter(s=>s.tenantId===tenantId&&(isTrackingAdministrator(user)||s.ownerId===user.uid));
  const groups=[...new Set(visible.map(s=>s.importId))].map(id=>visible.filter(s=>s.importId===id).sort((a,b)=>a.part-b.part));
  const tables=preview?.tables||visible.filter(s=>s.importId===selected).sort((a,b)=>a.part-b.part);
  const term=search.toLowerCase();
  const matching=tables.map(t=>({...t,rows:t.rows.filter(row=>Object.values(row).some(v=>String(v).toLowerCase().includes(term)))}));
  usePageReport(()=>{
    if(!preview&&!selected){
      return {
        title:'Bases de datos guardadas',demo:false,
        metrics:[{label:'Bases visibles',value:groups.length},{label:'Registros',value:visible.reduce((s,t)=>s+t.rows.length,0)}],
        charts:[{title:'Registros por base',points:groups.map((parts,i)=>['Base '+(i+1),parts.reduce((s,t)=>s+t.rows.length,0)])}],
        tables:[{title:'Inventario de bases',columns:['Base','Hojas','Partes','Registros'],rows:groups.map((parts,i)=>
          [i+1,new Set(parts.map(t=>t.sheet)).size,parts.length,parts.reduce((s,t)=>s+t.rows.length,0)])}],
      };
    }
    if(!matching.length)return null;
    // Las columnas importadas son arbitrarias y pueden incluir datos privados.
    const sheets=new Map<string,{partCount:number;rowCount:number;columns:number}>();
    for(const t of matching){
      const sheet=sheets.get(t.sheet)??{partCount:0,rowCount:0,columns:t.columns.length};
      sheet.rowCount+=t.rows.length;
      sheet.partCount++;
      sheets.set(t.sheet,sheet);
    }
    return {
      title:'Bases de datos · '+(preview?'Vista previa':'Base seleccionada'),demo:false,
      filters:[term?'Búsqueda aplicada':'Todos los registros'],
      metrics:[{label:'Hojas',value:sheets.size},{label:'Registros seleccionados',value:matching.reduce((s,t)=>s+t.rows.length,0)}],
      charts:[{title:'Registros seleccionados por hoja',points:[...sheets.values()].map((s,i)=>['Hoja '+(i+1),s.rowCount])}],
      tables:[{title:'Contenido por hoja',columns:['Hoja','Columnas','Partes','Registros seleccionados'],
        rows:[...sheets.values()].map((sheet,i)=>[i+1,sheet.columns,sheet.partCount,sheet.rowCount])}],
      note:'El conteo incluye todas las filas que cumplen la búsqueda. Los nombres y el contenido de las celdas se mantienen en la vista protegida.',
    };
  },!busy);
  const perform=async(fn:()=>Promise<void>)=>{setBusy(true);setMessage('');try{await fn();}catch(e){setMessage((e as Error).message);}finally{setBusy(false);}};
  return <section className="space-y-5 pb-10 text-slate-200"><header><p className="text-xs uppercase tracking-widest text-cyan-300">Información de trabajo</p><h2 className="mt-1 text-3xl font-bold">Bases de datos</h2><p className="mt-2 text-sm text-slate-400">Cargue tablas de equipos, recursos o proyectos. Sus registros quedan disponibles para usted y los administradores de su organización.</p></header>
    <div className="grid gap-4 rounded-2xl border border-slate-700 bg-slate-900 p-5 sm:grid-cols-2"><label className="text-sm">Archivo de datos<input aria-label="Archivo de base de datos" type="file" accept=".xlsx,.xls,.csv,.json" disabled={busy} className={input} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void perform(async()=>{setPreview(null);const parsed=await importTableFile(file);setPreview(parsed);setName(file.name.replace(/\.[^.]+$/,''));setConsent(false);setSearch('');});}}/></label><div className="text-sm text-slate-400">XLSX, XLS, CSV o JSON · hasta 10 MB y 5.000 filas. Primera fila: nombres de columnas. Cada hoja de Excel conserva su nombre.<button className={`${button} mt-3 block text-cyan-200`} onClick={onMap}>Cargar KML/KMZ y ver mapas</button></div></div>
    {preview&&<div className="space-y-3 rounded-xl border border-cyan-800 p-4"><p>{preview.filename} · {preview.rowCount} registros · {preview.tables.length} hojas</p><label className="block text-sm">Nombre de la base<input aria-label="Nombre de base de datos" className={input} value={name} maxLength={160} onChange={e=>setName(e.target.value)}/></label><label className="flex gap-2 text-sm"><input type="checkbox" checked={consent} onChange={e=>setConsent(e.target.checked)}/>Tengo autorización para incorporar y tratar los datos de este archivo.</label><div className="flex gap-2"><button className={button} disabled={busy||!consent||!name.trim()} onClick={()=>void perform(async()=>{if(!auth.currentUser||auth.currentUser.uid!==user.uid)throw new Error('La sesión cambió.');const chunks=tableChunks(preview,tenantId,user.uid,name);const audit=doc(collection(db,'auditoria'));await persistFirestoreBatch(tenantId,[...chunks.map(c=>({collection:'bases_datos',id:c.id,type:'set' as const,data:c})),{collection:'auditoria',id:audit.id,type:'set',data:{id:audit.id,tenantId,actorId:user.uid,entity:'bases_datos',entityId:chunks[0].importId,action:'import',createdAt:new Date().toISOString()}}]);setSelected(chunks[0].importId);setPreview(null);setConsent(false);setMessage(`Importación registrada: ${chunks.reduce((n,c)=>n+c.rows.length,0)} registros. Consulte el estado de sincronización para confirmar su envío.`);})}>Importar y guardar</button><button className={button} disabled={busy} onClick={()=>setPreview(null)}>Cancelar</button></div></div>}
    <label className="block text-sm">Bases guardadas<select aria-label="Bases guardadas" className={input} value={selected} disabled={busy} onChange={e=>{setSelected(e.target.value);setPreview(null);setSearch('');}}><option value="">Seleccione una base</option>{groups.map(parts=><option key={parts[0].importId} value={parts[0].importId}>{parts[0].name} · {parts.reduce((s,p)=>s+p.rows.length,0)} registros</option>)}</select></label>
    {selected&&!preview&&<button className={button} disabled={busy} onClick={()=>void perform(async()=>{const parts=stored.filter(s=>s.importId===selected);const snapshots=await Promise.all(parts.map(p=>getDocFromServer(doc(db,'bases_datos',p.id))));if(snapshots.some(s=>!s.exists()))throw new Error('Faltan partes de esta importación.');setMessage(`Permanencia verificada en el servidor: ${snapshots.reduce((n,s)=>n+s.data()!.rows.length,0)} registros.`);})}>Verificar guardado en servidor</button>}
    {!!tables.length&&<label className="block text-sm">Buscar en esta base<input className={input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nombre, recurso o cualquier dato"/></label>}
    {matching.map((table,i)=>{const rows=table.rows;return <div key={i} className="overflow-x-auto rounded-xl border border-slate-700"><p className="p-3 text-sm text-cyan-200">{table.sheet} · {rows.length} registros en esta parte · vista de los primeros 50</p><table className="w-full text-left text-xs"><thead><tr>{table.columns.map(c=><th key={c} className="whitespace-nowrap border-b border-slate-700 p-3">{c}</th>)}</tr></thead><tbody>{rows.slice(0,50).map((r,j)=><tr key={j}>{table.columns.map(c=><td key={c} className="max-w-80 break-words border-b border-slate-800 p-3">{r[c]}</td>)}</tr>)}</tbody></table></div>;})}
    {busy&&<p role="status">Procesando…</p>}{message&&<p role="status" className="rounded-xl border border-cyan-800 p-3 text-sm text-cyan-200">{message}</p>}
  </section>;
}
