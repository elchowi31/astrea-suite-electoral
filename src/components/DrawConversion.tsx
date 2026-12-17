import React,{useEffect,useState} from 'react';
import {collection,onSnapshot,query,where} from 'firebase/firestore';
import {Users} from 'lucide-react';
import {db} from '../lib/firebase';
import {conversionPercent,type NativeDraw} from '../lib/communityDraws';
import {routeOf,summarizeConversions,type Conversion} from '../lib/drawProgress';

type Props={draw:NativeDraw;url:string;request:(body:object)=>Promise<any>};
const button='min-h-11 rounded-lg border border-teal-600 px-3 py-2 font-semibold text-teal-100 disabled:opacity-50';
const field='mt-1 min-h-11 w-full min-w-0 rounded-lg border border-slate-600 bg-slate-950 px-2 text-sm';
export function DrawConversion({draw,url,request}:Props){
  const [legacy,setLegacy]=useState<number>(),[rows,setRows]=useState<Conversion[]>();
  const [leaders,setLeaders]=useState(new Map<string,string>()),[id,setId]=useState('');
  const [show,setShow]=useState(false),[failed,setFailed]=useState(false),[notice,setNotice]=useState('');
  const [invitation,setInvitation]=useState(''),[busy,setBusy]=useState(false);
  const [filter,setFilter]=useState(''),[page,setPage]=useState(1);
  useEffect(()=>{
    const subscribe=(root:string,sub:string,receive:(items:Conversion[])=>void)=>onSnapshot(
      collection(db,root,draw.id,sub),{includeMetadataChanges:true},snap=>{
        if(!snap.metadata.fromCache)receive(snap.docs.map(doc=>doc.data() as Conversion)
          .filter(row=>row.tenantId===draw.tenantId&&row.voluntary===true));
      },()=>setFailed(true));
    const offLegacy=subscribe('sorteos_bienestar','referencias',items=>setLegacy(items.length));
    const off=subscribe('estadisticas_incorporacion','altas',setRows);
    return ()=>{off();offLegacy();};
  },[draw.id,draw.tenantId]);
  useEffect(()=>{
    if(!show&&!rows?.length)return;
    return onSnapshot(query(collection(db,'lideres'),where('tenantId','==',draw.tenantId)),snap=>{
      setLeaders(new Map(snap.docs.map(d=>[d.id,String(d.data().fullName)]).sort((a,b)=>a[1].localeCompare(b[1])) as [string,string][]));
    },()=>setNotice('No se pudieron consultar los líderes de esta organización.'));
  },[show,draw.tenantId,!!rows?.length]);
  async function generate(){
    setBusy(true);setNotice('');setInvitation('');
    try{
      const data=await request({action:'invitation',id:draw.publicSlug||draw.id,tenantId:draw.tenantId,leaderId:id});
      setInvitation(url+'?invitacion='+data.token);
    }catch(error){setNotice((error as Error).message);}
    finally{setBusy(false);}
  }
  const total=(rows?.length||0)+(legacy||0);
  const {counts,groups}=summarizeConversions(rows||[]);
  const routes=groups.filter(g=>!filter||g.row.origin===filter||g.row.intake===filter);
  const name=(key:string)=>key?leaders.get(key)||'Líder no disponible':'Sin registro';
  const date=(day:string)=>day.split('-').reverse().join('/');
  return <section className="min-w-0 space-y-3 rounded-xl border border-teal-900 bg-slate-900 p-3 text-xs">
    <h3 className="flex items-center gap-2 font-semibold text-teal-200"><Users size={16}/>Conversión al equipo</h3>
    {failed?<p role="alert">No se pudo consultar el indicador.</p>:!rows||legacy===undefined?<p>Consultando altas…</p>:<>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <b className="text-2xl text-teal-200">{conversionPercent(total,draw.registered)}</b>
        <span className="text-base font-bold">{total} de {draw.registered}</span>
      </div>
      <p>Altas posteriores con autorización sobre el total de inscripciones activas. Una por cuenta en este sorteo.</p>
      <dl className="grid grid-cols-2 gap-2">
        {['Mismo líder','Otro líder','Sin enlace de líder','Sin líder de alta'].map(k=><div key={k} className="rounded-lg bg-slate-950 p-2">
          <dt>{k}</dt><dd className="text-lg font-bold">{counts.get(k)||0}</dd>
        </div>)}
      </dl>
      {!!legacy&&<p>Altas anteriores sin detalle histórico · {legacy}</p>}
      {!!rows.length&&<details>
        <summary className="cursor-pointer py-3 font-semibold text-teal-200">Línea de tiempo por líder</summary>
        <label>Invitación o ingreso
          <select className={field} value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}>
            <option value="">Todos los líderes</option>
            {[...leaders].map(([key,label])=><option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <p className="py-2">{routes.reduce((sum,g)=>sum+g.count,0)} altas con estos filtros · Fechas en Colombia</p>
        <ul className="space-y-2">{routes.slice(0,page*8).map(({row,count},index)=><li key={index} className="space-y-2 break-words rounded-lg bg-slate-950 p-3">
          <b className="text-teal-200">{routeOf(row)} · {count} {count===1?'alta':'altas'}</b>
          <ol className="space-y-2 border-l border-teal-600 pl-2">
            <li>{date(row.registeredOn)} · Inscripción<br/>{row.origin?'Enlace de '+name(row.origin):'Sin enlace de líder'}</li>
            <li>{date(row.joinedOn)} · Alta<br/>Líder de ingreso · {name(row.intake)}</li>
            <li>{date(row.confirmedOn)} · Autorización</li>
          </ol>
        </li>)}</ul>
        {routes.length>page*8&&<button type="button" className={button} onClick={()=>setPage(page+1)}>Ver más altas</button>}
      </details>}
    </>}
    <p className="text-slate-300">El integrante decide si aporta su comprobante desde Mi perfil y acceso. La secuencia de fechas acredita participación previa, sin determinar por qué se incorporó.</p>
    {draw.sorteappKind&&<p className="text-slate-300">El total incluye Sorteapp. Solo cuentan como altas quienes aportan un comprobante de Astrea.</p>}
    {draw.state==='open'&&<details onToggle={e=>setShow(e.currentTarget.open)}>
      <summary className="cursor-pointer py-3 font-semibold text-teal-200">Crear enlace de invitación por líder</summary>
      <div className="space-y-2">
        <p>El enlace identifica el origen solo si el integrante aporta su comprobante. Para sumar puntos se usa el enlace personal de la boleta.</p>
        <label className="block">Líder que invita
          <select className={field} value={id} disabled={busy} onChange={e=>{setId(e.target.value);setInvitation('');setNotice('');}}>
            <option value="">Seleccionar líder</option>
            {[...leaders].map(([key,label])=><option value={key} key={key}>{label}</option>)}
          </select>
        </label>
        <button className={button} type="button" disabled={busy||!id} onClick={()=>void generate()}>Generar enlace</button>
        {invitation&&<>
          <input readOnly className={field} aria-label="Enlace del líder" value={invitation} onFocus={e=>e.target.select()}/>
          <button className={button} type="button" onClick={async()=>{
            try{await navigator.clipboard.writeText(invitation);setNotice('Enlace copiado.');}catch{setNotice('Selecciona y copia el enlace.');}
          }}>Copiar enlace del líder</button>
        </>}
      </div>
    </details>}
    {notice&&<p role="status">{notice}</p>}
  </section>;
}
