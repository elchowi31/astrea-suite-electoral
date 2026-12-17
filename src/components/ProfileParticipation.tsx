import {referencePolicy} from '../lib/drawProgress';
import React,{lazy,Suspense,useState} from 'react';
import {MapPin} from 'lucide-react';
import {authenticatedFetch} from '../lib/firebase';
import {communityPolicy,validPublicId,receiptId,teamMemberRole} from '../lib/communityDraws';
import type {Leader,UserProfile} from '../types';

const LocationDialog=lazy(()=>import('./LeaderLocationDialog').then(m=>({default:m.LeaderLocationDialog})));
const button='inline-flex min-h-11 items-center gap-2 rounded-lg border border-cyan-800 px-3 font-semibold text-cyan-200 disabled:opacity-50';
export function ProfileParticipation({user,leaders}:{user:UserProfile;leaders:Leader[];key?:string}){
  const [edit,setEdit]=useState(false),[saved,setSaved]=useState('');
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[done,setDone]=useState(false);
  if(!teamMemberRole(user.role)||!user.active||user.accessVersion!==2)return null;
  const own=leaders.filter(row=>row.tenantId===user.tenantId&&row.email&&user.email&&
    row.email.trim().toLowerCase()===user.email.trim().toLowerCase()&&(!user.assignedLeaderId||user.assignedLeaderId===row.id));
  const leader=user.role==='LiderVeredal'&&own.length===1?own[0]:null;
  async function attribute(e:React.FormEvent<HTMLFormElement>){
    e.preventDefault();if(busy)return;
    const data=new FormData(e.currentTarget);
    const [id,receipt,origin,...extra]=String(data.get('receipt')||'').trim().split('.');
    if(!validPublicId(id)||!receiptId.test(receipt)||extra.length||(origin!==undefined&&!/^l[\w-]{39,340}$/.test(origin))){setError('Pegue el comprobante completo del sorteo de Astrea.');return;}
    setBusy(true);setError('');
    try{
      const res=await authenticatedFetch('/api/community/draws',{method:'POST',body:JSON.stringify({
        action:'attribute',id,receipt,origin,referencePolicy,voluntary:data.get('voluntary')==='on',policy:communityPolicy,
      })});
      const response=await res.json();
      if(!res.ok||!response.confirmed)throw new Error(response.error||'No se pudo guardar la referencia.');
      setDone(true);
    }catch(err){setError((err as Error).message);}
    finally{setBusy(false);}
  }
  return <div className="space-y-3 text-sm text-slate-200">
    {leader&&<>
      <button className={button} type="button" onClick={()=>{setEdit(true);setSaved('');}}><MapPin size={16}/>Mi ubicación de líder (opcional)</button>
      {saved&&<p role="status" className="text-emerald-200">{saved}</p>}
      {edit&&<Suspense fallback={<p>Cargando mapa…</p>}><LocationDialog leader={leader} tenantId={user.tenantId} onClose={s=>{setEdit(false);setSaved(s||'');}}/></Suspense>}
    </>}
    <details className="rounded-xl border border-slate-700 bg-slate-950 p-3">
      <summary className="cursor-pointer py-2 font-semibold">Referencia voluntaria de un sorteo de Astrea</summary>
      {done?<p role="status" className="text-emerald-200">Referencia registrada. Se cuenta una sola vez en el indicador de altas.</p>:
        <form onSubmit={attribute} className="mt-2 space-y-3 text-xs">
          <p>Si participaste antes de ingresar al equipo, puedes confirmar tu participación, aunque hayas llegado al equipo por otro líder o por tu cuenta. Es opcional y no afecta los premios ni el acceso.</p>
          <label className="block">Comprobante privado<input required name="receipt" autoComplete="off" className="mt-1 min-h-11 w-full rounded-lg border border-slate-600 bg-slate-900 px-3 text-base"/></label>
          <label className="flex items-start gap-3"><input type="checkbox" required name="voluntary" className="h-5 w-5 shrink-0"/>Autorizo contar mi alta en las estadísticas del sorteo y comparar las fechas de inscripción, alta y confirmación, el líder del enlace y el líder de ingreso. Se excluyen mi nombre, teléfono y ubicación.</label>
          {error&&<p role="alert" className="text-amber-200">{error}</p>}
          <button type="submit" disabled={busy} className={button}>{busy?'Guardando…':'Registrar referencia'}</button>
        </form>}
    </details>
  </div>;
}
