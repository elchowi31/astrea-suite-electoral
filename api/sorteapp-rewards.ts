import {createHmac,randomBytes} from 'node:crypto';
import {boundedRawBody} from '../src/server/rawBody.js';
import {Buffer} from 'node:buffer';
import type {IncomingMessage,ServerResponse} from 'node:http';
import firebaseConfig from '../firebase-applet-config.json' with {type:'json'};
import {AgentError} from '../src/lib/requestAgent.js';
import {parseSorteappRewardsEvent,processSorteappRewardsEvent,readSorteappRewardsEnvironment,validSorteappSignature} from '../src/server/sorteappRewards.js';

type RawRequest=IncomingMessage&{rawBody?:Buffer};
const MAX_BODY_BYTES=64*1024;
export const config={api:{bodyParser:false}};
function reply(res:ServerResponse,status:number,body:unknown){res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');res.end(JSON.stringify(body));}
async function readRawBody(req:RawRequest){return boundedRawBody(req,MAX_BODY_BYTES,'El aviso de SorteApp');}
export default async function handler(req:RawRequest,res:ServerResponse){
 if(req.method!=='POST')return reply(res,405,{success:false,error:'Método no permitido.'});
 let environment;try{environment=readSorteappRewardsEnvironment(process.env);}catch(error){return reply(res,error instanceof AgentError?error.status:503,{success:false,error:error instanceof AgentError?error.message:'La recepción de Sorteapp no está configurada.'});}
 try{
  if(req.headers['x-sorteapp-view']==='pending'){
   const auth=String(req.headers.authorization||'');
   if(!/^Bearer [^ ]+$/.test(auth)||auth.length>12000)return reply(res,403,{error:'Acceso restringido.'});
   const tenant=String(req.headers['x-sorteapp-tenant']||'');
   if(!environment.tenantIds.has(tenant))return reply(res,403,{error:'Organización sin conexión a SorteApp.'});
   const who=await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(firebaseConfig.apiKey),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({idToken:auth.slice(7)}),signal:AbortSignal.timeout(6000)});
   const identity=who.ok?(await who.json()).users?.[0]:null;
   if(!identity?.emailVerified||identity.disabled||identity.email!=='expcal@expcal.net')return reply(res,403,{error:'Acceso reservado a la administración global verificada.'});
   const root='https://firestore.googleapis.com/v1/projects/'+(process.env.FIREBASE_PROJECT_ID||firebaseConfig.projectId)+'/databases/'+encodeURIComponent(process.env.FIRESTORE_DATABASE_ID||firebaseConfig.firestoreDatabaseId||'(default)')+'/documents/';
   const org=await fetch(root+'organizaciones/'+encodeURIComponent(tenant),{headers:{Authorization:auth},signal:AbortSignal.timeout(6000)});
   const fields=org.ok?(await org.json()).fields:null;
   if(fields?.active?.booleanValue!==true||fields?.tenantId?.stringValue!==tenant)return reply(res,403,{error:'No se pudo verificar la organización activa.'});
   const time=Date.now(),nonce=randomBytes(16).toString('hex');
   const signature=createHmac('sha256',environment.secret).update(JSON.stringify(['pending-v1',tenant,time,nonce])).digest('hex');
   const response=await fetch('https://sorteapp-plataforma-rifas.vercel.app/api/bienestar/pending',{method:'POST',redirect:'error',headers:{'Content-Type':'application/json','x-sorteapp-signature':signature},body:JSON.stringify({tenant,time,nonce}),signal:AbortSignal.timeout(12000)});
   if(!response.ok)return reply(res,503,{error:'No se pudo consultar la cola de SorteApp.'});
   const pending=await response.json();
   const entries=[];
   for(const rawEntry of pending.events){
     const event=parseSorteappRewardsEvent(rawEntry);
     if(event.eventType!=='draw.entry.created'||event.draw.tenantId!==tenant||event.draw.kind!=='employee_wellbeing_free')continue;
     const {name,email,phone,delivery,registeredAt}=event.entry;
     entries.push({drawId:event.draw.id,title:event.draw.title,prize:event.draw.prize,name,email,phone,delivery,registeredAt});
   }
   return reply(res,200,{entries,more:!!pending.more});
  }
  const raw=await readRawBody(req),signature=String(req.headers['x-sorteapp-signature']||'');
  if(!validSorteappSignature(raw,signature,environment.secret))return reply(res,401,{success:false,error:'Firma de Sorteapp no válida.'});
  let payload:unknown;try{payload=JSON.parse(raw.toString('utf8'));}catch{return reply(res,400,{success:false,error:'Aviso de Sorteapp no válido.'});}
  const event=parseSorteappRewardsEvent(payload),result=await processSorteappRewardsEvent({projectId:process.env.FIREBASE_PROJECT_ID||firebaseConfig.projectId,databaseId:process.env.FIRESTORE_DATABASE_ID||firebaseConfig.firestoreDatabaseId||'(default)',environment,event,vercelOidcToken:String(req.headers['x-vercel-oidc-token']||'')});
  return reply(res,200,{success:true,...result});
 }catch(error){
  const status=error instanceof AgentError?error.status:503;
  return reply(res,status>=500?503:status,{success:false,error:error instanceof AgentError?error.message:'No se pudo guardar el aviso de Sorteapp.'});
 }
}
