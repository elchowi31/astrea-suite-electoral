import {test} from 'node:test';
import assert from 'node:assert/strict';
import {whatsappLeader} from '../src/server/whatsappLeader';
import {encodeFields,decodeFields} from '../src/server/requestAgent';
function fixture(){
 const contacts:any[]=[{id:'registered',tenantId:'a',fullName:'María Torres',phone:'300 123 4567',status:'Activo'},{id:'foreign',tenantId:'b',fullName:'Otro nombre',phone:'+57 3001234567'},{id:'receiver-owner',tenantId:'a',fullName:'Wilson Arias',phone:'573000000000',recordKind:'whatsapp-operator'}];
 const records=new Map<string,any>();let revision=0;
 const fetcher:typeof fetch=async(url,init)=>{
  const path=String(url);if(path.endsWith(':runQuery'))return Response.json(contacts.map(c=>({document:{name:'projects/test/databases/test/documents/lideres/'+c.id,fields:encodeFields(c)}})));
  if(path.endsWith(':commit')){const writes=JSON.parse(String(init?.body)).writes;for(const w of writes){const old=records.get(w.update.name);if(w.currentDocument.exists===false&&old||w.currentDocument.updateTime&&old?.updateTime!==w.currentDocument.updateTime)return Response.json({}, {status:409});records.set(w.update.name,{fields:w.update.fields,updateTime:String(++revision)});}return Response.json({});}
  const key=path.split('/v1/')[1];return Response.json(records.get(key)||{}, {status:records.has(key)?200:404});
 };
 return {contacts,records,identify:whatsappLeader({projectId:'test',databaseId:'test',uid:'operator',tenantId:'a',token:'token',fetcher})};
}
test('registered WhatsApp asks the name once, retains the original request and excludes other tenants',async()=>{
 const f=fixture();assert.match((await f.identify('573001234567','first-message','5 almuerzos mañana en el parque')).reply!,/nombre completo/);
 assert.match((await f.identify('573001234567','wrong-message','Wilson Arias')).reply!,/nombre completo/);
 const verified=await f.identify('573001234567','name-message','Me llamo Maria Torres');assert.equal(verified.leader?.id,'registered');assert.equal(verified.text,'5 almuerzos mañana en el parque');
 assert.equal((await f.identify('573001234567','name-message','Me llamo Maria Torres')).text,verified.text,'replay preserves the captured request');
 const next=await f.identify('573001234567','new-message','10 refrigerios');assert.equal(next.leader?.id,'registered');assert.equal(next.text,'10 refrigerios');assert.equal(next.reply,undefined);
 assert.ok([...f.records.values()].some(r=>decodeFields(r.fields).draft.whatsappIdentity.verified));
});
test('unknown, duplicate, disabled and operator numbers cannot be used as requesting leaders',async()=>{
 const f=fixture();assert.match((await f.identify('573000000000','owner-message','Wilson Arias')).reply!,/no está registrado/);
 assert.match((await f.identify('','opaque-message','María Torres')).reply!,/número verificado/);
 f.contacts.push({...f.contacts[0],id:'duplicate'});assert.match((await f.identify('573001234567','dup-message','María Torres')).reply!,/más de una/);assert.equal(f.records.size,0);
 f.contacts.pop();f.contacts[0].active=false;assert.match((await f.identify('573001234567','inactive-message','María Torres')).reply!,/no está registrado/);
});
