export type VerificationStep='received'|'stored'|'sent'|'delivered';
export type WhatsappVerification={id:string;phrase:string;messageId?:string;step?:VerificationStep};
export const testPhrase=(id:string)=>'Prueba Astrea '+id.slice(-10).toUpperCase();
export function matchesTest(text:string,id:string){
 return text.trim().toLowerCase()===testPhrase(id).toLowerCase();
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
