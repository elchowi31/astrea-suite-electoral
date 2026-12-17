import {pointProgress,referencePolicy,routeOf,summarizeConversions} from '../src/lib/drawProgress.ts';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {communityAction,pickWinners} from '../src/server/communityDraws.ts';
import {queuedAction,scheduledSync,type JournalStore,type DrawJournal} from '../src/server/drawQueue.ts';
import {BlobPreconditionFailedError} from '@vercel/blob';
import {sealJournal,openJournal,conditionalWrite} from '../src/server/drawQueueBlob.ts';
import {DrawQuotaError} from '../src/server/communityStore.ts';
import type {DrawStorage,Snapshot} from '../src/server/communityStore.ts';
import {communityPolicy,conversionPercent,nativeDrawPath,type NativeDraw} from '../src/lib/communityDraws.ts';
import {deliveryPoints,isDrawEntry,type Entry} from '../src/lib/rewardMap.ts';
import {prizeRoster,confirmableAward} from '../src/lib/prizeRoster.ts';
import {parseLocation} from '../src/lib/territorialMaps.ts';

async function revealAll(db:DrawStorage,id:string,tenantId:string,total:number){
 for(let step=0;step<total*4;step++){
   const body={action:'reveal',id,tenantId,step};
   await communityAction(db,body,admin);
   await assert.rejects(communityAction(db,body,admin));
 }
}

process.env.DRAW_INVITATION_KEY='b'.repeat(64);
const admin={uid:'qa-admin',admin:true};
const id='astrea-'+'1'.repeat(32),tenantId='qa-community',path='sorteos_bienestar/'+id;
const create={id,tenantId,action:'create',name:'Sorteo ficticio',prize:'Premio de prueba',quantity:2};
const signup=(n:number)=>({id,action:'register',address:'Calle de ejemplo',municipality:'Municipio ficticio',deliveryAccepted:true,phone:'300000000'+n,name:'Ejemplo '+n,accepted:true,receipt:String(n).repeat(32),policy:communityPolicy});
const withGPS={...signup(1),address:undefined,municipality:undefined,location:{source:'device_geolocation',confirmedForDelivery:true,latitude:9.5,longitude:-74,accuracyMeters:8,capturedAt:'2026-01-10T00:00:00Z'}};
function store(){
 const docs=new Map<string,Snapshot>();let version=0;
 function set(key:string,data:Record<string,any>){docs.set(key,{version:String(++version),data:structuredClone(data)});}
 set('organizaciones/'+tenantId,{tenantId,name:'Organización ficticia',active:true});
 const db:DrawStorage={
  async get(key){return structuredClone(docs.get(key)||null);},
  async pool(key){return [...docs].filter(([name])=>name.startsWith(key+'/')).map(([,item])=>item.data);},
  async commit(changes){
    if(!changes.every(item=>item.version===docs.get(item.path)?.version))return false;
    changes.forEach(item=>set(item.path,item.value));return true;
  },
 };
 return {db,docs,set};
}
test('el enlace público solo incluye información pública y la inscripción requiere permiso',async()=>{
 const {db,set}=store();
 assert.equal(nativeDrawPath('/sorteos/'+id),id);assert.equal(nativeDrawPath('/sorteos/otra'),undefined);
 await assert.rejects(communityAction(db,create),/administración/);
 await assert.rejects(communityAction(db,{...create,entryPrice:12},admin),/gratuitos/);
 await assert.rejects(communityAction(db,{...create,quantity:0},admin),/premios/);
 await communityAction(db,create,admin);
 await assert.rejects(communityAction(db,{...signup(1),accepted:false}),/autorización/);
 await assert.rejects(communityAction(db,{...withGPS,deliveryAccepted:false}),/Autorice/);
 await assert.rejects(communityAction(db,{...withGPS,location:{...withGPS.location,confirmedForDelivery:false}}),/ubicación/);
 await assert.rejects(communityAction(db,{...withGPS,location:{...withGPS.location,latitude:999}}),/ubicación/);
 await assert.rejects(communityAction(db,{...signup(1),address:''}),/lugar de entrega/);
 await assert.rejects(communityAction(db,{...signup(1),municipality:''}),/lugar de entrega/);
 await assert.rejects(communityAction(db,{...withGPS,location:undefined}),/lugar de entrega/);
 await communityAction(db,withGPS);
 await communityAction(db,{...withGPS,phone:'+57 300 000 0001'});
 await assert.rejects(communityAction(db,{...signup(2),phone:withGPS.phone}),/otra inscripción/);
 await communityAction(db,signup(2));
 const data=await communityAction(db,{id,action:'info'});
 assert.deepEqual(data,{organization:'Organización ficticia',name:create.name,prize:create.prize,quantity:2,state:'open'});
 const draw=(await db.get(path))!.data as NativeDraw;
 const entries=await db.pool(path+'/participantes') as Entry[];
 assert.equal(draw.registered,2);assert.equal(entries.length,2);
 assert.equal(entries.every(e=>isDrawEntry(e,draw)),true);
 assert.equal(deliveryPoints(entries).length,1);
 assert.equal(isDrawEntry({...entries[0],source:'sorteapp'},draw),false);
 set('organizaciones/'+tenantId,{tenantId,active:false});
 await assert.rejects(communityAction(db,signup(3)),/disponible/);
});
test('cierres y resultados son atómicos, sin repetición de participantes ni segundo sorteo',async()=>{
 const {db}=store();
 const op=(action:string)=>communityAction(db,{id,action,tenantId,expected:3},admin);
 await communityAction(db,create,admin);
 await Promise.all([1,2,3].map(n=>communityAction(db,signup(n))));
 await assert.rejects(op('pick'));
 await assert.rejects(communityAction(db,{id,action:'close',tenantId:'otra'},admin));
 await op('close');await assert.rejects(communityAction(db,signup(4)),/cerradas/);
 await op('reopen');await op('close');
 const result=await Promise.allSettled([op('pick'),op('pick')]);
 assert.equal(result.filter(x=>x.status==='fulfilled').length,1);
 await assert.rejects(op('reopen'));await assert.rejects(op('cancel'));await assert.rejects(op('pick'));
 await revealAll(db,id,tenantId,2);
 const draw=(await db.get(path))!.data as NativeDraw;
 const roster=prizeRoster(draw,await db.pool(path+'/participantes') as Entry[],[]);
 assert.equal(roster.winners,2);assert.equal(roster.members.length,3);
 assert.equal(new Set(draw.results!.winners.map(item=>item.entryKey)).size,2);
 const member=roster.members.find(item=>item.prizes.length)!;
 assert.equal(confirmableAward(draw,member.entry,draw,member.prizes[0],false).position,member.prizes[0].position);
 assert.throws(()=>confirmableAward(draw,member.entry,draw,member.prizes[0],true));
 assert.throws(()=>pickWinners(['a'],2,'Premio'));
});
test('el alta es voluntaria, posterior, de la misma organización, una sola vez y sin datos personales en el contador',async()=>{
 const {db,set}=store();
 await communityAction(db,create,admin);
 await communityAction(db,signup(1));await communityAction(db,signup(2));
 await new Promise(resolve=>setTimeout(resolve,5));
 const member={uid:'usuario1',admin:false};
 const profile={uid:member.uid,tenantId,active:true,role:'LiderVeredal',accessVersion:2,createdAt:new Date().toISOString()};
 const ref={id,receipt:signup(1).receipt,action:'attribute',referencePolicy,voluntary:true,policy:communityPolicy};
 const entries=()=>db.pool('estadisticas_incorporacion/'+id+'/altas');
 assert.deepEqual(await entries(),[]);
 await assert.rejects(communityAction(db,ref));
 for(const diff of [{active:false},{tenantId:'otra'},{role:'Consulta'},{createdAt:'2001-01-01T00:00:00Z'}]){
   set('usuarios/'+member.uid,{...profile,...diff});
   await assert.rejects(communityAction(db,ref,member));
 }
 set('usuarios/'+member.uid,profile);
 await assert.rejects(communityAction(db,{...ref,voluntary:false},member));
 await assert.rejects(communityAction(db,{...ref,receipt:'7'.repeat(32)},member));
 await communityAction(db,ref,member);await communityAction(db,ref,member);
 await communityAction(db,{...ref,receipt:signup(2).receipt},member);
 set('usuarios/otro',{...profile,uid:'otro'});
 await assert.rejects(communityAction(db,ref,{...member,uid:'otro'}));
 const rows=await entries();
 assert.equal(rows.length,1);
 assert.deepEqual(Object.keys(rows[0]).sort(),['confirmedOn','intake','joinedOn','origin','policy','registeredOn','tenantId','voluntary']);
 assert.equal(conversionPercent(1,2),'50 %');assert.equal(conversionPercent(0,0),'—');
});
test('un sorteo externo no se puede modificar como propio ni aceptar inscripciones nativas',async()=>{
 const {db,set}=store();
 set(path,{...create,id,source:'sorteapp',kind:'community_free',paid:false,entryPrice:0});
 await assert.rejects(communityAction(db,signup(1)));
 await assert.rejects(communityAction(db,{action:'cancel',id,tenantId},admin));
});
test('coordenadas opcionales del líder admiten un par o ningún valor',()=>{
 assert.equal(parseLocation('',''),undefined);
 assert.throws(()=>parseLocation('9.5',''));
 assert.throws(()=>parseLocation('92','-74'));
 assert.deepEqual(parseLocation('9.5','-74'),{latitude:9.5,longitude:-74});
});

test('continuar el mismo sorteo conserva registros y su finalidad, protege el alias y reúne las dos fuentes',async()=>{
 const {db,set}=store(),legacy='a'.repeat(64),slug='plancha',oldPath='sorteos_bienestar/'+legacy;
 const draw={id:legacy,tenantId,source:'sorteapp',sourceDrawHash:legacy,kind:'employee_wellbeing_free',
   name:'Sorteo anterior',prize:'Plancha',paid:false,entryPrice:0};
 const first={id:'b'.repeat(64),drawId:legacy,source:'sorteapp',tenantId,kind:draw.kind,paid:false,entryPrice:0,
   participant:{name:'Ejemplo',phone:'573000000001'},consent:{accepted:true,purpose:'employee_reward_draw'}};
 const original=oldPath+'/participantes/'+first.id;
 set(oldPath,draw);set(original,first);
 const activate={id:legacy,action:'continue',slug,publicTitle:'Inscripción de ensayo',organizer:'Responsable de prueba',tenantId,expected:1};
 const view=()=>communityAction(db,{action:'info',id:slug});
 assert.equal(nativeDrawPath('/sorteos/'+slug),slug);
 await assert.rejects(view());
 await assert.rejects(communityAction(db,activate));
 for(const diff of [{tenantId:'otro'},{slug:'../privado'},{expected:2},{organizer:''}]){
   await assert.rejects(communityAction(db,{...activate,...diff},admin));
 }
 set(oldPath,{...draw,results:{status:'confirmed'}});
 await assert.rejects(communityAction(db,activate,admin));set(oldPath,draw);
 await communityAction(db,activate,admin);
 await assert.rejects(communityAction(db,activate,admin));
 assert.deepEqual(await view(),{name:activate.publicTitle,organization:activate.organizer,prize:draw.prize,quantity:1,state:'open'});
 assert.deepEqual((await db.get(original))?.data,first);
 await assert.rejects(communityAction(db,{...signup(1),id:slug}),/otra inscripción/);
 await communityAction(db,{...signup(2),id:slug});
 const current=(await db.get(oldPath))!.data as NativeDraw;
 const entries=await db.pool(oldPath+'/participantes') as Entry[];
 assert.equal(current.registered,2);assert.equal(prizeRoster(current,entries,[]).members.length,2);
 assert.equal(isDrawEntry({...first,consent:{...first.consent,acceptedAt:'',policyVersion:'',purpose:'community_reward_draw'}},current),false);
 for(const action of ['close','pick'])await communityAction(db,{action,id:slug,expected:2,tenantId},admin);
 await revealAll(db,slug,tenantId,1);
 assert.equal((await db.get(oldPath))!.data.results.winners.length,1);
 set('enlaces_sorteos/'+slug,{id:legacy,tenantId:'otro'});
 await assert.rejects(view());
});

test('cola privada conserva la primera alta, rechaza duplicados y recupera una única vez con fallo de confirmación',async()=>{
 const {db,set,docs}=store(),legacy='c'.repeat(64),slug='plancha',previous='sorteos_bienestar/'+legacy;
 const base={id:legacy,tenantId,source:'sorteapp',sourceDrawHash:legacy,kind:'employee_wellbeing_free',
   name:'Anterior',prize:'Plancha',paid:false,entryPrice:0};
 set(previous,base);
 const first={id:'b'.repeat(64),drawId:legacy,source:'sorteapp',tenantId,kind:base.kind,paid:false,entryPrice:0,
   participant:{name:'Ejemplo anterior',phone:'573000000001'},consent:{accepted:true,purpose:'employee_reward_draw'}};
 set(previous+'/participantes/'+first.id,first);
 const key=Buffer.alloc(32,21);
 let data:Buffer|undefined,revision=0,full=true,miss=true;
 const journal:JournalStore={
   async read(){return data?{version:String(revision),value:openJournal(data,key)}:null;},
   async save(q:DrawJournal,v){
     if(v!==(data?String(revision):undefined))return false;
     data=sealJournal(q,key);revision++;return true;
   },
   async clear(v){
     if(miss){miss=false;throw new Error('interrupción');}
     if(String(revision)!==v)return false;
     data=undefined;return true;
   }
 };
 const wrapped={...db,commit:async(changes:any[])=>{if(full)throw new DrawQuotaError();return db.commit(changes);}};
 const call=(body:any,user?:typeof admin)=>queuedAction(wrapped,journal,body,user,'test-ip',async()=>{});
 const start={id:legacy,action:'continue',slug,publicTitle:'Título de prueba',organizer:'Organización ficticia',tenantId,expected:1};
 const signupQueued=(n:number)=>call({...signup(n),id:slug});
 const pending=()=>call({action:'pending'},admin) as Promise<any>;
 const open=()=>call({id:slug,action:'info'});
 await assert.rejects(call(start));
 await assert.rejects(call({action:'pending'}));
 assert.equal(data,undefined);
 await call(start,admin);
 // La continuación publicada antes de existir la numeración aún no tiene contador.
 const prior=(await journal.read())!;
 delete prior.value.activation[0].value.ticketNumbers;
 prior.value.retryAt=0;
 await journal.save(prior.value,prior.version);
 assert.deepEqual(await open(),{name:start.publicTitle,organization:start.organizer,prize:base.prize,quantity:1,state:'open'});
 assert.equal((await pending()).draw.registered,1);
 const edit={action:'edit',id:slug,title:'Kit completo',prize:'Cuatro artículos',quantity:1,tenantId,shareSlug:'kit-prueba',revision:0};
 await assert.rejects(call(edit));
 await assert.rejects(call({...edit,tenantId:'otro'},admin));
 await assert.rejects(call({...edit,shareSlug:'../inseguro'},admin));
 await call(edit,admin);
 await assert.rejects(call(edit,admin));
 assert.deepEqual(await open(),await call({action:'info',id:edit.shareSlug}));
 assert.equal((await pending()).draw.registered,1);
 const existingNumber=(await pending()).draw.ticketNumbers[first.id];
 assert.ok(existingNumber>=1&&existingNumber<=9999);
 await assert.rejects(signupQueued(1),/otra inscripción/);
 const previousProgress=()=>call({action:'progress',id:slug,tenantId,entryId:first.id},admin) as Promise<any>;
 const invitation=(await previousProgress()).token;
 const registrations=await Promise.all([signupQueued(2),call({...signup(3),id:edit.shareSlug,invitation})]) as any[];
 assert.equal((await previousProgress()).points,1);
 assert.equal((await call({action:'progress',id:slug,receipt:signup(3).receipt}) as any).points,0);
 const assigned=[existingNumber,...registrations.map(r=>r.ticketNumber)].sort();
 assert.equal(new Set(assigned).size,3);
 assert.ok(assigned.every(n=>n>=1&&n<=9999));
 assert.deepEqual(await signupQueued(2),registrations[0]);
 await call({...edit,revision:1,title:'Kit final'},admin);
 await assert.rejects(call({id:slug,action:'close',tenantId},admin),/pendientes/);
 const pendingView=await pending();
 assert.equal(pendingView.entries.length,2);
 assert.equal(pendingView.draw.registered,3);
 assert.ok(pendingView.entries.every((e:Entry)=>e.awaitingStorage&&isDrawEntry(e,pendingView.draw)));
 assert.equal(data!.includes('Calle de ejemplo'),false);
 assert.equal(JSON.stringify(openJournal(data!,key)).includes(signup(2).receipt),false);
 assert.throws(()=>openJournal(data!,Buffer.alloc(32,9)));
 assert.equal(docs.get(previous)!.data.source,'sorteapp');
 const due=async()=>{const current=(await journal.read())!;await journal.save({...current.value,retryAt:0},current.version);};
 await due();await pending();
 assert.equal((await journal.read())!.value.rows.length,2);
 full=false;await due();
 assert.equal((await pending()).draw.registered,3);
 assert.equal(docs.get(previous)!.data.registered,3);
 await scheduledSync(wrapped,journal);
 assert.equal((await pending()).entries.length,0);assert.equal(data,undefined);
 assert.equal((await previousProgress()).points,1);
 assert.equal((await db.pool(previous+'/participantes')).length,3);
 assert.equal((await db.pool(previous+'/comprobantes')).length,2);
 assert.equal((await open() as any).organization,start.organizer);
 assert.deepEqual(await open(),await call({action:'info',id:edit.shareSlug}));
 assert.equal((await open() as any).name,'Kit final');
 assert.equal((await open() as any).prize,'Cuatro artículos');
 assert.equal((await db.get(previous))!.data.sorteappPrize,base.prize);
 const members=prizeRoster(docs.get(previous)!.data as NativeDraw,await db.pool(previous+'/participantes') as Entry[],[]).members;
 assert.deepEqual(members.map(m=>m.entry.ticketNumber).sort(),assigned);
 assert.deepEqual(await signupQueued(2),registrations[0]);
 assert.equal(docs.get(previous)!.data.registered,3);
 await call({id:slug,action:'close',tenantId},admin);
 assert.equal(docs.get(previous)!.data.state,'closed');
});

test('el editor conserva los enlaces y los números, y queda bloqueado al realizar el sorteo',async()=>{
 const {db}=store();
 await communityAction(db,create,admin);
 const first=await communityAction(db,signup(1)) as any;
 assert.ok(first.registered&&first.ticketNumber>=1&&first.ticketNumber<=9999);
 const edit={action:'edit',id,title:'Kit de prueba',prize:'Artículos de prueba',quantity:1,tenantId,shareSlug:'kit-ensayo',revision:0};
 for(const diff of [{tenantId:'incorrecto'},{quantity:0},{quantity:1.5},{title:'  '},{prize:''},{revision:2}]){
   await assert.rejects(communityAction(db,{...edit,...diff},admin));
 }
 await assert.rejects(communityAction(db,edit));
 await communityAction(db,edit,admin);
 await assert.rejects(communityAction(db,edit,admin));
 assert.deepEqual(await communityAction(db,{id,action:'info'}),await communityAction(db,{id:edit.shareSlug,action:'info'}));
 assert.deepEqual(await communityAction(db,{...signup(1),id:edit.shareSlug}),first);
 const second=await communityAction(db,{...signup(2),id:edit.shareSlug}) as any;
 assert.ok(second.registered&&second.ticketNumber!==first.ticketNumber);
 await communityAction(db,{action:'close',tenantId,id},admin);
 await communityAction(db,{action:'pick',tenantId,id,expected:2},admin);
 await assert.rejects(communityAction(db,{...edit,revision:1},admin));
 await revealAll(db,id,tenantId,1);
 const winners=(await db.get(path))!.data.results.winners;
 assert.equal(winners.length,1);assert.equal(winners[0].prize,edit.prize);
});

test('sala en vivo solo muestra las cifras publicadas, conserva ceros e impide adelantar, repetir o reabrir',async()=>{
 const {db,set}=store();
 const schedule='2099-12-29T19:00';
 await communityAction(db,{...create,quantity:1,schedule},admin);
 await communityAction(db,signup(1));
 const info=async()=>await communityAction(db,{id,action:'info'}) as any;
 const act=(action:string,extra={})=>communityAction(db,{id,tenantId,action,expected:1,...extra},admin);
 assert.equal((await info()).scheduledAt,'2099-12-30T00:00:00.000Z');
 await act('close');await assert.rejects(act('pick'),/hora/);
 await act('edit',{title:'Kit de prueba',prize:'Uno',quantity:1,schedule:'2020-12-29T19:00',revision:0});
 const entryId=(await db.pool(path+'/participantes'))[0].id;
 set(path,{...(await db.get(path))!.data,ticketNumbers:{[entryId]:72}});
 await act('pick');
 assert.equal((await info()).state,'live');
 assert.equal((await info()).revealed,undefined);
 assert.equal((await db.get(path))!.data.results,undefined);
 for(const action of ['pick','cancel','reopen','edit'])await assert.rejects(act(action));
 await assert.rejects(act('reveal',{step:3}));
 await assert.rejects(communityAction(db,{action:'reveal',id,tenantId,step:0}));
 const attempts=await Promise.allSettled([act('reveal',{step:0}),act('reveal',{step:0})]);
 assert.equal(attempts.filter(r=>r.status==='fulfilled').length,1);
 for(let step=1;step<4;step++){
   const data=await info();
   assert.equal(data.state,'live');assert.equal(data.revealed,'0072'.slice(0,step));
   assert.equal(data.ticketNumbers,undefined);assert.equal(data.winners,undefined);assert.equal(data.results,undefined);
   await act('reveal',{step});
 }
 assert.equal((await info()).state,'drawn');assert.equal((await info()).revealed,'0072');
 assert.equal((await db.get(path))!.data.results.winners[0].entryKey,entryId);
 await assert.rejects(act('reveal',{step:4}));
});

test('normaliza ETags equivalentes sin sobrescribir una inscripción concurrente',async()=>{
 const seen:(string|undefined)[]=[];
 const write=async(tag?:string)=>{seen.push(tag);if(tag!=='A')throw new BlobPreconditionFailedError();};
 assert.equal(await conditionalWrite('"A"',write,async()=>'A'),true);
 assert.deepEqual(seen,['"A"','A']);
 seen.length=0;
 assert.equal(await conditionalWrite('"A"',write,async()=>'B'),false);
 assert.deepEqual(seen,['"A"']);
});

test('puntos solo por inscripciones directas, sin boletas extra y con entregas únicas por nivel',async()=>{
 const {db,docs}=store();
 await communityAction(db,create,admin);
 await communityAction(db,signup(1));
 const progress={id,action:'progress',receipt:signup(1).receipt};
 const first=await communityAction(db,progress) as any;
 const invitation=first.token;
 assert.match(invitation,/^p\d{4}[a-f0-9]{32}$/);
 assert.equal(first.points,0);
 await assert.rejects(communityAction(db,{...progress,receipt:'8'.repeat(32)}));
 await assert.rejects(communityAction(db,{...signup(2),invitation:invitation+'f'}));
 const key=(await db.pool(path+'/participantes'))[0].id;
 const recognize={action:'recognize',id,tenantId,entryId:key,index:0};
 await assert.rejects(communityAction(db,recognize,admin));
 for(let n=2;n<=16;n++){
   const body={...signup(2),phone:'300001'+String(n).padStart(4,'0'),receipt:n.toString(16).padStart(32,'0'),invitation};
   await communityAction(db,body);await communityAction(db,body);
   await assert.rejects(communityAction(db,{...body,receipt:'f'.repeat(32)}));
 }
 const total=await communityAction(db,progress) as any;
 assert.equal(total.points,15);assert.equal(total.ticketNumber,first.ticketNumber);
 assert.deepEqual(Object.keys(total).sort(),['delivered','points','ticketNumber','token']);
 assert.equal(docs.get(path)!.data.registered,16);
 assert.equal(Object.keys(docs.get(path)!.data.ticketNumbers).length,16);
 for(const [n,earned,next] of [[0,0,10],[9,0,10],[10,1,15],[14,1,15],[15,2,20],[20,3,25]]){
   assert.deepEqual(pointProgress(n),{earned,next,remaining:next-n});
 }
 await assert.rejects(communityAction(db,{id,tenantId,action:'edit',title:'Nuevo',prize:'Kit',quantity:1,revision:0,
   pointPlan:{goal:15,step:3,reward:'Meta',extra:'Adicional'}},admin),/otorgaron/);
 await assert.rejects(communityAction(db,recognize));
 await assert.rejects(communityAction(db,{...recognize,tenantId:'otra'},admin));
 await communityAction(db,recognize,admin);
 await assert.rejects(communityAction(db,recognize,admin));
 await communityAction(db,{...recognize,index:1},admin);
 await assert.rejects(communityAction(db,{...recognize,index:2},admin));
 assert.equal((await communityAction(db,progress) as any).delivered,2);
 assert.equal(docs.get(path)!.data.results,undefined);
});
test('el enlace de líder solo se compara tras autorización, con historial del alta y sin copiar identidades',async()=>{
 const {db,set,docs}=store();
 await communityAction(db,create,admin);
 for(const key of ['lider-1','lider-2','otro'])set('lideres/'+key,{id:key,tenantId:key==='otro'?'otro-tenant':tenantId});
 const invite={id,action:'invitation',tenantId,leaderId:'lider-1'};
 await assert.rejects(communityAction(db,invite));
 await assert.rejects(communityAction(db,{...invite,leaderId:'otro'},admin));
 const {token}=await communityAction(db,invite,admin) as any;
 const other=(await communityAction(db,{...invite,leaderId:'lider-2'},admin) as any).token;
 assert.ok(!token.includes('lider-1'));
 await assert.rejects(communityAction(db,{...signup(1),invitation:token+'ab'}));
 const stats='estadisticas_incorporacion/'+id+'/altas';
 for(let n=1;n<=4;n++){
   const body={...signup(n),invitation:n<4?token:''};
   const result=await communityAction(db,body) as any;
   assert.equal(result.origin,n<4?token:undefined);
 }
 const before=JSON.stringify([...docs].filter(([k])=>k.startsWith(path)));
 assert.ok(!before.includes('lider-1')&&!before.includes(token));
 assert.equal((await db.pool(stats)).length,0);
 await new Promise(resolve=>setTimeout(resolve,5));
 for(let n=1;n<=4;n++){
   const uid='member-'+n,member={uid,admin:false},createdAt=new Date().toISOString();
   set('usuarios/'+uid,{uid,tenantId,active:true,role:'Operador',accessVersion:2,assignedLeaderId:'lider-2',createdAt,intakeAuditId:'audit-'+n});
   set('auditoria/audit-'+n,{entity:'usuarios',entityId:uid,tenantId,action:'create',createdAt,intakeLeaderId:['','lider-1','lider-2','otro','lider-2'][n]});
   const ref={id,receipt:signup(n).receipt,action:'attribute',voluntary:true,policy:communityPolicy,referencePolicy,origin:n<4?token:''};
   await assert.rejects(communityAction(db,{...ref,origin:other},member));
   await assert.rejects(communityAction(db,{...ref,referencePolicy:undefined},member));
   await assert.rejects(communityAction(db,{...ref,voluntary:false},member));
   await communityAction(db,ref,member);
 }
 const rows=await db.pool(stats) as any[];
 assert.deepEqual(rows.map(routeOf),['Mismo líder','Otro líder','Sin líder de alta','Sin enlace de líder']);
 assert.equal(summarizeConversions([...rows,rows[0]]).counts.get('Mismo líder'),2);
 assert.ok(!JSON.stringify(rows).includes('member-'));
 assert.equal(JSON.stringify([...docs].filter(([k])=>k.startsWith(path))),before);
});
