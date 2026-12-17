import {decodeLeader,intakeLeader,invitationFor,leaderOf,leaderToken,personalToken,proofHash} from './drawInvitations.js';
import {defaultPoints,pointProgress,referencePolicy} from '../lib/drawProgress.js';
import {createHash,randomInt} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import {drawPhoneKey} from './drawPhone.js';
import {allocateTickets} from './drawTickets.js';
import {continuedDraw,isDrawEntry,isFreeDraw,type Draw,type Entry} from '../lib/rewardMap.js';
import {nativeDrawId,sorteappDrawId,publicSlug,validPublicId,receiptId,communityPolicy,deliveryForRegistration,teamMemberRole,type NativeDraw,type NativeSignup,type PublicDraw} from '../lib/communityDraws.js';
import type {Change,DrawStorage} from './communityStore.js';

export type Actor={uid:string;admin:boolean};
export type DrawRequest={action:string;id:string;[key:string]:any};
const digest=(value:string)=>createHash('sha256').update(value).digest('hex');
const unavailable=()=>new AgentError('El sorteo no está disponible.',404);
const conflict=()=>new AgentError('Los datos cambiaron. Revise el tablero antes de reintentar.',409);
const text=(value:unknown,max:number)=>{
  if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw new AgentError('Revise los campos del formulario.',422);
  return value.trim().replace(/[\u0000-\u001f\u007f]/g,' ');
};
async function organization(db:DrawStorage,tenantId:string){
  if(typeof tenantId!=='string'||!/^[a-zA-Z0-9_-]{1,120}$/.test(tenantId))throw unavailable();
  const org=await db.get('organizaciones/'+tenantId);
  if(org?.data.active!==true||org.data.tenantId!==tenantId)throw unavailable();
  return org.data.name as string;
}
function scheduledTime(local:unknown){
  if(!local)return '';
  if(typeof local!=='string'||!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local))
    throw new AgentError('Revise la fecha y hora de Colombia.',422);
  const ms=Date.parse(local+':00-05:00');
  if(!Number.isFinite(ms)||new Date(ms-18000000).toISOString().slice(0,16)!==local)
    throw new AgentError('La fecha del sorteo no es válida.',422);
  return new Date(ms).toISOString();
}
function phoneId(raw:unknown){
  const digits=text(raw,26).replace(/[\s+()-]/g,'');
  if(!/^(57)?3\d{9}$/.test(digits))throw new AgentError('Ingrese un celular colombiano de 10 dígitos.',422);
  return '57'+digits.slice(-10);
}
function validateSignup(input:NativeSignup,draw:NativeDraw,now:string){
  if(input.accepted!==true||input.policy!==communityPolicy||typeof input.receipt!=='string'||!receiptId.test(input.receipt))
    throw new AgentError('Revise la autorización de participación.',422);
  const name=text(input.name,150),phone=phoneId(input.phone);
  let delivery;
  try{delivery=deliveryForRegistration(input,now);}
  catch(error){throw new AgentError((error as Error).message,422);}
  const entry:Entry={
    id:drawPhoneKey(draw.id,phone)!,tenantId:draw.tenantId,drawId:draw.id,source:'astrea',kind:'community_free',
    paid:false,entryPrice:0,participant:{name,phone},registeredAt:now,receivedAt:now,
    consent:{accepted:true,purpose:'community_reward_draw',policyVersion:communityPolicy,acceptedAt:now},
    ...(delivery?{delivery}:{}),
  };
  return entry;
}

export function pickWinners(ids:string[],quantity:number,prize:string){
  if(!Number.isInteger(quantity)||quantity<1||quantity>100||quantity>ids.length||new Set(ids).size!==ids.length)
    throw new AgentError('Se necesitan suficientes participantes distintos para entregar todos los premios.',409);
  const pool=[...ids];
  return Array.from({length:quantity},(_,index)=>{
    const chosen=randomInt(index,pool.length);
    [pool[chosen],pool[index]]=[pool[index],pool[chosen]];
    return {entryKey:pool[index],position:index+1,prizeKey:'premio-'+(index+1),prize};
  });
}

export async function communityAction(db:DrawStorage,body:DrawRequest,actor?:Actor,limit?:()=>Promise<void>){
  const {action,id:requested}=body;
  const now=new Date().toISOString();
  if(!['info','register','attribute','progress'].includes(action)&&!actor?.admin)throw new AgentError('Se requiere administración global.',403);
  if(typeof requested!=='string')throw unavailable();
  if(action==='continue'){
    if(!sorteappDrawId.test(requested)||typeof body.slug!=='string'||!publicSlug.test(body.slug))
      throw new AgentError('El enlace debe tener entre 6 y 40 caracteres. Use minúsculas, números y guiones.',422);
    const path='sorteos_bienestar/'+requested;
    const snapshot=await db.get(path);
    const previous=snapshot?.data as Draw|undefined;
    if(!snapshot||!previous||previous.id!==requested||previous.sourceDrawHash!==requested||
      previous.source!=='sorteapp'||previous.tenantId!==body.tenantId||previous.results||!isFreeDraw(previous))throw conflict();
    await organization(db,previous.tenantId);
    const pool=await db.pool(path+'/participantes',true) as Entry[];
    const active=pool.filter(e=>e.status!=='withdrawn');
    if(!active.length||active.length!==body.expected||active.some(e=>!isDrawEntry(e,previous)))throw conflict();
    const phones=active.map(e=>drawPhoneKey(requested,e.participant?.phone)).filter((k):k is string=>!!k);
    if(new Set(phones).size!==phones.length||phones.length>498)
      throw new AgentError('Revise si hay teléfonos repetidos o más de 498 celulares previos antes de continuar.',409);
    const draw={...previous,source:'astrea',kind:'community_free',sorteappKind:previous.kind,
      organizer:text(body.organizer,150),publicTitle:text(body.publicTitle,150),publicSlug:body.slug,
      quantity:1,state:'open',ticketNumbers:allocateTickets(undefined,active.map(e=>e.id)),registered:active.length,continuedBy:actor!.uid,continuedAt:now,updatedAt:now};
    const alias='enlaces_sorteos/'+body.slug;
    if(await db.get(alias))throw new AgentError('El enlace ya existe. Elija otro.',409);
    // Mantener inscritos, sus consentimientos y su organización intactos. Un único premio y resultado.
    if(!await db.commit([
      {path,version:snapshot.version,value:draw},
      {path:alias,value:{id:requested,tenantId:draw.tenantId}},
      ...phones.map(key=>({path:path+'/celulares/'+key,value:{reserved:true}})),
    ]))throw conflict();
    return {id:requested,slug:body.slug};
  }
  if(!validPublicId(requested)||(action==='create'&&!nativeDrawId.test(requested)))throw unavailable();
  const alias=publicSlug.test(requested)?(await db.get('enlaces_sorteos/'+requested))?.data:undefined;
  const id=nativeDrawId.test(requested)?requested:alias?.id;
  if(typeof id!=='string'||(!nativeDrawId.test(id)&&!sorteappDrawId.test(id)))throw unavailable();
  const path='sorteos_bienestar/'+id;
  if(action==='create'){
    const {tenantId,quantity}=body;
    await organization(db,tenantId);
    if(body.paid||body.entryPrice||body.kind&&body.kind!=='community_free')throw new AgentError('Solo se admiten sorteos comunitarios gratuitos.',422);
    if(!Number.isInteger(quantity)||quantity<1||quantity>100)throw new AgentError('Indique de 1 a 100 premios.',422);
    const draw:NativeDraw={id,tenantId,source:'astrea',kind:'community_free',paid:false,entryPrice:0,currency:'COP',
      name:text(body.name,150),prize:text(body.prize,150),scheduledAt:scheduledTime(body.schedule),quantity,state:'open',ticketNumbers:{},registered:0,createdBy:actor!.uid,createdAt:now,updatedAt:now};
    if(!await db.commit([{path,value:draw}])){
      const previous=(await db.get(path))?.data;
      if(previous?.source!=='astrea'||previous.createdBy!==actor!.uid||previous.tenantId!==tenantId||
         previous.prize!==draw.prize||previous.quantity!==quantity||previous.name!==draw.name)throw conflict();
    }
    return {id};
  }
  const readDraw=async()=>{
    const snapshot=await db.get(path);
    if(!snapshot||snapshot.data.id!==id||snapshot.data.source!=='astrea'||snapshot.data.kind!=='community_free'||
       !isFreeDraw(snapshot.data as Draw))throw unavailable();
    if(requested!==id&&((snapshot.data.publicSlug!==requested&&snapshot.data.shareSlug!==requested)||
       snapshot.data.tenantId!==alias?.tenantId))throw unavailable();
    return {draw:snapshot.data as NativeDraw,version:snapshot.version};
  };
  let {draw,version}=await readDraw();
  const tenantId=draw.tenantId,org=await organization(db,tenantId);
  if(action==='info'){
    const info:PublicDraw={organization:draw.organizer||org,name:draw.publicTitle||draw.name,prize:draw.prize,state:draw.state,quantity:draw.quantity,
      ...(draw.pointPlan?{pointPlan:draw.pointPlan}:{}),
      ...(draw.scheduledAt?{scheduledAt:draw.scheduledAt}:{}),
      ...(draw.revealed?{revealed:draw.revealed}:{})};
    return info;
  }
  async function withTickets(current:NativeDraw){
    if(current.ticketNumbers&&Object.keys(current.ticketNumbers).length>=current.registered)return current;
    const entries=(await db.pool(path+'/participantes') as Entry[]).filter(row=>isDrawEntry(row,current));
    if(entries.length!==current.registered)throw conflict();
    return {...current,ticketNumbers:allocateTickets(current.ticketNumbers,entries.map(entry=>entry.id))};
  }
  if(action==='edit'){
    if(!actor?.admin||body.tenantId!==tenantId||draw.results||!['open','closed'].includes(draw.state)||
       body.revision!==(draw.editRevision||0))throw conflict();
    const title=text(body.title,150),prize=text(body.prize,150),quantity=body.quantity;
    if(!Number.isInteger(quantity)||quantity<1||quantity>100)throw new AgentError('Indique de 1 a 100 premios.',422);
    const next:NativeDraw={...await withTickets(draw),name:title,publicTitle:title,prize,quantity,
      scheduledAt:body.schedule===undefined?(draw.scheduledAt||''):scheduledTime(body.schedule),
      ...(continuedDraw(draw)?{sorteappPrize:draw.sorteappPrize||draw.prize}:{}),
      editRevision:body.revision+1,editedBy:actor.uid,editedAt:now,updatedAt:now};
    if(body.pointPlan){
      const {goal,step,reward,extra}=body.pointPlan;
      if(![goal,step].every(n=>Number.isInteger(n)&&n>=1&&n<=9999))throw new AgentError('Usa metas enteras entre 1 y 9999.',422);
      const proposed={goal,step,reward:text(reward,100),extra:text(extra,100)};
      const plan=draw.pointPlan||defaultPoints;
      if(Object.keys(draw.invites||{}).length&&Object.keys(proposed).some(k=>proposed[k as keyof typeof proposed]!==plan[k as keyof typeof plan]))
        throw new AgentError('Ya se otorgaron puntos. Se conservan las condiciones anunciadas.',409);
      next.pointPlan=proposed;
    }
    const changes:Change[]=[{path,version,value:next}];
    if(body.shareSlug&&body.shareSlug!==draw.publicSlug&&body.shareSlug!==draw.shareSlug){
      if(draw.shareSlug||typeof body.shareSlug!=='string'||!publicSlug.test(body.shareSlug))
        throw new AgentError('Use de 6 a 40 letras minúsculas, números o guiones para el enlace.',422);
      const aliasPath='enlaces_sorteos/'+body.shareSlug;
      if(await db.get(aliasPath))throw new AgentError('Ese enlace ya está asignado. Pruebe otro.',409);
      next.shareSlug=body.shareSlug;
      changes.push({path:aliasPath,value:{id,tenantId}});
    }
    if(!await db.commit(changes))throw conflict();
    return {updated:true,revision:next.editRevision};
  }
  const stats='estadisticas_incorporacion/'+id;
  if(action==='invitation'){
    if(!actor?.admin||body.tenantId!==tenantId||draw.state!=='open')throw unavailable();
    const leader=await leaderOf(db,draw,body.leaderId);
    if(!leader)throw new AgentError('Selecciona un líder de esta organización.',422);
    return {token:leaderToken(draw,leader)};
  }
  if(action==='progress'||action==='recognize'){
    let key=body.entryId;
    if(action==='progress'&&!actor?.admin){
      if(typeof body.receipt!=='string'||!receiptId.test(body.receipt))throw unavailable();
      const proof=(await db.get(path+'/comprobantes/'+digest(id+'/'+body.receipt)))?.data;
      if(proof?.tenantId!==tenantId)throw unavailable();
      key=proof.entryId;
    }else if(!actor?.admin||body.tenantId!==tenantId)throw unavailable();
    if(typeof key!=='string'||!sorteappDrawId.test(key)||draw.state==='cancelled')throw unavailable();
    const memberPath=path+'/participantes/'+key;
    const snap=await db.get(memberPath);
    if(!snap||!isDrawEntry(snap.data as Entry,draw))throw unavailable();
    const ticketNumber=draw.ticketNumbers?.[key];
    if(!ticketNumber)throw new AgentError('La boleta aún no tiene número. Solicita la actualización al organizador.',409);
    const points=draw.invites?.[ticketNumber]||0;
    const plan=draw.pointPlan||defaultPoints;
    const {earned}=pointProgress(points,plan);
    const awards=snap.data.recognitions||[];
    if(action==='progress')return {ticketNumber,points,delivered:awards.length,token:personalToken(draw,key)};
    if(!actor?.admin||!earned||body.index!==awards.length||awards.length>=earned)throw conflict();
    const record={at:now,by:actor.uid,threshold:plan.goal+plan.step*awards.length,reward:awards.length?plan.extra:plan.reward};
    if(!await db.commit([{path:memberPath,version:snap.version,value:{...snap.data,recognitions:[...awards,record]}}]))throw conflict();
    return {delivered:awards.length+1};
  }
  if(action==='register'){
    const entry=validateSignup(body as unknown as NativeSignup,draw,now);
    const receipt=path+'/comprobantes/'+digest(id+'/'+body.receipt);
    const entryPath=path+'/participantes/'+entry.id;
    await limit?.();
    for(let attempt=0;attempt<6;attempt++){
      if(attempt)({draw,version}=await readDraw());
      if(draw.tenantId!==tenantId)throw unavailable();
      const existing=await db.get(receipt);
      if(existing?.data.entryId===entry.id){
        const ticketNumber=existing.data.ticketNumber||draw.ticketNumbers?.[entry.id];
        if(existing.data.originProof&&(!body.invitation||existing.data.originProof!==proofHash(draw,'origen',entry.id+'/'+body.invitation)))
          throw new AgentError('Usa la invitación original para recuperar tu comprobante.',409);
        return {registered:true,ticketNumber,...(existing.data.originProof?{origin:body.invitation}:{})};
      }
      if(draw.state!=='open'||draw.results)throw new AgentError('Las inscripciones están cerradas.',409);
      if(existing||await db.get(entryPath)||(continuedDraw(draw)&&await db.get(path+'/celulares/'+entry.id)))throw new AgentError('No se pudo agregar otra inscripción con estos datos. Si ya participó, conserve su comprobante.',409);
      const numbered=await withTickets(draw);
      const {ticket,originProof}=await invitationFor(db,numbered,body.invitation,entry.id);
      const points=ticket?{invites:{...numbered.invites,[ticket]:(numbered.invites?.[ticket]||0)+1}}:{};
      const ticketNumbers=allocateTickets(numbered.ticketNumbers,[entry.id]);
      const ticketNumber=ticketNumbers[entry.id];
      if(await db.commit([
        {path,version,value:{...numbered,...points,ticketNumbers,registered:draw.registered+1,updatedAt:now}},
        {path:entryPath,value:{...entry,ticketNumber}},
        ...(continuedDraw(draw)?[{path:path+'/celulares/'+entry.id,value:{reserved:true}}]:[]),
        {path:receipt,value:{entryId:entry.id,tenantId,registeredAt:now,ticketNumber,...(originProof?{originProof}:{})}},
      ]))return {registered:true,ticketNumber,...(originProof?{origin:body.invitation}:{})};
    }
    throw conflict();
  }
  if(action==='attribute'){
    if(!actor||typeof body.receipt!=='string'||!receiptId.test(body.receipt)||body.voluntary!==true||body.policy!==communityPolicy)
      throw new AgentError('Confirme que desea aportar su referencia voluntaria.',422);
    const profile=(await db.get('usuarios/'+actor.uid))?.data;
    if(!profile||profile.uid!==actor.uid||profile.tenantId!==tenantId||profile.accessVersion!==2||
       profile.active!==true||!teamMemberRole(profile.role))throw new AgentError('Se necesita un alta activa del equipo de la misma organización.',403);
    const receiptPath=path+'/comprobantes/'+digest(id+'/'+body.receipt);
    if(body.referencePolicy!==referencePolicy)throw new AgentError('Revisa y confirma el uso estadístico de tu comprobante.',422);
    const oldPath=path+'/referencias/'+digest(id+'/equipo/'+actor.uid);
    const refPath=stats+'/altas/'+proofHash(draw,'miembro',actor.uid);
    const claimPath=stats+'/canjes/'+proofHash(draw,'comprobante',body.receipt);
    const receipt=await db.get(receiptPath);
    if(!receipt||receipt.data.tenantId!==tenantId||draw.state==='cancelled')throw new AgentError('El comprobante no está disponible.',422);
    const entry=(await db.get(path+'/participantes/'+receipt.data.entryId))?.data as Entry|undefined;
    if(!entry||!isDrawEntry(entry,draw)||!(Date.parse(profile.createdAt)>Date.parse(entry.registeredAt!))||
       Date.parse(profile.createdAt)>Date.now())throw new AgentError('El alta en el equipo debe ser posterior a la inscripción.',422);
    if(await db.get(oldPath)||await db.get(refPath))return {confirmed:true};
    if(receipt.data.used||await db.get(claimPath))throw new AgentError('Esta referencia ya se contabilizó.',409);
    let origin='';
    if(receipt.data.originProof||body.origin){
      if(typeof body.origin!=='string'||receipt.data.originProof!==proofHash(draw,'origen',entry.id+'/'+body.origin))
        throw new AgentError('Copia el comprobante completo, incluida la invitación original.',422);
      origin=decodeLeader(draw,body.origin);
    }
    const intake=await intakeLeader(db,draw,profile);
    const day=(time:string)=>new Date(Date.parse(time)-18000000).toISOString().slice(0,10);
    // Dos reservas independientes. No se escribe nada en la cuenta, la boleta ni la lista de inscritos.
    if(!await db.commit([
      {path:claimPath,value:{used:true}},
      {path:refPath,value:{tenantId,registeredOn:day(entry.registeredAt!),joinedOn:day(profile.createdAt),
        confirmedOn:day(now),origin,intake,voluntary:true,policy:referencePolicy}},
    ]))throw conflict();
    return {confirmed:true};
  }
  if(body.tenantId!==tenantId||draw.results||draw.state==='cancelled')throw conflict();
  if(action==='close'&&draw.state==='open'){
    draw={...draw,state:'closed',closedAt:now,closedBy:actor!.uid};
  }else if(action==='reopen'&&draw.state==='closed'){
    draw={...draw,state:'open'};
  }else if(action==='cancel'&&['open','closed'].includes(draw.state)){
    draw={...draw,state:'cancelled',cancelledBy:actor!.uid};
  }else if(action==='pick'&&draw.state==='closed'){
    if(draw.scheduledAt&&Date.now()<Date.parse(draw.scheduledAt))
      throw new AgentError('Aún no es la hora anunciada. Puede ensayar sin afectar el sorteo.',409);
    const pool=await db.pool(path+'/participantes');
    const ids=pool.filter(item=>isDrawEntry(item as Entry,draw)).map(item=>item.id as string);
    if(ids.length!==draw.registered||body.expected!==draw.registered)throw conflict();
    const winners=pickWinners(ids,draw.quantity,draw.prize);
    const ticketNumbers=allocateTickets(draw.ticketNumbers,ids);
    // La selección se fija una sola vez. El documento que escucha el tablero
    // solo recibe las cifras publicadas, incluso si el presentador se reconecta.
    const live={...draw,ticketNumbers,state:'live',revealed:'',liveStartedAt:now,drawnBy:actor!.uid,updatedAt:now};
    if(!await db.commit([{path,version,value:live},{path:path+'/seleccion/enVivo',value:{tenantId,id,winners,selectedAt:now}}]))throw conflict();
    return {state:'live'};
  }else if(action==='reveal'&&draw.state==='live'){
    const shown=draw.revealed||'';
    if(body.step!==shown.length||shown.length>=draw.quantity*4)throw conflict();
    const sealed=(await db.get(path+'/seleccion/enVivo'))?.data;
    if(!sealed||sealed.id!==id||sealed.tenantId!==tenantId||sealed.winners?.length!==draw.quantity)throw conflict();
    const winners=sealed.winners as ReturnType<typeof pickWinners>;
    const digits=winners.map(winner=>{
      const number=draw.ticketNumbers?.[winner.entryKey];
      if(!number)throw conflict();
      return String(number).padStart(4,'0');
    }).join('');
    if(!digits.startsWith(shown))throw conflict();
    const revealed=digits.slice(0,shown.length+1);
    draw={...draw,revealed};
    if(revealed===digits)
      draw={...draw,state:'drawn',results:{status:'confirmed',revision:1,occurredAt:now,winners}};

  }else throw conflict();
  if(!await db.commit([{path,version,value:{...draw,updatedAt:now}}]))throw conflict();
  return {state:draw.state};
}
