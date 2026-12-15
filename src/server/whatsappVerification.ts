import {kitTurnClient} from '../../integrations/claude-kit/astrea-adapter.js';
import {matchesTest,verifiedTest} from '../lib/whatsappVerification.js';
import {AgentError} from '../lib/requestAgent.js';
import {decodeFields} from './requestAgent.js';

// One technical draft belonging to the authenticated operator. The sender
// cannot choose the identity, organization, URL, action or any request fields.
export async function verifyWhatsappTurn(options:{
 base:string;uid:string;token:string;tenantId:string;id:string;messageId:string;text:string;fetcher?:typeof fetch;
}){
 const {base,uid,token,tenantId,id,messageId,text,fetcher=fetch}=options;
 if(!/^wa-test-[a-f0-9]{32}$/.test(id)||!/^[a-f0-9]{64}$/.test(messageId)||!matchesTest(text,id)){
  throw new AgentError('La frase de prueba no corresponde a esta sesión.');
 }
 const failed=()=>new AgentError('No se pudo comprobar el mensaje y su recibo en Firestore. No se confirmó el envío.',503);
 const api=kitTurnClient('https://astrea-suite-electoral.vercel.app',{
  uid,tenantId,conversationId:id,getIdToken:async()=>token,setConversationId:async()=>{throw failed();}
 },fetcher);
 const turn={conversationId:id,messageId,revision:0,action:'message',text};
 // Fixed revision and stable ID allow a replay after a lost HTTP response
 // without appending a second message or overwriting the first one.
 let result;
 try{result=await api(turn);}catch{throw new AgentError('La API de Astrea no confirmó el mensaje. Revise la sesión y la conexión.',503);}
 if(!result.verified || result.conversation?.id!==id || result.conversation.ownerUid!==uid ||
    result.conversation.tenantId!==tenantId || result.conversation.revision!==1 || result.conversation.status!=='draft')throw failed();
 const path=base+'/usuarios/'+encodeURIComponent(uid)+'/agent_conversations/'+id;
 const read=async(url:string)=>{
  const res=await fetcher(url,{headers:{Authorization:'Bearer '+token},redirect:'error',signal:AbortSignal.timeout(12000)});
  if(!res.ok)throw failed();
  return decodeFields((await res.json()).fields);
 };
 const [draft,receipt]=await Promise.all([read(path),read(path+'/receipts/'+messageId)]);
 if(!verifiedTest(draft,receipt,options)||draft.messages[0].text!==text||draft.messages[1].text!==result.reply)throw failed();
 return {reply:`Astrea recibió tu prueba y comprobó el registro en Firestore. Referencia ${id.slice(-6).toUpperCase()}. No se creó una solicitud de recursos.\n\n${result.reply}`};
}
