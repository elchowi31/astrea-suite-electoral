import type {IncomingMessage,ServerResponse} from 'node:http';
import {createHash,timingSafeEqual} from 'node:crypto';
import firebase from '../firebase-applet-config.json' with {type:'json'};
import {AgentError} from '../src/lib/requestAgent.js';
import {queuedAction,scheduledSync} from '../src/server/drawQueue.js';
import {privateJournal} from '../src/server/drawQueueBlob.js';
import {validPublicId} from '../src/lib/communityDraws.js';
import {communityStore} from '../src/server/communityStore.js';
import {boundedRawBody} from '../src/server/rawBody.js';
import {googleFederatedFirestoreToken,readGoogleFederationEnvironment} from '../src/server/googleFederation.js';
import {isPlatformAdminClaims} from '../src/lib/accessPolicy.js';
import {verifyFirebaseToken} from '../src/server/firebaseToken.js';
import {consumeSharedQuota} from '../src/server/sharedQuota.js';

export const config={api:{bodyParser:false}};
export default async function handler(req:IncomingMessage,res:ServerResponse){
  const origin=req.headers.origin||'';
  if(['https://localhost','capacitor://localhost','http://localhost'].includes(origin)){
    res.setHeader('Access-Control-Allow-Origin',origin);res.setHeader('Vary','Origin');
    res.setHeader('Access-Control-Allow-Headers','Content-Type, Authorization');
    res.setHeader('Access-Control-Allow-Methods','POST, OPTIONS');
    if(req.method==='OPTIONS'){res.statusCode=204;res.end();return;}
  }
  const reply=(status:number,body:object)=>{
    res.statusCode=status;res.setHeader('Content-Type','application/json; charset=utf-8');
    res.setHeader('Cache-Control','private, no-store');res.setHeader('X-Content-Type-Options','nosniff');
    res.end(JSON.stringify(body));
  };
  try{
    const projectId=process.env.FIREBASE_PROJECT_ID||firebase.projectId;
    const databaseId=process.env.FIRESTORE_DATABASE_ID||firebase.firestoreDatabaseId||'(default)';
    async function connect(){
      const token=await googleFederatedFirestoreToken({projectId,environment:readGoogleFederationEnvironment(process.env),
        vercelOidcToken:String(req.headers['x-vercel-oidc-token']||'')});
      return {store:communityStore(projectId,databaseId,token),token};
    }
    if(req.method==='GET'){
      const id=new URL(req.url||'/','https://localhost').searchParams.get('live');
      if(id&&validPublicId(id)){
        const {store}=await connect();
        const info=await queuedAction(store,privateJournal(),{action:'info',id},undefined,'',async()=>{});
        // Solo la proyección pública del evento se comparte entre espectadores.
        const ttl='state' in info&&info.state==='live'?2:5;
        res.setHeader('Content-Type','application/json; charset=utf-8');
        res.setHeader('X-Content-Type-Options','nosniff');
        res.setHeader('Cache-Control','public, max-age=0, must-revalidate');
        res.setHeader('Vercel-CDN-Cache-Control','public, s-maxage='+ttl);
        res.statusCode=200;res.end(JSON.stringify(info));return;
      }
      const auth=Buffer.from(req.headers.authorization||''),expected=Buffer.from('Bearer '+process.env.CRON_SECRET);
      if(!process.env.CRON_SECRET||auth.length!==expected.length||!timingSafeEqual(auth,expected))return reply(401,{error:'Acceso restringido.'});
      await scheduledSync((await connect()).store,privateJournal());
      return reply(200,{ok:true});
    }
    if(req.method!=='POST')return reply(405,{error:'Método no permitido.'});
    if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw new AgentError('Se requiere JSON.',415);
    const bytes=await boundedRawBody(req,12000,'La solicitud');
    let body;
    try{body=JSON.parse(bytes.toString('utf8'));}catch{throw new AgentError('Solicitud no válida.',400);}
    if(!body||typeof body.action!=='string'||!['info','register','progress','invitation','recognize','create','edit','continue','pending','close','pick','reveal','cancel','attribute','reopen'].includes(body.action))
      throw new AgentError('Operación no admitida.',400);
    if(['info','register','progress'].includes(body.action)&&(typeof body.id!=='string'||!validPublicId(body.id)))
      throw new AgentError('El sorteo no está disponible.',404);
    let actor;
    if(!['info','register','progress'].includes(body.action)||(body.action==='progress'&&req.headers.authorization)){
      const auth=req.headers.authorization||'';
      if(!/^Bearer [^ ]+$/.test(auth))throw new AgentError('Inicie sesión.',401);
      const user=await verifyFirebaseToken(auth.slice(7),projectId).catch(()=>null);
      if(!user||!/^[-a-zA-Z0-9_]{1,128}$/.test(user.sub))throw new AgentError('Inicie sesión nuevamente.',401);
      actor={uid:user.sub,admin:isPlatformAdminClaims(user)};
      if(body.action!=='attribute'&&!actor.admin)throw new AgentError('Se requiere administración global.',403);
    }
    const {store,token}=await connect();
    const ip=String(req.headers['x-vercel-forwarded-for']||req.socket.remoteAddress||'');
    const uid='sorteo-'+createHash('sha256').update(new Date().toISOString().slice(0,10)+':'+ip).digest('hex');
    const limit=async()=>{
      await consumeSharedQuota({uid,tenantId:'sorteos',projectId,databaseId,token,maximum:30});
    };
    return reply(200,await queuedAction(store,privateJournal(),body,actor,uid,limit));
  }catch(error){
    if(error instanceof AgentError)return reply(error.status,{error:error.message});
    return reply(503,{error:'No se pudo comunicar con Astrea. Intente nuevamente.'});
  }
}
