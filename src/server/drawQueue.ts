import {allocateTickets} from './drawTickets.js';
import {randomUUID} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import type {NativeDraw} from '../lib/communityDraws.js';
import type {Entry} from '../lib/rewardMap.js';
import {communityAction,type Actor,type DrawRequest} from './communityDraws.js';
import {DrawQuotaError,type Change,type DrawStorage} from './communityStore.js';

// Una continuación pendiente por proyecto. Guardar solo las escrituras validadas
// por el servidor, sin credenciales, comprobantes en claro ni datos de los inscritos originales.
export type DrawJournal={
  key:string;activation:Change[];rows:Change[][];retryAt:number;
  minute:number;counts:Record<string,number>;
};
type Current={value:DrawJournal;version:string};
export type JournalStore={
  read:()=>Promise<Current|null>;
  save:(value:DrawJournal,version?:string)=>Promise<boolean>;
  clear:(version:string)=>Promise<boolean>;
};
const busy=()=>new AgentError('Hay inscripciones pendientes de sincronizar. Intente de nuevo más tarde.',409);
const head=(q:DrawJournal)=>q.activation[0].value as NativeDraw;
const nextAttempt=()=>Date.now()+15*60*1000;
function projection(q:DrawJournal){
  const base=head(q);
  return {...base,registered:base.registered+q.rows.length,awaitingStorage:true};
}

// La posición queda en Firestore en el mismo lote que las altas. Si una respuesta
// se pierde o entra otra alta durante el envío, la próxima pasada solo lleva las restantes.
async function sync(db:DrawStorage,store:JournalStore,current:Current){
  const {value:q,version}=current,draw=head(q),path=q.activation[0].path;
  const snap=await db.get(path);
  if(!snap||snap.data.tenantId!==draw.tenantId||snap.data.results)throw busy();
  const applied=snap.data.queueKey===q.key;
  let offset=applied?Number(snap.data.queueThrough):0;
  if(!Number.isInteger(offset)||offset<0||offset>q.rows.length)throw busy();
  const pendingEdit=(draw.editRevision||0)>(applied?Number(snap.data.editRevision||0):0);
  if(applied&&offset===q.rows.length&&!pendingEdit)return store.clear(version);
  let base:Record<string,any>=applied?snap.data:draw;
  let initial=applied?[]:q.activation.slice(1);
  if(!applied&&snap.version!==q.activation[0].version){
    // Sorteapp pudo escribir un alta o retiro justo al restablecerse la cuota.
    if(snap.data.source!=='sorteapp'||snap.data.prize!==(draw.sorteappPrize||draw.prize)||snap.data.kind!==draw.sorteappKind)throw busy();
    const active=(await db.pool(path+'/participantes')).filter(e=>e.status!=='withdrawn');
    await communityAction({...db,commit:async changes=>{
      base=changes[0].value;initial=changes.slice(1);return true;
    }},{action:'continue',id:draw.id,slug:draw.publicSlug,tenantId:draw.tenantId,expected:active.length,
      organizer:draw.organizer,publicTitle:draw.publicTitle},{uid:String(q.activation[0].value.continuedBy),admin:true});
  }
  if(base.state!=='open'||base.publicSlug!==draw.publicSlug)throw busy();
  if(draw.ticketNumbers){
    // Las altas que llegaron mientras se sincronizaba conservan su número.
    const assigned=applied?{...base.ticketNumbers,...draw.ticketNumbers}:draw.ticketNumbers;
    base={...base,ticketNumbers:allocateTickets(assigned,Object.keys(base.ticketNumbers||{}))};
  }
  if(draw.invites)base={...base,invites:draw.invites};
  if(draw.pointPlan)base={...base,pointPlan:draw.pointPlan};
  if(pendingEdit){
    // Una edición puede llegar durante una sincronización parcial. Hay que
    // conservar el contador real y aplicar la revisión más reciente del título.
    base={...base,name:draw.name,publicTitle:draw.publicTitle,prize:draw.prize,quantity:draw.quantity,
      scheduledAt:draw.scheduledAt||'',sorteappPrize:draw.sorteappPrize,editRevision:draw.editRevision,editedAt:draw.editedAt,editedBy:draw.editedBy};
    if(draw.shareSlug&&!base.shareSlug){
      const alias=q.activation.find(c=>c.path==='enlaces_sorteos/'+draw.shareSlug);
      if(!alias)throw busy();
      initial.push(alias);
      base.shareSlug=draw.shareSlug;
    }
  }
  const batch:Change[]=[...initial];
  while(offset<q.rows.length&&batch.length+q.rows[offset].length<500){
    if(q.rows[offset].some(w=>initial.some(i=>i.path===w.path)))throw busy();
    batch.push(...q.rows[offset++]);
  }
  const updated={...base,registered:base.registered+offset-(applied?Number(snap.data.queueThrough):0),
    updatedAt:new Date().toISOString(),queueKey:q.key,queueThrough:offset};
  if(!await db.commit([{path,version:snap.version,value:updated},...batch]))return false;
  if(offset===q.rows.length)return store.clear(version);
  return false;
}

export async function scheduledSync(db:DrawStorage,store:JournalStore|undefined){
  if(!store)return;
  for(let pass=0;pass<6;pass++){
    const current=await store.read();
    if(!current)return;
    const draw=head(current.value);
    const org=await db.get('organizaciones/'+draw.tenantId);
    if(!org?.data.active||org.data.tenantId!==draw.tenantId)throw busy();
    if(await sync(db,store,current))return;
  }
  throw busy();
}

let deferred:{version:string;until:number}|undefined;
export async function queuedAction(db:DrawStorage,store:JournalStore|undefined,body:DrawRequest,actor:Actor|undefined,
  ipHash:string,limit:()=>Promise<void>){
  const adminView=body.action==='pending';
  if(adminView&&!actor?.admin)throw new AgentError('Se requiere administración global.',403);
  const normal=async()=>adminView?{draw:null,entries:[]}:communityAction(db,body,actor,limit);
  if(!store)return normal();
  for(let attempt=0;attempt<5;attempt++){
    const current=await store.read();
    if(!current){
      if(body.action!=='continue')return normal();
      // Solo un administrador autenticado puede habilitar una continuación.
      return communityAction({...db,commit:async activation=>{
        try{return await db.commit(activation);}
        catch(error){
          if(!(error instanceof DrawQuotaError))throw error;
          return store.save({key:randomUUID(),activation,rows:[],retryAt:nextAttempt(),minute:0,counts:{}});
        }
      }},body,actor);
    }
    const q=current.value,draw=head(q);
    if(!adminView&&body.id!==draw.publicSlug&&body.id!==draw.shareSlug&&body.id!==draw.id){
      if(body.action==='continue')throw busy();
      return normal();
    }
    const org=await db.get('organizaciones/'+draw.tenantId);
    if(!org?.data.active||org.data.tenantId!==draw.tenantId)throw new AgentError('El sorteo no está disponible.',404);
    if((adminView||body.action==='info')&&Date.now()>=q.retryAt&&!(deferred?.version===current.version&&Date.now()<deferred.until)){
      try{
        if(await sync(db,store,current))return normal();
        if(attempt<3)continue;
        console.warn('draw-queue: revisión pendiente');
        deferred={version:current.version,until:nextAttempt()};
        continue;
      }catch(error){
        // La proyección ya fue validada. Una demora del almacenamiento no
        // debe tumbar la lectura del formulario ni del tablero administrativo.
        const retryAt=nextAttempt();
        deferred={version:current.version,until:retryAt};
        if(error instanceof DrawQuotaError){
          try{
            if(!await store.save({...q,retryAt},current.version))continue;
          }catch{console.warn('draw-queue: no se pudo posponer la sincronización');}
        }else{
          console.warn('draw-queue: sincronización diferida',error instanceof AgentError?error.status:500);
        }
      }
    }
    if(adminView)return {draw:projection(q),entries:q.rows.map(row=>({
      ...row.find(w=>w.path.includes('/participantes/'))!.value as Entry,awaitingStorage:true,
    }))};
    if(body.action==='continue'&&actor?.admin&&body.id===draw.id&&body.tenantId===draw.tenantId&&body.slug===draw.publicSlug)
      return {id:draw.id,slug:draw.publicSlug};
    if(!['info','register','edit','progress','invitation'].includes(body.action))throw busy();
    const pending=new Map([...q.activation,...q.rows.flat()].map(w=>[w.path,w.value]));
    pending.set(q.activation[0].path,projection(q));
    const staged:DrawStorage={
      ...db,
      async pool(path,includePhone){
        const rows=await db.pool(path,includePhone);
        const all=new Map(rows.map(entry=>[entry.id,entry]));
        for(const row of q.rows){
          const entry=row.find(w=>w.path.startsWith(path+'/'))?.value;
          if(entry&&!all.has(entry.id))all.set(entry.id,entry);
        }
        return [...all.values()];
      },
      async get(path){
        const value=pending.get(path);
        if(value)return {data:value,version:current.version};
        if(path==='organizaciones/'+draw.tenantId)return org;
        return db.get(path);
      },
      async commit(writes){
        if(writes[0].path!==q.activation[0].path||writes[0].version!==current.version)throw new AgentError('El registro del sorteo cambió. Actualice la vista.',409);
        if(body.action==='edit'){
          if(!actor?.admin||body.tenantId!==draw.tenantId)throw busy();
          const {awaitingStorage:_,...fields}=writes[0].value;
          const activation=[{...q.activation[0],value:{...fields,registered:draw.registered}},
            ...q.activation.slice(1),...writes.slice(1)];
          if(!await store.save({...q,activation},current.version))throw retry;
          return true;
        }
        const minute=Math.floor(Date.now()/60000);
        const counts=q.minute===minute?{...q.counts}:{};
        if((counts[ipHash]||0)>=30)throw new AgentError('Espere un minuto para enviar otra inscripción.',429);
        counts[ipHash]=(counts[ipHash]||0)+1;
        if(q.rows.length>=650)throw new AgentError('Hay muchas inscripciones pendientes. Inténtalo más tarde.',503);
        const {ticketNumbers,invites}=writes[0].value;
        const activation=[{...q.activation[0],value:{...draw,ticketNumbers,...(invites?{invites}:{})}},...q.activation.slice(1)];
        const written=await store.save({...q,activation,minute,counts,rows:[...q.rows,writes.slice(1)]},current.version);
        if(!written)throw retry;
        return true;
      },
    };
    try{return await communityAction(staged,body,actor);}
    catch(error){if(error!==retry)throw error;}
  }
  throw new AgentError('No se pudo confirmar la versión de la cola. Vuelve a intentarlo.',409);
}
const retry=Symbol('reload-queue');
