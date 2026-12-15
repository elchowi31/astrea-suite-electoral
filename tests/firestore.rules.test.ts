import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, query, setDoc, updateDoc, where, writeBatch, serverTimestamp, deleteDoc, and, or } from 'firebase/firestore';
import {automaticRoute} from '../src/lib/movementTracking';
import {buildDemoBundle} from '../src/data/demoSeed';
import type {UserProfile,UserRole} from '../src/types';

const enabled = !!process.env.FIRESTORE_EMULATOR_HOST;
let env: RulesTestEnvironment;
before(async()=>{
  if (!enabled) return;
  const [host, port] = process.env.FIRESTORE_EMULATOR_HOST!.split(':');
  env=await initializeTestEnvironment({projectId:'demo-astrea',firestore:{host,port:Number(port),rules:readFileSync('firestore.rules','utf8')}});
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    for (const tenantId of ['team-a','team-b']) await setDoc(doc(db,'organizaciones',tenantId),{tenantId,active:true});
    for (const [uid,role,tenantId,active,accessVersion] of [['admin','AdminTenant','team-a',true,2],['operator','Operador','team-a',true,2],['reader','Consulta','team-a',true,2],['other','AdminTenant','team-b',true,2],['inactive','Operador','team-a',false,2],['legacy','AdminTenant','team-a',true,1],['mayor','Alcalde','team-a',true,2]] as const)
      await setDoc(doc(db,'usuarios',uid),{uid,email:`${uid}@test.invalid`,displayName:uid,role,tenantId,active,accessVersion});
  });
});
after(async()=>{if (env) await env.cleanup();});
const check=(name:string,fn:()=>Promise<void>)=>test(name,{skip:!enabled},fn);
const dbFor=(uid:string)=>env.authenticatedContext(uid,{email:`${uid}@test.invalid`}).firestore();

check('No se pueden consultar o registrar permisos sin una encuesta accesible',async()=>{
  const global=env.authenticatedContext('global',{admin:true,email:'global@test.invalid'}).firestore();
  const path='permisos_seguimiento_encuesta/team-a--enc-prueba--kobo-12';
  for(const key of [path,path+'/historial/1']){
    await assertSucceeds(setDoc(doc(global,key),{tenantId:'team-a',state:'active',revision:1}));
    await assertSucceeds(getDoc(doc(global,key)));
    for(const uid of ['admin','other','operator','reader']){
      const db=dbFor(uid);
      await assertFails(getDoc(doc(db,key)));
      await assertFails(setDoc(doc(db,key),{tenantId:'team-a',state:'active',revision:2}));
    }
  }
});

check('Territorial goals persist separately from leader targets, require revisions and isolate personal demo goals',async()=>{
 const admin=dbFor('admin'),id='team-a--territorial--real--cesar--astrea',base={id,tenantId:'team-a',department:'Cesar',municipality:'Astrea',mode:'real',ownerId:'admin',targetVotes:500,revision:1,updatedAt:'2026-11-17',updatedBy:'admin'};
 await assertSucceeds(setDoc(doc(admin,'metas_territoriales',id),base));
 await assertSucceeds(updateDoc(doc(admin,'metas_territoriales',id),{targetVotes:750,revision:2}));
 const saved=await assertSucceeds(getDoc(doc(admin,'metas_territoriales',id)));if(saved.data()?.targetVotes!==750)throw Error('Target not preserved');
 await assertFails(updateDoc(doc(admin,'metas_territoriales',id),{targetVotes:900,revision:2}));
 await assertFails(updateDoc(doc(admin,'metas_territoriales',id),{targetVotes:-1,revision:3}));
 await assertFails(updateDoc(doc(admin,'metas_territoriales',id),{municipality:'Other',revision:3}));
 for(const uid of ['operator','reader','other','inactive'])await assertFails(updateDoc(doc(dbFor(uid),'metas_territoriales',id),{targetVotes:900,revision:3,updatedBy:uid}));
 const demoId='team-a--territorial--demo--admin--astrea';await assertSucceeds(setDoc(doc(admin,'metas_territoriales',demoId),{...base,id:demoId,mode:'demo'}));
 await assertFails(getDoc(doc(dbFor('operator'),'metas_territoriales',demoId)));await assertFails(getDoc(doc(dbFor('other'),'metas_territoriales',id)));
 await assertSucceeds(getDocs(query(collection(admin,'metas_territoriales'),where('tenantId','==','team-a'),where('mode','==','demo'),where('ownerId','==','admin'))));
});
check('Form designs are private to the owner and tenant with optimistic revisions',async()=>{
 const id='team-a--form-check',admin=dbFor('admin'),row={id,tenantId:'team-a',ownerId:'admin',kind:'form-design',name:'Administrative form',mimeType:'application/vnd.astrea.form-design',category:'Diseño de formulario',summary:'Draft',syncedAt:'2026-11-17',revision:1,design:{title:'Registration',description:'Purpose',questions:[{id:'12345678',title:'Contact',type:'short',required:true,options:[],help:''}]},reviewed:false};
 await assertSucceeds(setDoc(doc(admin,'formularios_diseno',id),row));await assertSucceeds(updateDoc(doc(admin,'formularios_diseno',id),{revision:2,reviewed:true}));
 await assertSucceeds(getDocs(query(collection(admin,'formularios_diseno'),where('tenantId','==','team-a'),where('ownerId','==','admin'))));
 for(const uid of ['operator','other','reader']){await assertFails(getDoc(doc(dbFor(uid),'formularios_diseno',id)));await assertFails(updateDoc(doc(dbFor(uid),'formularios_diseno',id),{revision:3,ownerId:uid}));}
 await assertFails(updateDoc(doc(admin,'formularios_diseno',id),{revision:2}));await assertFails(updateDoc(doc(admin,'formularios_diseno',id),{revision:3,accessToken:'forbidden'}));
});
check('Candidatos consultan solo encuestas propias o asignadas y AdminTenant supervisa su tenant',async()=>{
  const id='team-a--enc-candidato',key=id+'--kobo-123';
  const survey={id,tenantId:'team-a',ownerId:'admin',title:'Asignación',status:'cerrada',source:'kobo',candidateId:'c1',
    definition:{questions:[{name:'q1'}]},excludedIds:[],revision:1,createdAt:'2026-12-13',updatedAt:'2026-12-13'};
  const permit={tenantId:'team-a',surveyId:id,externalId:'123',recordedBy:'admin',state:'active',revision:1};
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    for(const c of ['c1','c2']){
      await setDoc(doc(db,'candidatos',c),{id:c,tenantId:'team-a'});
      await setDoc(doc(db,'usuarios',c),{uid:c,role:'Alcalde',assignedCandidateId:c,tenantId:'team-a',active:true,accessVersion:2});
    }
    await setDoc(doc(db,'encuestas',id),survey);
    await setDoc(doc(db,'respuestas_encuesta',key),{tenantId:'team-a',surveyId:id,source:'kobo'});
    await setDoc(doc(db,'encuestas',id,'seguimiento','configuracion'),{active:true});
  });
  const admin=dbFor('admin'),one=dbFor('c1'),two=dbFor('c2');
  const collectionName='permisos_seguimiento_encuesta';
  await assertSucceeds(setDoc(doc(admin,collectionName,key),permit));
  for(const path of ['encuestas/'+id,'respuestas_encuesta/'+key,collectionName+'/'+key,'encuestas/'+id+'/seguimiento/configuracion']){
    for(const db of [one,admin])await assertSucceeds(getDoc(doc(db,path)));
    for(const db of [two,dbFor('operator'),dbFor('other'),dbFor('reader')])await assertFails(getDoc(doc(db,path)));
  }
  const list=(db:ReturnType<typeof dbFor>,uid:string)=>getDocs(query(collection(db,'encuestas'),and(where('tenantId','==','team-a'),
    or(where('ownerId','==',uid),where('candidateId','==',uid)))));
  await assertSucceeds(list(one,'c1'));
  await assertSucceeds(list(two,'c2'));
  await assertFails(list(two,'c1'));
  const answers=(db:ReturnType<typeof dbFor>)=>getDocs(query(collection(db,'respuestas_encuesta'),where('tenantId','==','team-a'),where('surveyId','==',id)));
  await assertSucceeds(answers(one));
  await assertFails(answers(two));
  await assertFails(getDocs(query(collection(one,'encuestas'),where('tenantId','==','team-a'))));
  await assertSucceeds(getDocs(query(collection(admin,'encuestas'),where('tenantId','==','team-a'))));
  await assertFails(updateDoc(doc(one,collectionName,key),{recordedBy:'c1',revision:2}));
  await assertFails(updateDoc(doc(one,'encuestas',id),{candidateId:'c2',revision:2}));
  await assertSucceeds(updateDoc(doc(admin,'encuestas',id),{candidateId:'c2',revision:2}));
  await assertFails(getDoc(doc(one,collectionName,key)));
  await assertSucceeds(getDoc(doc(two,collectionName,key)));
  await assertFails(answers(one));
  await assertSucceeds(answers(two));
});
check('Survey owners access results and readers can only answer open surveys',async()=>{
 const id='team-a--enc-rules',admin=dbFor('admin'),operator=dbFor('operator'),reader=dbFor('reader');
 const survey={id,tenantId:'team-a',ownerId:'operator',title:'Sondeo interno',status:'abierta',source:'app',definition:{title:'Sondeo interno',description:'',source:'app',sections:[],questions:[{name:'q1',label:'¿Le sirvió?',type:'rating',required:true}]},excludedIds:[],revision:1,createdAt:'2026-12-13',updatedAt:'2026-12-13'};
 await assertSucceeds(setDoc(doc(operator,'encuestas',id),survey));
 await assertFails(setDoc(doc(reader,'encuestas','team-a--enc-reader'),{...survey,id:'team-a--enc-reader',ownerId:'reader'}));
 await assertFails(setDoc(doc(operator,'encuestas','team-b--enc-x'),{...survey,id:'team-b--enc-x',tenantId:'team-b'}));
 await assertSucceeds(getDoc(doc(reader,'encuestas',id)));await assertFails(getDoc(doc(dbFor('other'),'encuestas',id)));
 await assertSucceeds(updateDoc(doc(admin,'encuestas',id),{status:'abierta',revision:2,updatedAt:'2026-12-14'}));
 await assertFails(updateDoc(doc(admin,'encuestas',id),{revision:2}));
 await assertFails(updateDoc(doc(admin,'encuestas',id),{revision:3,koboToken:'forbidden'}));
 const answer=(uid:string,suffix:string,extra:Record<string,unknown>={})=>({id:`${id}--app-${suffix}`,tenantId:'team-a',surveyId:id,source:'app',externalId:suffix,submittedAt:'2026-12-14',answers:{q1:5},respondentId:uid,createdAt:'2026-12-14',...extra});
 await assertSucceeds(setDoc(doc(reader,'respuestas_encuesta',`${id}--app-r1`),answer('reader','r1')));
 await assertFails(setDoc(doc(reader,'respuestas_encuesta',`${id}--app-r2`),answer('operator','r2')));
 await assertFails(getDoc(doc(reader,'respuestas_encuesta',`${id}--app-r1`)));
 await assertSucceeds(getDoc(doc(operator,'respuestas_encuesta',`${id}--app-r1`)));
 await assertFails(updateDoc(doc(admin,'respuestas_encuesta',`${id}--app-r1`),{answers:{q1:1}}));
 const imported={id:`${id}--kobo-17`,tenantId:'team-a',surveyId:id,source:'kobo',externalId:'17',submittedAt:'2026-12-14',answers:{q1:4},householdKey:'abc',createdAt:'2026-12-14'};
 await assertSucceeds(setDoc(doc(operator,'respuestas_encuesta',imported.id),imported));
 await assertSucceeds(setDoc(doc(operator,'respuestas_encuesta',imported.id),{...imported,answers:{q1:3}}));
 await assertFails(setDoc(doc(reader,'respuestas_encuesta',`${id}--kobo-18`),{...imported,id:`${id}--kobo-18`}));
 await assertFails(setDoc(doc(operator,'respuestas_encuesta','team-a--enc-otra--kobo-1'),{...imported,id:'team-a--enc-otra--kobo-1'}));
 await assertSucceeds(updateDoc(doc(admin,'encuestas',id),{status:'cerrada',revision:3,updatedAt:'2026-12-15'}));
 await assertFails(setDoc(doc(reader,'respuestas_encuesta',`${id}--app-r3`),answer('reader','r3')));
 await assertFails(deleteDoc(doc(operator,'encuestas',id)));
 await assertSucceeds(deleteDoc(doc(admin,'respuestas_encuesta',imported.id)));
 await assertSucceeds(deleteDoc(doc(admin,'encuestas',id)));
});
check('Field control: the app response needs its own GPS capture and only managers with results read the points',async()=>{
 const id='team-a--enc-campo',admin=dbFor('admin'),operator=dbFor('operator'),reader=dbFor('reader'),mayor=dbFor('mayor');
 const fieldControl={enabled:true,requireGps:true,maxAccuracyMeters:50,samePointMeters:20,samePointMin:3,minMinutes:4,maxSpeedKmh:80,zones:[]};
 const survey={id,tenantId:'team-a',ownerId:'admin',title:'Campo',status:'abierta',source:'app',definition:{title:'Campo',description:'',source:'app',sections:[],
   questions:[{name:'q1',label:'¿Le sirvió?',type:'rating',required:true}],fieldControl},excludedIds:[],revision:1,createdAt:'2026-12-13',updatedAt:'2026-12-13'};
 await assertSucceeds(setDoc(doc(admin,'encuestas',id),survey));
 const answer=(uid:string,suffix:string)=>({id:`${id}--app-${suffix}`,tenantId:'team-a',surveyId:id,source:'app',externalId:suffix,submittedAt:'2026-12-14',answers:{q1:5},respondentId:uid,createdAt:'2026-12-14'});
 const capture=(uid:string,suffix:string,extra:Record<string,unknown>={})=>({id:`${id}--app-${suffix}`,tenantId:'team-a',surveyId:id,source:'app',submittedAt:'2026-12-14',
   latitude:10.0201,longitude:-73.9877,accuracy:8,startedAt:'2026-12-14T14:00:00.000Z',endedAt:'2026-12-14T14:10:00.000Z',collector:uid,receivedAt:serverTimestamp(),...extra});
 const send=async(db:ReturnType<typeof dbFor>,uid:string,suffix:string,point:Record<string,unknown>|null)=>{
   const batch=writeBatch(db);batch.set(doc(db,'respuestas_encuesta',`${id}--app-${suffix}`),answer(uid,suffix));
   if(point)batch.set(doc(db,'capturas_encuesta',`${id}--app-${suffix}`),point);
   return batch.commit();
 };
 await assertFails(setDoc(doc(reader,'respuestas_encuesta',`${id}--app-r0`),answer('reader','r0')));
 {const {latitude:_a,longitude:_b,...noPoint}=capture('reader','r1');await assertFails(send(reader,'reader','r1',noPoint));}
 await assertFails(send(reader,'reader','r1',capture('operator','r1')));
 await assertFails(send(reader,'reader','r1',capture('reader','r1',{receivedAt:'2026-12-14'})));
 await assertFails(send(reader,'reader','r1',capture('reader','r1',{latitude:120})));
 await assertFails(send(reader,'reader','r1',capture('reader','r1',{address:'Calle falsa'})));
 await assertSucceeds(send(reader,'reader','r1',capture('reader','r1')));
 await assertSucceeds(send(dbFor('admin'),'admin','a1',capture('admin','a1')));
 await assertFails(setDoc(doc(reader,'capturas_encuesta',`${id}--app-r1`),capture('reader','r1',{latitude:10.5})));
 await assertFails(setDoc(doc(reader,'capturas_encuesta',`${id}--app-r9`),capture('reader','r9')));
 const key=`${id}--app-r1`;
 for(const db of [admin])await assertSucceeds(getDoc(doc(db,'capturas_encuesta',key)));
 for(const db of [reader,operator,mayor,dbFor('other')])await assertFails(getDoc(doc(db,'capturas_encuesta',key)));
 await assertSucceeds(getDocs(query(collection(admin,'capturas_encuesta'),where('tenantId','==','team-a'),where('surveyId','==',id))));
 await assertFails(getDocs(query(collection(operator,'capturas_encuesta'),where('tenantId','==','team-a'),where('surveyId','==',id))));
 const imported={id:`${id}--kobo-5`,tenantId:'team-a',surveyId:id,source:'kobo',submittedAt:'2026-12-14',latitude:10.02,longitude:-73.98,collector:'encuestador_1'};
 await assertSucceeds(setDoc(doc(admin,'capturas_encuesta',imported.id),imported));
 await assertFails(setDoc(doc(operator,'capturas_encuesta',`${id}--kobo-6`),{...imported,id:`${id}--kobo-6`}));
 await assertFails(setDoc(doc(admin,'capturas_encuesta',`${id}--kobo-7`),{...imported,id:`${id}--kobo-7`,receivedAt:serverTimestamp()}));
 await assertSucceeds(updateDoc(doc(admin,'encuestas',id),{definition:{...survey.definition,fieldControl:{...fieldControl,requireGps:false}},revision:2,updatedAt:'2026-12-15'}));
 await assertSucceeds(setDoc(doc(reader,'respuestas_encuesta',`${id}--app-r2`),answer('reader','r2')));
 await assertSucceeds(updateDoc(doc(admin,'encuestas',id),{definition:{...survey.definition,fieldControl:{...fieldControl,enabled:false}},revision:3,updatedAt:'2026-12-15'}));
 await assertFails(setDoc(doc(admin,'capturas_encuesta',`${id}--kobo-8`),{...imported,id:`${id}--kobo-8`}));
 await assertSucceeds(getDoc(doc(admin,'capturas_encuesta',key)));
 await assertFails(deleteDoc(doc(operator,'capturas_encuesta',key)));
 await assertSucceeds(deleteDoc(doc(admin,'capturas_encuesta',key)));
});
check('Calendar preferences bind an owner and selected Google account, and cannot store access tokens',async()=>{
 const id='team-a--calendar-check',admin=dbFor('admin'),row={id,tenantId:'team-a',ownerId:'admin',googleUid:'separate-google-account',calendarId:'secondary-calendar',updatedAt:'2026-11-17'};
 await assertSucceeds(setDoc(doc(admin,'workspace_conexiones',id),row));await assertSucceeds(updateDoc(doc(admin,'workspace_conexiones',id),{calendarId:'another-calendar'}));
 const read=await assertSucceeds(getDoc(doc(admin,'workspace_conexiones',id)));if(read.data()?.calendarId!=='another-calendar')throw Error('Calendar selection not persisted');
 await assertFails(updateDoc(doc(admin,'workspace_conexiones',id),{googleUid:'replaced'}));await assertFails(updateDoc(doc(admin,'workspace_conexiones',id),{accessToken:'forbidden'}));
 for(const uid of ['operator','other','reader'])await assertFails(getDoc(doc(dbFor(uid),'workspace_conexiones',id)));
});

check('Offline receipts are immutable, scoped to the actor and cannot carry form data',async()=>{
  const db=dbFor('operator');
  const ref=doc(db,'usuarios/operator/mutaciones_offline/receipt-one');
  const receipt={id:'receipt-one',actorId:'operator',tenantId:'team-a',createdAt:new Date().toISOString(),kind:'entity'};
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(setDoc(ref,receipt));
  await assertSucceeds(getDoc(ref));
  await assertFails(getDoc(doc(dbFor('other'),ref.path)));
  await assertFails(getDoc(doc(dbFor('admin'),ref.path)));
  await assertFails(updateDoc(ref,{kind:'changed'}));
  await assertFails(deleteDoc(ref));
  await assertFails(setDoc(doc(db,'usuarios/operator/mutaciones_offline/foreign'),{...receipt,id:'foreign',tenantId:'team-b'}));
  await assertFails(setDoc(doc(db,'usuarios/admin/mutaciones_offline/impersonated'),{...receipt,id:'impersonated',actorId:'admin'}));
  await assertFails(setDoc(doc(db,'usuarios/operator/mutaciones_offline/payload'),{...receipt,id:'payload',payload:{private:'data'}}));
  await assertFails(setDoc(doc(dbFor('inactive'),'usuarios/inactive/mutaciones_offline/inactive'),{...receipt,id:'inactive',actorId:'inactive'}));
});

check('A transaction can check a new scoped ID without exposing existing or foreign records',async()=>{
  const own=dbFor('operator');
  await assertSucceeds(getDoc(doc(own,'lideres','team-a--new-record')));
  await assertFails(getDoc(doc(own,'lideres','team-b--new-record')));
  await assertFails(getDoc(doc(own,'lideres','team-a-other--new-record')));
  await assertFails(getDoc(doc(own,'not-an-allowed-collection','team-a--new-record')));
  await assertFails(getDoc(doc(dbFor('inactive'),'lideres','team-a--new-record')));
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'votantes_rasos','team-a--private-record'),{tenantId:'team-a',createdBy:'admin',leaderId:'unassigned'}));
  await assertFails(getDoc(doc(own,'votantes_rasos','team-a--private-record')));
});

check('Reward plans persist with revision control and only administrators certify work',async()=>{
  const id='team-a--rewards-check',operator=dbFor('operator'),admin=dbFor('admin');
  const plan={id,tenantId:'team-a',ownerId:'operator',name:'Work hours',revision:1,updatedAt:'2026-11-06',targetHours:7000,farmCount:1,teamCount:1,farms:[{id:'farm-1',name:'Farm',fruit:'Fruit',production:8,manualHours:[null]}]};
  await assertSucceeds(getDoc(doc(operator,'planes_recompensas',id)));
  await assertSucceeds(setDoc(doc(operator,'planes_recompensas',id),plan));
  await assertSucceeds(getDoc(doc(admin,'planes_recompensas',id)));
  await assertFails(getDoc(doc(dbFor('other'),'planes_recompensas',id)));
  await assertFails(updateDoc(doc(dbFor('reader'),'planes_recompensas',id),{name:'Changed',revision:2}));
  await assertFails(updateDoc(doc(operator,'planes_recompensas',id),{revision:1}));
  const approval={id,tenantId:'team-a',revision:1,hours:{'farm-1':[7000]},approvedBy:'operator',updatedAt:'2026-11-06'};
  await assertFails(setDoc(doc(operator,'validaciones_recompensas',id),approval));
  await assertSucceeds(setDoc(doc(admin,'validaciones_recompensas',id),{...approval,approvedBy:'admin'}));
  await assertFails(setDoc(doc(admin,'validaciones_recompensas',id),{...approval,revision:2,approvedBy:'admin'}));
  const batch=writeBatch(admin);batch.update(doc(admin,'planes_recompensas',id),{revision:2});batch.set(doc(admin,'validaciones_recompensas',id),{...approval,revision:2,approvedBy:'admin'});await assertSucceeds(batch.commit());
});
check('Imported table rows survive a fresh read, remain private to their owner and tenant admins',async()=>{
  const id='team-a--data-check-0',operator=dbFor('operator');
  const row={id,tenantId:'team-a',ownerId:'operator',importId:'check',filename:'teams.csv',name:'Teams',sheet:'Datos',columns:['nombre','codigo'],rows:[{nombre:'Equipo A',codigo:'00123'}],part:0,createdAt:'2026-11-06'};
  await assertSucceeds(setDoc(doc(operator,'bases_datos',id),row));
  const saved=await assertSucceeds(getDoc(doc(dbFor('operator'),'bases_datos',id)));if(saved.data()?.rows[0].codigo!=='00123')throw new Error('Identifier was altered');
  await assertSucceeds(getDoc(doc(dbFor('admin'),'bases_datos',id)));
  for(const uid of ['reader','mayor','other','inactive'])await assertFails(getDoc(doc(dbFor(uid),'bases_datos',id)));
  await assertSucceeds(getDocs(query(collection(operator,'bases_datos'),where('tenantId','==','team-a'),where('ownerId','==','operator'))));
  await assertFails(getDocs(query(collection(operator,'bases_datos'),where('tenantId','==','team-a'))));
  await assertFails(setDoc(doc(operator,'bases_datos','spoof'),{...row,id:'spoof',ownerId:'admin'}));
});

check('Unique event planillas enforce document identity, consent, scoped access and revision-controlled corrections',async()=>{
  const eventId='team-a--attendance',leaderId='attendance-leader',candidateId='attendance-candidate',voterId='attendance-person';
  await env.withSecurityRulesDisabled(async ctx=>{
    const db=ctx.firestore();
    await setDoc(doc(db,'jornadas_operativas',eventId),{id:eventId,tenantId:'team-a',status:'En curso'});
    await setDoc(doc(db,'lideres',leaderId),{id:leaderId,tenantId:'team-a'});
    await setDoc(doc(db,'candidatos',candidateId),{id:candidateId,tenantId:'team-a'});
    await setDoc(doc(db,'votantes_rasos',voterId),{id:voterId,tenantId:'team-a',documentNumber:'123456789',consentGiven:true,leaderId,candidateId,createdBy:'admin'});
    await setDoc(doc(db,'votantes_rasos','no-consent'),{id:'no-consent',tenantId:'team-a',documentNumber:'123456780',consentGiven:false,leaderId,candidateId,createdBy:'admin'});
    await setDoc(doc(db,'usuarios','sheet-operator'),{uid:'sheet-operator',tenantId:'team-a',role:'Operador',active:true,accessVersion:2,assignedLeaderId:leaderId});
  });
  const id=`team-a--${eventId}--123456789`;
  const row={id,tenantId:'team-a',eventId,voterId,documentNumber:'123456789',leaderId,candidateId,boarded:true,command:false,notes:'Trip 1',createdBy:'admin',createdAt:'2026-10-13',updatedBy:'admin',updatedAt:'2026-10-13',revision:1};
  const ref=doc(dbFor('admin'),'registros_jornada',id);
  await assertSucceeds(getDoc(ref));await assertSucceeds(setDoc(ref,row));
  await assertSucceeds(getDoc(doc(dbFor('sheet-operator'),'registros_jornada',id)));
  await assertSucceeds(getDocs(query(collection(dbFor('sheet-operator'),'registros_jornada'),where('tenantId','==','team-a'),where('leaderId','==',leaderId))));
  for(const uid of ['reader','other','inactive','operator'])await assertFails(getDoc(doc(dbFor(uid),'registros_jornada',id)));
  await assertFails(getDocs(query(collection(dbFor('sheet-operator'),'registros_jornada'),where('tenantId','==','team-a'))));
  await assertFails(updateDoc(ref,{command:true}));
  await assertSucceeds(updateDoc(doc(dbFor('sheet-operator'),'registros_jornada',id),{command:true,updatedBy:'sheet-operator',revision:2}));
  await assertFails(updateDoc(ref,{documentNumber:'999999999',revision:3}));
  await assertFails(updateDoc(ref,{boarded:false,notes:'',updatedBy:'admin',revision:3}));
  await assertSucceeds(updateDoc(ref,{boarded:false,notes:'Correction',updatedBy:'admin',revision:3}));
  await assertFails(setDoc(doc(dbFor('admin'),'registros_jornada','random-id'),{...row,id:'random-id'}));
  const badId=`team-a--${eventId}--123456780`;
  await assertFails(setDoc(doc(dbFor('admin'),'registros_jornada',badId),{...row,id:badId,voterId:'no-consent',documentNumber:'123456780'}));
  await assertFails(deleteDoc(ref));
});

check('Resource requests save for members; approval, reservations and cumulative reports respect authority and tenant',async()=>{
  const operatorDb=dbFor('operator');const adminDb=dbFor('admin');
  const eventId='team-a--event-ops';const requestId='team-a--request-ops';const vehicleId='team-a--vehicle-ops';
  await env.withSecurityRulesDisabled(async ctx=>{
    await setDoc(doc(ctx.firestore(),'lideres','ops-leader'),{tenantId:'team-a',fullName:'Leader'});
    await setDoc(doc(ctx.firestore(),'candidatos','ops-candidate'),{tenantId:'team-a',fullName:'Candidate'});
    await setDoc(doc(ctx.firestore(),'vehiculos',vehicleId),{tenantId:'team-a',capacity:5});
    await setDoc(doc(ctx.firestore(),'lideres','foreign-leader'),{tenantId:'team-b'});
  });
  const event={id:eventId,tenantId:'team-a',createdBy:'operator',name:'Event',startAt:'2026-10-12T10:00:00Z',endAt:'2026-10-12T12:00:00Z'};
  await assertSucceeds(getDoc(doc(operatorDb,'jornadas_operativas',eventId)));
  await assertSucceeds(setDoc(doc(operatorDb,'jornadas_operativas',eventId),event));
  const request={id:requestId,tenantId:'team-a',eventId,leaderId:'ops-leader',candidateId:'ops-candidate',municipality:'Astrea',resource:'Transporte de pasajeros',description:'Five seats',quantity:5,unitCost:10000,amount:50000,status:'Pendiente',notes:'',createdBy:'operator',createdAt:'2026-10-12',reservedPassengers:0,arrivedPassengers:0,expenseId:''};
  await assertSucceeds(getDoc(doc(operatorDb,'solicitudes_recursos',requestId)));
  await assertSucceeds(setDoc(doc(operatorDb,'solicitudes_recursos',requestId),request));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{status:'Aprobada'}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{leaderId:'foreign-leader'}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{amount:-1}));
  await assertSucceeds(updateDoc(doc(adminDb,'solicitudes_recursos',requestId),{status:'Aprobada'}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{quantity:6,amount:60000}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{waitingPassengers:2,queueUpdatedAt:new Date().toISOString()}));
  await env.withSecurityRulesDisabled(async ctx=>await updateDoc(doc(ctx.firestore(),'usuarios','operator'),{assignedLeaderId:'ops-leader'}));
  await assertSucceeds(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{waitingPassengers:2,queueUpdatedAt:new Date().toISOString()}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{waitingPassengers:-1}));
  await assertFails(updateDoc(doc(operatorDb,'solicitudes_recursos',requestId),{transferredIn:3}));
  await env.withSecurityRulesDisabled(async ctx=>await updateDoc(doc(ctx.firestore(),'usuarios','operator'),{assignedLeaderId:''}));
  const tripId='team-a--trip-ops';const trip={id:tripId,tenantId:'team-a',eventId,vehicleId,startAt:event.startAt,endAt:event.endAt,status:'Programado',allocations:[{requestId,passengers:5,arrived:0}]};
  await assertSucceeds(getDoc(doc(adminDb,'viajes_operativos',tripId)));
  await assertFails(setDoc(doc(operatorDb,'viajes_operativos',tripId),trip));
  await assertSucceeds(setDoc(doc(adminDb,'viajes_operativos',tripId),trip));
  const bookId=`team-a--${vehicleId}--2026-10-12`;
  await assertSucceeds(getDoc(doc(adminDb,'agenda_vehiculos',bookId)));
  await assertSucceeds(setDoc(doc(adminDb,'agenda_vehiculos',bookId),{tenantId:'team-a',vehicleId,day:'2026-10-12',slots:[{tripId,startAt:event.startAt,endAt:event.endAt}]}));
  const reportId=`team-a--${eventId}--ops-leader`;const report={id:reportId,tenantId:'team-a',eventId,leaderId:'ops-leader',reportedVoters:3,notes:'',revision:1,createdBy:'admin'};
  await assertSucceeds(getDoc(doc(adminDb,'reportes_jornada',reportId)));
  await assertSucceeds(setDoc(doc(adminDb,'reportes_jornada',reportId),report));
  await assertFails(updateDoc(doc(adminDb,'reportes_jornada',reportId),{reportedVoters:4}));
  await assertSucceeds(updateDoc(doc(adminDb,'reportes_jornada',reportId),{reportedVoters:4,revision:2}));
  await assertFails(updateDoc(doc(operatorDb,'reportes_jornada',reportId),{reportedVoters:6,revision:3}));
  for(const name of ['jornadas_operativas','solicitudes_recursos','viajes_operativos','reportes_jornada']){
    await assertSucceeds(getDocs(query(collection(operatorDb,name),where('tenantId','==','team-a'))));
    await assertFails(getDocs(query(collection(dbFor('other'),name),where('tenantId','==','team-a'))));
  }
});

check('All active roles create, regenerate and delete only their personal demo for their stored role and territory',async()=>{
  const roles:UserRole[]=['AdminTenant','Gobernador','Diputado','Alcalde','Concejal','JefePolitico','Supervisor','LiderVeredal','Operador','Consulta','Invitado'];
  for(const role of roles){
    const uid=`demo-${role}`;const profile:UserProfile={uid,role,tenantId:'team-a',email:`${uid}@test.invalid`,displayName:uid,active:true,accessVersion:2,department:'Cesar',municipality:'Astrea',createdAt:'2026-10-10'};
    await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'usuarios',uid),profile));
    const db=dbFor(uid);const bundle=buildDemoBundle('team-a',profile);const ref=doc(db,'demo',bundle.id);
    await assertSucceeds(getDoc(ref));await assertSucceeds(setDoc(ref,bundle));await assertSucceeds(getDoc(ref));
    await assertSucceeds(setDoc(ref,{...bundle,createdAt:new Date().toISOString()}));
    await assertFails(getDoc(doc(dbFor('reader'),'demo',bundle.id)));
    await assertFails(setDoc(ref,{...bundle,ownerUid:'reader'}));
    await assertFails(setDoc(ref,{...bundle,context:{...bundle.context,role:role==='AdminTenant'?'Gobernador':'AdminTenant'}}));
    await assertFails(setDoc(ref,{...bundle,context:{...bundle.context,department:'Antioquia'}}));
    await assertFails(setDoc(ref,{...bundle,context:{...bundle.context,municipality:'Valledupar'}}));
    await assertFails(setDoc(ref,{...bundle,posiciones_actuales:[{latitude:9,longitude:-74}]}));
    await assertFails(setDoc(doc(db,'demo','team-a--demo--reader'),{...bundle,id:'team-a--demo--reader',ownerUid:'reader'}));
    await assertFails(deleteDoc(doc(dbFor('reader'),'demo',bundle.id)));await assertSucceeds(deleteDoc(ref));
    await assertFails(setDoc(doc(db,'demo',`team-b--demo--${uid}`),{...bundle,id:`team-b--demo--${uid}`,tenantId:'team-b'}));
  }
  for(const uid of ['inactive','legacy']){
    const bundle=buildDemoBundle('team-a',{uid,role:'Operador',tenantId:'team-a',email:`${uid}@test.invalid`,displayName:uid,department:'Cesar',municipality:'Astrea',createdAt:'2026-10-10'});
    await assertFails(setDoc(doc(dbFor(uid),'demo',bundle.id),bundle));
  }
});

check('Registration atomically creates an owned organization and usable administrator',async()=>{
  const db=dbFor('new');const batch=writeBatch(db);
  batch.set(doc(db,'organizaciones','org-new'),{tenantId:'org-new',ownerUid:'new',active:true,plan:'Gratuito'});
  batch.set(doc(db,'usuarios','new'),{uid:'new',email:'new@test.invalid',displayName:'New',tenantId:'org-new',role:'AdminTenant',active:true,accessVersion:2});
  await assertSucceeds(batch.commit());
  await assertSucceeds(getDocs(query(collection(db,'organizaciones'),where('tenantId','==','org-new'))));
  await assertSucceeds(setDoc(doc(db,'lideres','new-leader'),{tenantId:'org-new',fullName:'Leader'}));
});
check('Registration cannot join another tenant or grant global authority',async()=>{
  await assertFails(setDoc(doc(dbFor('intruder'),'usuarios','intruder'),{uid:'intruder',email:'intruder@test.invalid',displayName:'Intruder',tenantId:'team-a',role:'AdminTenant',active:true,accessVersion:2}));
  const db=dbFor('global-forgery');const batch=writeBatch(db);
  batch.set(doc(db,'organizaciones','org-global-forgery'),{tenantId:'org-global-forgery',ownerUid:'global-forgery',active:true,plan:'Gratuito'});
  batch.set(doc(db,'usuarios','global-forgery'),{uid:'global-forgery',email:'global-forgery@test.invalid',displayName:'Forgery',tenantId:'org-global-forgery',role:'AdminGlobal',active:true,accessVersion:2});
  await assertFails(batch.commit());
});
check('Tenant administrators create team profiles; members cannot escalate',async()=>{
  await assertSucceeds(setDoc(doc(dbFor('admin'),'usuarios','member'),{uid:'member',email:'member@test.invalid',displayName:'Member',tenantId:'team-a',role:'Operador',active:true,accessVersion:2}));
  await assertFails(updateDoc(doc(dbFor('operator'),'usuarios','operator'),{role:'AdminTenant'}));
  await assertFails(setDoc(doc(dbFor('mayor'),'usuarios','higher'),{uid:'higher',email:'higher@test.invalid',displayName:'Higher',tenantId:'team-a',role:'Gobernador',active:true,accessVersion:2}));
  await assertFails(setDoc(doc(dbFor('admin'),'usuarios','cross-tenant'),{uid:'cross-tenant',email:'cross@test.invalid',displayName:'Cross',tenantId:'team-b',role:'Operador',active:true,accessVersion:2}));
});
check('An operator saves every operational form together with its audit record',async()=>{
  const db=dbFor('operator');
  for (const name of ['candidatos','lideres','vehiculos','propuestas','gastos','aportes','archivos_drive','comites_coordinaciones','simulaciones','fuentes_estadisticas','equipo_campana']) {
    const batch=writeBatch(db);
    batch.set(doc(db,name,'operator-form'),{tenantId:'team-a',updatedBy:'operator'});
    batch.set(doc(db,'auditoria',`operator-${name}`),{tenantId:'team-a',actorId:'operator'});
    await assertSucceeds(batch.commit());
    await assertSucceeds(getDoc(doc(db,name,'operator-form')));
  }
  await assertFails(setDoc(doc(dbFor('reader'),'propuestas','reader-form'),{tenantId:'team-a'}));
});
check('Territorial submissions require consent and remain retrievable by their creator',async()=>{
  const db=dbFor('operator');const ref=doc(db,'votantes_rasos','own-voter');
  await assertFails(setDoc(ref,{tenantId:'team-a',documentNumber:'123',consentGiven:false,createdBy:'operator'}));
  await assertSucceeds(setDoc(ref,{tenantId:'team-a',documentNumber:'123',consentGiven:true,createdBy:'operator'}));
  await assertSucceeds(getDocs(query(collection(db,'votantes_rasos'),where('tenantId','==','team-a'),where('createdBy','==','operator'))));
  await assertFails(getDoc(doc(dbFor('other'),'votantes_rasos','own-voter')));
});
check('Anonymous, inactive and legacy profiles cannot write, and tenant identity is immutable',async()=>{
  for (const db of [env.unauthenticatedContext().firestore(),dbFor('inactive'),dbFor('legacy')]) await assertFails(setDoc(doc(db,'lideres','forbidden'),{tenantId:'team-a'}));
  await assertFails(updateDoc(doc(dbFor('operator'),'lideres','operator-form'),{tenantId:'team-b'}));
  await assertFails(getDocs(collection(dbFor('operator'),'lideres')));
});
check('Verified owner retains access; a matching unverified email grants none',async()=>{
  const verified=env.authenticatedContext('owner',{email:'expcal@expcal.net',email_verified:true}).firestore();
  const unverified=env.authenticatedContext('fake-owner',{email:'expcal@expcal.net',email_verified:false}).firestore();
  await assertSucceeds(getDocs(collection(verified,'organizaciones')));
  await assertFails(getDocs(collection(unverified,'organizaciones')));
});
check('Geographic layers are shared within the tenant and cannot migrate to another organization',async()=>{
  const ref=doc(dbFor('operator'),'capas_geograficas','layer');await assertSucceeds(setDoc(ref,{id:'layer',tenantId:'team-a',name:'Mapa',createdBy:'operator',importId:'import',filename:'map.kml',features:[]}));await assertSucceeds(getDoc(doc(dbFor('admin'),'capas_geograficas','layer')));await assertFails(getDoc(doc(dbFor('other'),'capas_geograficas','layer')));await assertFails(updateDoc(ref,{tenantId:'team-b'}));await assertSucceeds(updateDoc(ref,{name:'Mapa actualizado'}));
});
check('Assigned routes restrict changes to managers and prevent employees changing route or recipient',async()=>{
  const route={geometry:[{latitude:9.5,longitude:-74},{latitude:9.6,longitude:-74}],stops:[{name:'Inicio',latitude:9.5,longitude:-74},{name:'Fin',latitude:9.6,longitude:-74}]};const assignment={id:'route',tenantId:'team-a',userId:'operator',name:'Recorrido',createdBy:'admin',status:'Asignado',route};
  await assertSucceeds(setDoc(doc(dbFor('admin'),'recorridos','route'),assignment));await assertFails(setDoc(doc(dbFor('operator'),'recorridos','forged'),{...assignment,id:'forged',createdBy:'operator'}));
  await assertFails(getDocs(query(collection(dbFor('operator'),'recorridos'),where('tenantId','==','team-a'),where('userId','==','operator'))));await assertFails(getDocs(query(collection(dbFor('reader'),'recorridos'),where('tenantId','==','team-a'))));
  await assertFails(updateDoc(doc(dbFor('operator'),'recorridos','route'),{userId:'reader'}));await assertFails(updateDoc(doc(dbFor('operator'),'recorridos','route'),{route:{...route,geometry:route.geometry.slice(0,1)}}));
  const now=Date.now();await assertSucceeds(updateDoc(doc(dbFor('operator'),'recorridos','route'),{status:'En curso',startedAt:new Date(now).toISOString(),startedAtMillis:now}));await assertFails(updateDoc(doc(dbFor('admin'),'recorridos','route'),{name:'Changed while active'}));
});
check('GPS samples have server receipt time, own employee identity, valid coordinates and immutable history',async()=>{
  const capturedAtMillis=Date.now();const data={id:'sample',tenantId:'team-a',routeId:'route',userId:'operator',latitude:9.5,longitude:-74,accuracy:5,capturedAt:new Date(capturedAtMillis).toISOString(),capturedAtMillis,receivedAt:serverTimestamp()};const ref=doc(dbFor('operator'),'puntos_recorrido','sample');
  await assertSucceeds(setDoc(ref,data));await assertSucceeds(getDoc(doc(dbFor('admin'),'puntos_recorrido','sample')));await assertFails(getDoc(doc(dbFor('reader'),'puntos_recorrido','sample')));await assertFails(getDoc(doc(dbFor('other'),'puntos_recorrido','sample')));await assertFails(updateDoc(ref,{latitude:9.6}));await assertFails(deleteDoc(ref));
  await assertFails(setDoc(doc(dbFor('reader'),'puntos_recorrido','fake'),{...data,id:'fake',userId:'reader'}));await assertFails(setDoc(doc(dbFor('operator'),'puntos_recorrido','invalid'),{...data,id:'invalid',latitude:999}));await assertFails(setDoc(doc(dbFor('operator'),'puntos_recorrido','no-receipt'),{...data,id:'no-receipt',receivedAt:'2026-01-01'}));
  await assertSucceeds(updateDoc(doc(dbFor('operator'),'recorridos','route'),{status:'Finalizado',finishedAt:new Date(capturedAtMillis+1000).toISOString(),finishedAtMillis:capturedAtMillis+1000}));await assertFails(updateDoc(doc(dbFor('operator'),'recorridos','route'),{status:'En curso'}));
});
check('Each member registers only their own device seed; managers and the owner can read it',async()=>{
  const seed={id:'team-a--operator--phone-1',tenantId:'team-a',userId:'operator',deviceId:'phone-1',label:'Android 14 · Chrome',gps:'granted',installed:true,activeRouteId:'',firstSeenAt:'2026-10-10T12:00:00.000Z',lastSeenAt:'2026-10-10T12:00:00.000Z'};
  const own=doc(dbFor('operator'),'dispositivos',seed.id);
  await assertSucceeds(setDoc(own,seed));await assertSucceeds(setDoc(own,{gps:'denied',lastSeenAt:'2026-10-10T12:05:00.000Z'},{merge:true}));
  await assertFails(getDoc(own));await assertSucceeds(getDoc(doc(dbFor('admin'),'dispositivos',seed.id)));await assertFails(getDoc(doc(dbFor('reader'),'dispositivos',seed.id)));await assertFails(getDoc(doc(dbFor('other'),'dispositivos',seed.id)));
  await assertFails(setDoc(doc(dbFor('reader'),'dispositivos','team-a--operator--phone-2'),{...seed,id:'team-a--operator--phone-2',deviceId:'phone-2'}));
  await assertFails(setDoc(doc(dbFor('operator'),'dispositivos','team-a--operator--phone-3'),{...seed,id:'team-a--operator--phone-3',deviceId:'phone-1'}));
  await assertFails(setDoc(doc(dbFor('operator'),'dispositivos','team-a--operator--phone-4'),{...seed,id:'team-a--operator--phone-4',deviceId:'phone-4',gps:'hacked'}));
  await assertFails(setDoc(doc(dbFor('operator'),'dispositivos','team-a--operator--phone-5'),{...seed,id:'team-a--operator--phone-5',deviceId:'phone-5',extra:true}));
  await assertFails(setDoc(own,{tenantId:'team-b'},{merge:true}));await assertFails(setDoc(own,{userId:'reader'},{merge:true}));
  await assertSucceeds(deleteDoc(doc(dbFor('admin'),'dispositivos',seed.id)));
});
check('Live position: only the member writes it, on their own route, and the team leaders read it in real time',async()=>{
  const id='team-a--operator';const live={id,tenantId:'team-a',userId:'operator',routeId:'route',deviceId:'phone-1',latitude:9.5,longitude:-74,accuracy:6,speed:1.2,heading:null,battery:77,source:'android',capturedAt:new Date().toISOString(),capturedAtMillis:Date.now(),updatedAt:serverTimestamp()};
  await env.withSecurityRulesDisabled(async ctx=>{await setDoc(doc(ctx.firestore(),'recorridos','route'),{id:'route',tenantId:'team-a',userId:'operator',status:'En curso'},{merge:true});await setDoc(doc(ctx.firestore(),'recorridos','route-reader'),{id:'route-reader',tenantId:'team-a',userId:'reader',status:'En curso'});});
  const own=doc(dbFor('operator'),'posiciones_actuales',id);
  await assertSucceeds(setDoc(own,live));await assertSucceeds(setDoc(own,{...live,latitude:9.51,capturedAtMillis:Date.now()}));
  await assertSucceeds(getDoc(doc(dbFor('admin'),'posiciones_actuales',id)));await assertFails(getDoc(own));
  await assertFails(getDoc(doc(dbFor('reader'),'posiciones_actuales',id)));await assertFails(getDoc(doc(dbFor('other'),'posiciones_actuales',id)));
  await assertFails(setDoc(doc(dbFor('reader'),'posiciones_actuales',id),{...live,userId:'reader'}));
  await assertFails(setDoc(doc(dbFor('operator'),'posiciones_actuales','team-a--reader'),{...live,id:'team-a--reader'}));
  await assertFails(setDoc(own,{...live,routeId:'route-reader'}));
  await assertFails(setDoc(own,{...live,battery:140}));await assertFails(setDoc(own,{...live,source:'spoofed'}));await assertFails(setDoc(own,{...live,updatedAt:'2026-01-01'}));await assertFails(setDoc(own,{...live,secret:true}));
});
check('Automatic movement trips can only be created for the current active member, with no forged plan or privileges',async()=>{
  const at=Date.now();const route=automaticRoute('team-a','operator','operator','phone','auto-own',{latitude:9.5,longitude:-74,accuracy:5,speed:null,heading:null,timestamp:at});
  const db=dbFor('operator');await assertSucceeds(setDoc(doc(db,'recorridos',route.id),route));
  for(const [id,patch] of [['auto-other',{userId:'reader'}],['auto-tenant',{tenantId:'team-b'}],['auto-manager',{createdBy:'admin'}],['auto-name',{employeeName:'admin'}],['auto-plan',{route:{...route.route,geometry:[{latitude:9.5,longitude:-74}]}}],['auto-extra',{secret:true}],['auto-finished',{status:'Finalizado'}]] as const)
    await assertFails(setDoc(doc(db,'recorridos',id),{...route,id,...patch}));
  for(const uid of ['inactive','legacy'])await assertFails(setDoc(doc(dbFor(uid),'recorridos',`auto-${uid}`),{...route,id:`auto-${uid}`,userId:uid,createdBy:uid,employeeName:uid}));
  const patch={status:'Finalizado',finishedAtMillis:at+1000,finishedAt:new Date(at+1000).toISOString(),updatedAt:new Date().toISOString()};
  await assertSucceeds(updateDoc(doc(db,'recorridos',route.id),patch));
  await assertSucceeds(updateDoc(doc(db,'recorridos',route.id),{...patch,updatedAt:new Date(at+2000).toISOString()}));
  await assertFails(updateDoc(doc(db,'recorridos',route.id),{status:'En curso'}));
  await assertFails(updateDoc(doc(db,'recorridos',route.id),{finishedAtMillis:at+5000}));
});
check('Stationary live heartbeat remains owned and time bounded without creating history points',async()=>{
  const at=Date.now();const id='team-a--operator';const live={id,tenantId:'team-a',userId:'operator',routeId:'route',deviceId:'phone',latitude:9.5,longitude:-74,accuracy:5,speed:0,heading:null,battery:80,source:'android',capturedAt:new Date(at-600000).toISOString(),capturedAtMillis:at-600000,observedAtMillis:at,motion:'stationary',updatedAt:serverTimestamp()};
  const ref=doc(dbFor('operator'),'posiciones_actuales',id);await assertSucceeds(setDoc(ref,live));
  await assertFails(setDoc(ref,{...live,motion:'fake'}));await assertFails(setDoc(ref,{...live,observedAtMillis:at+600000}));await assertFails(setDoc(ref,{...live,observedAtMillis:at-700000}));
});

check('Tracking reads and administration are exclusive to admins; even the recorded member cannot read history',async()=>{
  const roles=['Gobernador','Diputado','Alcalde','Concejal','JefePolitico','Supervisor','Operador','LiderVeredal','Consulta','Invitado'];
  await env.withSecurityRulesDisabled(async ctx=>{for(const role of roles)await setDoc(doc(ctx.firestore(),'usuarios',`tracking-${role}`),{uid:`tracking-${role}`,displayName:role,email:`tracking-${role}@test.invalid`,tenantId:'team-a',role,active:true,accessVersion:2});});
  for(const role of roles){const uid=`tracking-${role}`;const db=dbFor(uid);
    for(const name of ['recorridos','puntos_recorrido','posiciones_actuales','dispositivos'])await assertFails(getDocs(query(collection(db,name),where('tenantId','==','team-a'),where('userId','==',uid))));
    await assertFails(updateDoc(doc(db,'recorridos','route'),{status:'Cancelado'}));
    await assertFails(setDoc(doc(db,'recorridos',`assignment-${role}`),{id:`assignment-${role}`,tenantId:'team-a',userId:uid,createdBy:uid,status:'Asignado',name:'Forbidden',route:{geometry:[{},{}],stops:[{},{}]}}));
  }
  for(const name of ['recorridos','puntos_recorrido','posiciones_actuales','dispositivos']){
    await assertSucceeds(getDocs(query(collection(dbFor('admin'),name),where('tenantId','==','team-a'))));
    await assertFails(getDocs(query(collection(dbFor('other'),name),where('tenantId','==','team-a'))));
  }
  const forgedGlobal=env.authenticatedContext('forged-global',{email:'forged@test.invalid'}).firestore();
  await env.withSecurityRulesDisabled(async ctx=>await setDoc(doc(ctx.firestore(),'usuarios','forged-global'),{uid:'forged-global',tenantId:'team-a',role:'AdminGlobal',active:true,accessVersion:2}));
  await assertFails(getDocs(collection(forgedGlobal,'recorridos')));
  const verified=env.authenticatedContext('owner',{email:'expcal@expcal.net',email_verified:true}).firestore();
  await assertSucceeds(getDocs(collection(verified,'recorridos')));
});

check('Election transport is readable by every active member, writable only by admins, and cannot include private GPS fields',async()=>{
  const route={name:'Ruta electoral',geometry:[{latitude:9.5,longitude:-74},{latitude:9.6,longitude:-74}],stops:[{name:'Inicio',latitude:9.5,longitude:-74},{name:'Fin',latitude:9.6,longitude:-74}],distanceMeters:1000,durationSeconds:300,provider:'Archivo',calculatedAt:'2026-10-10'};
  await env.withSecurityRulesDisabled(async ctx=>await setDoc(doc(ctx.firestore(),'vehiculos','public-bus'),{id:'public-bus',tenantId:'team-a',licensePlate:'ABC123',plannedRoute:route}));
  const data={id:'election-route',tenantId:'team-a',vehicleId:'public-bus',vehiclePlate:'ABC123',electionDate:'2027-10-31',departureTime:'06:30',route,notes:'Parada en la plaza',createdBy:'admin',createdAt:new Date().toISOString()};
  await assertSucceeds(setDoc(doc(dbFor('admin'),'rutas_transporte_electoral',data.id),data));
  for(const role of ['Gobernador','Diputado','Alcalde','Concejal','JefePolitico','Supervisor','Operador','LiderVeredal','Consulta','Invitado']){
    const db=dbFor(`tracking-${role}`);await assertSucceeds(getDoc(doc(db,'rutas_transporte_electoral',data.id)));
    await assertFails(setDoc(doc(db,'rutas_transporte_electoral',`election-${role}`),{...data,id:`election-${role}`,createdBy:`tracking-${role}`}));
    await assertFails(deleteDoc(doc(db,'rutas_transporte_electoral',data.id)));
  }
  for(const uid of ['other','inactive','legacy'])await assertFails(getDoc(doc(dbFor(uid),'rutas_transporte_electoral',data.id)));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(),'rutas_transporte_electoral',data.id)));
  await assertFails(setDoc(doc(dbFor('admin'),'rutas_transporte_electoral','private-leak'),{...data,id:'private-leak',deviceId:'private-phone',userId:'operator'}));
  await assertFails(setDoc(doc(dbFor('admin'),'rutas_transporte_electoral','wrong-route'),{...data,id:'wrong-route',route:{...route,name:'Other route'}}));
  await assertFails(setDoc(doc(dbFor('admin'),'rutas_transporte_electoral','wrong-tenant'),{...data,id:'wrong-tenant',tenantId:'team-b'}));
  await assertSucceeds(deleteDoc(doc(dbFor('admin'),'rutas_transporte_electoral',data.id)));
});

check('Read-only profiles cannot create operational records and administrators can record consent withdrawal',async()=>{
  await assertFails(setDoc(doc(dbFor('reader'),'lideres','team-a--readonly-write'),{id:'team-a--readonly-write',tenantId:'team-a',fullName:'Ficticio'}));
  const id='team-a--consent-test';
  await env.withSecurityRulesDisabled(async ctx=>setDoc(doc(ctx.firestore(),'votantes_rasos',id),{id,tenantId:'team-a',createdBy:'operator',documentNumber:'1234567',leaderId:'',candidateId:'',consentGiven:true,verified:true}));
  await assertFails(updateDoc(doc(dbFor('operator'),'votantes_rasos',id),{consentGiven:false,verified:false}));
  await assertSucceeds(updateDoc(doc(dbFor('admin'),'votantes_rasos',id),{consentGiven:false,verified:false,consentRevokedAt:'2026-11-13T12:00:00Z',consentChannels:[],updatedBy:'admin'}));
  await assertFails(getDoc(doc(dbFor('other'),'votantes_rasos',id)));
});
check('Election evidence enforces assigned witnesses, tenant boundaries, revisions and review authority',async()=>{
  const admin=dbFor('admin'),operator=dbFor('operator'),id='team-a--mesa--'+'a'.repeat(64),now='2026-11-13T12:00:00Z';
  const assignment={id,tenantId:'team-a',municipality:'Astrea',pollingStation:'Puesto ficticio',tableNumber:1,contest:'Concejo',assignedUid:'operator',assignedName:'Testigo ficticio',createdBy:'admin',createdAt:now,updatedAt:now,revision:1};
  await assertSucceeds(setDoc(doc(admin,'asignaciones_testigos',id),assignment));
  await assertFails(setDoc(doc(operator,'asignaciones_testigos',id+'b'),{...assignment,id:id+'b',createdBy:'operator'}));
  await assertSucceeds(getDoc(doc(operator,'asignaciones_testigos',id)));await assertFails(getDoc(doc(dbFor('other'),'asignaciones_testigos',id)));
  const report={id,tenantId:'team-a',assignmentId:id,assignedUid:'operator',contest:'Concejo',submittedBy:'operator',createdAt:now,updatedAt:now,revision:1,status:'En revisión',resultsText:'Lista ficticia;123',photo:'data:image/jpeg;base64,YQ==',notes:'',reviewedBy:'',reviewedAt:''};
  await assertFails(setDoc(doc(dbFor('reader'),'actas_electorales',id),{...report,submittedBy:'reader'}));
  await assertSucceeds(setDoc(doc(operator,'actas_electorales',id),report));
  await assertFails(updateDoc(doc(operator,'actas_electorales',id),{status:'Revisada',revision:2,reviewedBy:'operator',reviewedAt:now}));
  await assertFails(updateDoc(doc(operator,'actas_electorales',id),{resultsText:'Falsa;-1',revision:2}));
  await assertSucceeds(updateDoc(doc(admin,'actas_electorales',id),{status:'Revisada',revision:2,reviewedBy:'admin',reviewedAt:now,updatedAt:now}));
  await assertFails(updateDoc(doc(operator,'actas_electorales',id),{status:'En revisión',revision:2,reviewedBy:'',reviewedAt:''}));
  await assertSucceeds(getDocs(query(collection(operator,'actas_electorales'),where('tenantId','==','team-a'),where('assignedUid','==','operator'))));
  const fullId='team-a--mesa--'+'b'.repeat(64);await assertSucceeds(setDoc(doc(admin,'asignaciones_testigos',fullId),{...assignment,id:fullId}));
  const fullReport={...report,id:fullId,assignmentId:fullId,resultsText:Array.from({length:30},(_,index)=>`Lista ${index};${index}`).join('\n')};
  await assertSucceeds(setDoc(doc(operator,'actas_electorales',fullId),fullReport));
  await assertFails(updateDoc(doc(operator,'actas_electorales',fullId),{revision:2,resultsText:fullReport.resultsText.replace('Lista 29;29','Lista 29;-1')}));
});

check('Manual rewards certify one capture and require immutable previous versions',async()=>{
 const admin=dbFor('admin'),operator=dbFor('operator'),id='team-a--rewards-manual';
 const plan={id,tenantId:'team-a',ownerId:'operator',name:'Manual',schemaVersion:2,revision:1,updatedAt:'2026-11-16',targetHours:500,farmCount:1,teamCount:3,farms:[{id:'farm-1',name:'Farm',fruit:'Fruit',production:20,targetHoursPerTeam:500,manualHours:[300,400,250]}]};
 const ref=doc(operator,'planes_recompensas',id);await assertSucceeds(getDoc(doc(operator,'validaciones_recompensas',id)));await assertSucceeds(setDoc(ref,plan));
 const approval={id,tenantId:'team-a',revision:1,source:'manual_v2',hours:{},approvedBy:'admin',updatedAt:'2026-11-16'};
 await assertFails(setDoc(doc(operator,'validaciones_recompensas',id),{...approval,approvedBy:'operator'}));
 await assertFails(setDoc(doc(admin,'validaciones_recompensas',id),{...approval,hours:{'farm-1':[300,400,250]}}));
 await assertSucceeds(setDoc(doc(admin,'validaciones_recompensas',id),approval));
 await assertFails(updateDoc(ref,{revision:2}));await assertFails(updateDoc(ref,{revision:2,schemaVersion:1}));
 const archive={tenantId:'team-a',actorId:'operator',revision:1,plan,approval,createdAt:'2026-11-16'};
 const batch=writeBatch(operator);batch.set(doc(operator,ref.path,'versiones','1'),archive);batch.update(ref,{revision:2});await assertSucceeds(batch.commit());
 await assertSucceeds(getDocs(collection(admin,ref.path,'versiones')));await assertSucceeds(getDoc(doc(dbFor('reader'),ref.path,'versiones','1')));
 await assertFails(getDocs(collection(dbFor('other'),ref.path,'versiones')));await assertFails(updateDoc(doc(operator,ref.path,'versiones','1'),{actorId:'admin'}));await assertFails(deleteDoc(doc(admin,ref.path,'versiones','1')));
 const tampered=writeBatch(operator);tampered.update(ref,{revision:3});tampered.set(doc(operator,ref.path,'versiones','2'),{...archive,revision:2,plan:{...plan,revision:2,name:'Altered'}});await assertFails(tampered.commit());
});
