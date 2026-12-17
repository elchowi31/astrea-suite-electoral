import {createHmac,randomBytes} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import type {PendingRegistration} from '../lib/rewardMap.js';
import {sorteappHash,parseSorteappRewardsEvent,processSorteappRewardsEvent,type SorteappRewardsEvent} from './sorteappRewards.js';

type Integration = Parameters<typeof processSorteappRewardsEvent>[0]['environment'];
type Registration = Extract<SorteappRewardsEvent,{eventType:'draw.entry.created'}>;
type Options = {
  auth:string; apiKey:string; projectId:string; databaseId:string;
  environment:Integration; fetcher?:typeof fetch;
} & ({view:'pending'; tenant:string} | {view:'reconcile'});

// La cola se lee exclusivamente en el servidor. Nunca se aceptan eventos del cuerpo del navegador.
async function readQueue(tenant:string,secret:string,request:typeof fetch) {
  const time=Date.now(),nonce=randomBytes(16).toString('hex');
  const signature=createHmac('sha256',secret).update(JSON.stringify(['pending-v1',tenant,time,nonce])).digest('hex');
  const response=await request('https://sorteapp-plataforma-rifas.vercel.app/api/bienestar/pending',{
    method:'POST',redirect:'error',cache:'no-store',
    headers:{'Content-Type':'application/json','x-sorteapp-signature':signature},
    body:JSON.stringify({tenant,time,nonce}),signal:AbortSignal.timeout(12000),
  });
  if(!response.ok)throw new AgentError('No se pudo consultar la cola de Sorteapp.',503);
  const pending=await response.json();
  if(!Array.isArray(pending?.events))throw new AgentError('Respuesta de Sorteapp no válida.',503);
  const entries:Registration[]=[];
  let rejected=0;
  for(const item of pending.events.slice(0,50)){
    try {
      const event=parseSorteappRewardsEvent(item);
      if(event.draw.tenantId!==tenant || event.eventType!=='draw.entry.created'){rejected++;continue;}
      entries.push(event);
    }catch{rejected++;}
  }
  return {entries,rejected,more:!!pending.more||pending.events.length>50};
}

function waitingRegistration({draw,entry,consent}:Registration):PendingRegistration {
  const drawId=sorteappHash(draw.id),entryId=sorteappHash(draw.id+':'+entry.id);
  const common={tenantId:draw.tenantId,source:'sorteapp',kind:draw.kind,paid:false,entryPrice:0};
  return {
    draw:{...common,id:drawId,name:draw.title,prize:draw.prize,updatedAt:entry.registeredAt},
    entry:{...common,drawId,id:entryId,awaitingStorage:true,consent,registeredAt:entry.registeredAt,
      participant:{name:entry.name,email:entry.email,phone:entry.phone},delivery:entry.delivery},
  };
}

// No mostrar mensajes de terceros ni nombres de documentos en los diagnósticos.
function storageIssue(error:unknown){
  if(!(error instanceof AgentError))return 'Conexión interrumpida';
  if(error.message.includes('cuota diaria de escrituras'))return 'Cuota diaria de escrituras agotada';
  const code=error.message.match(/\((\d{3} [A-Z_]+, [a-z ]+|lectura \d{3})\)/)?.[1];
  if(code)return 'Firestore · '+code;
  if(error.status===422)return 'Inscripción fuera del período del sorteo';
  if(error.status===403)return 'Organización no disponible';
  if(error.status===409)return 'Identificador en conflicto';
  return 'No se pudo completar el guardado';
}

export async function checkSorteappQueue(options:Options) {
  const {auth,environment,apiKey,projectId,databaseId}=options;
  const request=options.fetcher||fetch;
  if(!/^Bearer [^ ]+$/.test(auth)||auth.length>12000)throw new AgentError('Acceso restringido.',403);
  if(options.view==='pending'&&!environment.tenantIds.has(options.tenant))
    throw new AgentError('Organización sin conexión a Sorteapp.',403);
  const who=await request('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key='+encodeURIComponent(apiKey),{
    method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({idToken:auth.slice(7)}),signal:AbortSignal.timeout(6000),
  });
  const identity=who.ok?(await who.json()).users?.[0]:null;
  if(!identity?.emailVerified||identity.disabled||identity.email!=='expcal@expcal.net')
    throw new AgentError('Acceso reservado a la administración global verificada.',403);
  const root='https://firestore.googleapis.com/v1/projects/'+projectId+'/databases/'+encodeURIComponent(databaseId)+'/documents/';
  const tenants=options.view==='pending'?[options.tenant]:[...environment.tenantIds];
  const summary:{recovered:number;duplicates:number;rejected:number;errors:number;more:boolean;
    waiting?:PendingRegistration[];issue?:string}={recovered:0,duplicates:0,rejected:0,errors:0,more:false};
  const deadline=Date.now()+35000;
  for(const tenant of tenants){
    if(Date.now()>=deadline){summary.more=true;break;}
    try {
      const org=await request(root+'organizaciones/'+encodeURIComponent(tenant),{
        headers:{Authorization:auth},redirect:'error',signal:AbortSignal.timeout(6000),
      });
      const fields=org.ok?(await org.json()).fields:null;
      if(fields?.active?.booleanValue!==true||fields?.tenantId?.stringValue!==tenant)
        throw new AgentError('No se pudo verificar la organización activa.',403);
      const batch=await readQueue(tenant,environment.secret,request);
      if(options.view==='pending'){
        return {entries:batch.entries.map(({draw,entry:{name,email,phone,delivery,registeredAt}})=>({
          drawId:draw.id,title:draw.title,prize:draw.prize,name,email,phone,delivery,registeredAt,
        })),more:batch.more};
      }
      summary.more ||= batch.more;
      summary.rejected+=batch.rejected;
      // Reutilizar las mismas claves, retiros y precondiciones del webhook. La sesión
      // de administración escribe con las reglas de Firestore y no viaja a Sorteapp.
      for(const event of batch.entries){
        if(Date.now()>=deadline){summary.more=true;break;}
        try {
          const result=await processSorteappRewardsEvent({
            projectId,databaseId,environment,event,fetcher:request,bearerToken:auth.slice(7),
          });
          if(result.duplicate)summary.duplicates++;else summary.recovered++;
        }catch(error){
          summary.errors++;
          summary.issue=storageIssue(error);
          // Solo las altas validadas y vigentes pueden aparecer en espera de persistencia.
          // Las denegaciones, fechas inválidas y conflictos nunca activan la vista temporal.
          if(error instanceof AgentError && error.status===503 && !error.message.includes('lectura '))
            (summary.waiting??=[]).push(waitingRegistration(event));
        }
      }
    }catch(error){
      if(options.view==='pending')throw error;
      summary.errors++;
      summary.issue??='No se pudo comprobar una organización o su cola';
    }
  }
  return summary;
}
