import {test} from 'node:test';
import assert from 'node:assert/strict';
import {communityAction,pickWinners} from '../src/server/communityDraws.ts';
import type {DrawStorage,Snapshot} from '../src/server/communityStore.ts';
import {communityPolicy,conversionPercent,nativeDrawPath,type NativeDraw} from '../src/lib/communityDraws.ts';
import {deliveryPoints,isDrawEntry,type Entry} from '../src/lib/rewardMap.ts';
import {prizeRoster,confirmableAward} from '../src/lib/prizeRoster.ts';
import {parseLocation} from '../src/lib/territorialMaps.ts';

const admin={uid:'qa-admin',admin:true};
const id='astrea-'+'1'.repeat(32),tenantId='qa-community',path='sorteos_bienestar/'+id;
const create={id,tenantId,action:'create',name:'Sorteo ficticio',prize:'Premio de prueba',quantity:2};
const signup=(n:number)=>({id,action:'register',phone:'300000000'+n,name:'Ejemplo '+n,accepted:true,receipt:String(n).repeat(32),policy:communityPolicy});
const withGPS={...signup(1),deliveryAccepted:true,location:{source:'device_geolocation',confirmedForDelivery:true,latitude:9.5,longitude:-74,accuracyMeters:8,capturedAt:'2026-01-10T00:00:00Z'}};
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
 await assert.rejects(communityAction(db,{...withGPS,location:{...withGPS.location,confirmedForDelivery:false}}),/punto/);
 await assert.rejects(communityAction(db,{...withGPS,location:{...withGPS.location,latitude:999}}),/punto/);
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
 const ref={id,receipt:signup(1).receipt,action:'attribute',voluntary:true,policy:communityPolicy};
 const entries=()=>db.pool(path+'/referencias');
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
 assert.deepEqual(Object.keys(rows[0]).sort(),['confirmedAt','policy','tenantId','voluntary']);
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
