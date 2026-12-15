export type VerificationStep='received'|'stored'|'sent'|'delivered';
export type WhatsappVerification={id:string;phrase:string;messageId?:string;step?:VerificationStep};
// The digits only select an isolated message. They never authenticate a user.
export const testPhrase=(id:string)=>'Astrea '+String(parseInt(id.slice(-8),16)%10000).padStart(4,'0');
export function testChatUrl(phone:string,id:string,requests=false){
 const number=phone.replace(/[+\s()-]/g,'');
 if(!/^\d{8,15}$/.test(number)||!/^wa-test-[a-f0-9]{32}$/.test(id))return '';
 return 'https://wa.me/'+number+'?text='+encodeURIComponent(testPhrase(id)+(requests?' transporte comida publicidad':''));
}
export function matchesTest(text:string,id:string){
 if(!/^wa-test-[a-f0-9]{32}$/.test(id))return false;
 const normalized=text.trim().replace(/\s+/g,' ').toLowerCase();
 return normalized===testPhrase(id).toLowerCase()||normalized==='prueba astrea '+id.slice(-10);
}
const steps:VerificationStep[]=['received','stored','sent','delivered'];
export function mergeVerification(run:WhatsappVerification,step:VerificationStep,messageId:string):WhatsappVerification{
 if(!steps.includes(step)||!/^[a-f0-9]{64}$/.test(messageId)||run.messageId&&messageId!==run.messageId)return run;
 if(run.step&&steps.indexOf(run.step)>=steps.indexOf(step))return run;
 return {...run,step,messageId};
}
export function testActivity(data:Record<string,any>|undefined,scope:{sessionId:string;tenantId:string;eventId:string}){
 if(!data||data.sessionId!==scope.sessionId||data.tenantId!==scope.tenantId||data.eventId!==scope.eventId)return;
 const step=data.testStep as VerificationStep;
 const proof=steps.includes(step)&&/^[a-f0-9]{64}$/.test(data.testMessageId||'')?{step,messageId:String(data.testMessageId)}:undefined;
 const heartbeat=Date.parse(data.lastHeartbeatAt);
 const live=data.stage!=='stopped'&&data.stage!=='starting'&&data.stage!=='pairing'&&Math.abs(Date.now()-heartbeat)<75000;
 return {live,proof,complete:!!proof&&data.stage==='stopped'&&data.testComplete===true};
}
export function verifiedTest(draft:any,receipt:any,expected:{uid:string;tenantId:string;id:string;messageId:string}){
 return draft?.id===expected.id && draft.ownerUid===expected.uid && draft.tenantId===expected.tenantId
  && draft.status==='draft' && draft.requestId==='' && draft.revision===1
  && draft.messages?.length===2 && draft.messages[0]?.role==='user'
  && typeof draft.messages[0].text==='string' && matchesTest(draft.messages[0].text,expected.id)
  && draft.messages[1]?.role==='assistant' && typeof draft.messages[1].text==='string' && !!draft.messages[1].text.trim()
  && receipt?.messageId===expected.messageId && receipt.revision===1 && receipt.ownerUid===expected.uid
  && receipt.tenantId===expected.tenantId && receipt.createdAt===draft.updatedAt && Number.isFinite(Date.parse(receipt.createdAt));
}
