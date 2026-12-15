import {createHash} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';
import {leaderName,leaderWhatsapp} from '../lib/leaderWhatsapp.js';
import {decodeFields,encodeFields} from './requestAgent.js';
type Contact={id:string;fullName:string;phone:string;tenantId:string;recordKind?:string;active?:boolean;status?:string};
type Options={projectId:string;databaseId:string;token:string;uid:string;tenantId:string;origin?:string;fetcher?:typeof fetch};
export function whatsappLeader(options:Options){
 const root=`projects/${options.projectId}/databases/${options.databaseId}/documents`,base=`${options.origin||'https://firestore.googleapis.com'}/v1/${root}`,request=options.fetcher||fetch;
 const headers={Authorization:'Bearer '+options.token,'Content-Type':'application/json'};
 async function call(path:string,body?:unknown){
  const response=await request(base+path,{headers,method:body===undefined?'GET':'POST',...(body===undefined?{}:{body:JSON.stringify(body)}),signal:AbortSignal.timeout(15000)});
  if(response.status===404&&body===undefined)return null;
  if(!response.ok)throw new AgentError('No pude verificar su registro de líder. Reintente en un momento; aún no se creó ninguna solicitud.',response.status===409||response.status===412?409:503);
  return response.json();
 }
 return async(phone:string,messageId:string,text:string):Promise<{leader?:Contact;text?:string;reply?:string}>=>{
  const verifiedPhone=leaderWhatsapp(phone);
  if(!verifiedPhone)return {reply:'Para registrar solicitudes debo verificar el WhatsApp remitente con los líderes de esta organización. No pude obtener su número verificado del canal. Coordinación debe revisar la vinculación; escribir un número o un nombre aquí no sustituye esa verificación.'};
  let contacts:Contact[]=[],cursor:string|undefined;
  for(let page=0;page<20;page++){
   const rows=await call(':runQuery',{structuredQuery:{from:[{collectionId:'lideres'}],where:{fieldFilter:{field:{fieldPath:'tenantId'},op:'EQUAL',value:{stringValue:options.tenantId}}},select:{fields:['id','fullName','phone','tenantId','recordKind','active','status'].map(fieldPath=>({fieldPath}))},orderBy:[{field:{fieldPath:'__name__'},direction:'ASCENDING'}],limit:500,...(cursor?{startAt:{values:[{referenceValue:cursor}],before:false}}:{})}});
   const documents=(rows||[]).filter((row:any)=>row.document).map((row:any)=>row.document);
   contacts.push(...documents.map((row:any)=>decodeFields(row.fields) as Contact));
   if(documents.length<500)break;
   cursor=documents.at(-1).name;if(page===19)throw new AgentError('El directorio requiere revisión de coordinación; no se ha registrado la petición.');
  }
  const matches=contacts.filter(c=>c.tenantId===options.tenantId&&c.recordKind!=='whatsapp-operator'&&c.active!==false&&!['Inactivo','Bloqueado','Retirado'].includes(c.status||'')&&leaderWhatsapp(c.phone)===verifiedPhone);
  if(matches.length!==1)return {reply:matches.length?'Su WhatsApp figura en más de una ficha de líder de esta organización. Coordinación debe corregir el registro duplicado antes de continuar.':'Su WhatsApp no está registrado como líder de esta organización. Pida a coordinación que lo guarde en su ficha de líder con el indicativo del país. No he creado solicitudes ni lo he asignado al responsable del canal.'};
  const leader=matches[0];if(!/^[\w-]{1,120}$/.test(leader.id)||!leader.fullName)throw new AgentError('La ficha de líder requiere revisión.');
  const digest=createHash('sha256').update(JSON.stringify([options.tenantId,leader.id,verifiedPhone])).digest('hex');
  const id='wa-identity-'+digest,path=`usuarios/${options.uid}/agent_conversations/${id}`;
  const stored=await call('/'+path),saved=stored?decodeFields(stored.fields):undefined;
  if(saved&&(saved.tenantId!==options.tenantId||saved.ownerUid!==options.uid||saved.id!==id))throw new AgentError('La identificación pertenece a otro ámbito.',403);
  const identity=saved?.draft?.whatsappIdentity;
  const name=leaderName(leader.fullName);
  if(identity?.verified===true&&identity.leaderId===leader.id&&identity.name===name)return {leader,text:identity.confirmation===messageId&&identity.pendingText?identity.pendingText:text};
  const supplied=leaderName(text.replace(/^(?:hola[, ]*)?(?:soy|mi nombre es|me llamo|el l[ií]der es)\s+/i,'').split(/[,;\n]|\s+y\s+(?=necesito|solicito|quiero)/i)[0]);
  const verified=supplied===name;
  const pendingText=identity?.pendingText||(!/^(hola|buenas|ayuda|menu|opciones|formulario)$/i.test(text.trim())&&!verified?text:'');
  const updatedAt=new Date().toISOString();
  const record={id,tenantId:options.tenantId,ownerUid:options.uid,revision:(saved?.revision||0)+1,status:'draft',draft:{whatsappIdentity:{leaderId:leader.id,name,verified,pendingText,...(verified?{confirmation:messageId}:{})}},messages:[],updatedAt,requestId:''};
  await call(':commit',{writes:[{update:{name:root+'/'+path,fields:encodeFields(record)},currentDocument:stored?{updateTime:stored.updateTime}:{exists:false}}]});
  if(!verified)return {reply:'Antes de continuar, indíqueme su nombre completo tal como está registrado en la ficha de líder. Solo lo pediré una vez para este WhatsApp y organización. Conservaré lo que ya escribió para retomar su petición.'};
  return {leader,text:pendingText||(/\b(necesito|solicito|quiero)\b/i.test(text)?text:'hola')};
 };
}
