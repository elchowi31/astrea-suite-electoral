import {AgentError,advanceAgent,isRequestConfirmation,validateAgentTurn,validateDraft,type AgentContext,type AgentConversation,type AgentDraft,type AgentTurn} from './requestAgent.js';
import {requestReference} from './requestReference.js';
import {TRANSPORT_RESOURCE} from './operations.js';

export const MAX_WHATSAPP_ITEMS=8;
type Plan={items:AgentDraft[];details:string;editing?:number};
type PlanDraft=AgentDraft&{whatsappPlan?:Plan};
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const words:Record<string,number>={un:1,una:1,uno:1,dos:2,tres:3,cuatro:4,cinco:5,seis:6,siete:7,ocho:8,nueve:9,diez:10,once:11,doce:12,trece:13,catorce:14,quince:15,dieciseis:16,diecisiete:17,dieciocho:18,diecinueve:19,veinte:20,veintiuno:21,veintiun:21,veintiuna:21,veintidos:22,veintitres:23,veinticuatro:24,veinticinco:25,veintiseis:26,veintisiete:27,veintiocho:28,veintinueve:29,treinta:30,cuarenta:40,cincuenta:50,sesenta:60,setenta:70,ochenta:80,noventa:90,cien:100,ciento:100,doscientos:200,trescientos:300,cuatrocientos:400,quinientos:500,seiscientos:600,setecientos:700,ochocientos:800,novecientos:900};
const units='(?:un|una|uno|dos|tres|cuatro|cinco|seis|siete|ocho|nueve)';
const tens='(?:(?:treinta|cuarenta|cincuenta|sesenta|setenta|ochenta|noventa)(?:\\s+y\\s+'+units+')?|'+Object.keys(words).filter(w=>words[w]<30).join('|')+')';
const number='(?:\\d+(?:[.,]\\d+)?|(?:cien|ciento|doscientos|trescientos|cuatrocientos|quinientos|seiscientos|setecientos|ochocientos|novecientos)(?:\\s+'+tens+')?|'+tens+')';
const numberValue=(text:string)=>{const n=normalize(text);if(/^\d/.test(n))return Number(n.replace(',','.'));return n.split(/\s+/).filter(t=>t!=='y').reduce((total,t)=>total+(words[t]||0),0);};
const aliases='transporte(?:\\s+de\\s+pasajeros)?|pasajeros?|personas|cupos|almuerzos?|desayunos?|cenas?|raciones?|comida|alimentacion|refrigerios?|meriendas?|hidratacion|botellas?\\s+de\\s+agua|(?:servicios?\\s+de\\s+)?publicidad|anuncios?|pauta|volantes?|afiches?|impresos?|pendones?|vallas?|galones?(?:\\s+de\\s+(?:gasolina|diesel|acpm))?|combustible|gasolina|diesel|acpm|uniformes?|camisetas?|sillas?|mesas?|sonido|tarima|montaje|avanzada';
function resource(alias:string){
 if(/transporte|pasajer|personas|cupos/.test(alias))return TRANSPORT_RESOURCE;
 if(/almuerzo|desayuno|cena|racion|comida|alimentacion/.test(alias))return 'Alimentación';
 if(/refrigerio|merienda|hidratacion|agua/.test(alias))return 'Refrigerios e hidratación';
 if(/volante|afiche|impreso/.test(alias))return 'Impresos y señalización';
 if(/publicidad|anuncio|pauta|pendon|valla/.test(alias))return 'Publicidad y medios';
 if(/galon|combustible|gasolina|diesel|acpm/.test(alias))return 'Combustible';
 if(/uniforme/.test(alias))return 'Uniformes del equipo';
 if(/camiseta/.test(alias))return 'Camisetas para asistentes';
 if(/sillas|mesas/.test(alias))return 'Sede y mobiliario';
 if(/sonido|tarima/.test(alias))return 'Sonido, tarima y evento';
 return 'Avanzada y montaje';
}
/** Quantities must touch their resource phrase; dates and hours elsewhere are never quantities. */
export function parseWhatsappItems(text:string,defaults:AgentDraft){
 const n=normalize(text),pattern=new RegExp('\\b(?:(?<before>'+number+')\\s+(?:de\\s+)?)?(?<alias>'+aliases+')\\b','g');
 const matches=[...n.matchAll(pattern)],items:AgentDraft[]=[],ranges:{start:number;end:number}[]=[];
 for(const match of matches){
  const alias=match.groups!.alias,name=resource(alias);let quantity=match.groups!.before?numberValue(match.groups!.before):undefined;
  let end=match.index!+match[0].length;
  if(name===TRANSPORT_RESOURCE&&alias.startsWith('transporte')){
   const after=n.slice(end).match(new RegExp('^\\s+(?:para|de)\\s+('+number+')\\s*(?:personas|pasajeros|cupos)?\\b'));
   if(after){quantity=numberValue(after[1]);end+=after[0].length;}
  }
  if(quantity===undefined){const after=n.slice(end).match(new RegExp('^\\s+(?:a|por|son|seran)\\s+('+number+')\\b'));if(after){quantity=numberValue(after[1]);end+=after[0].length;}}
  if(ranges.some(r=>match.index!<r.end))continue;
  // A resource mentioned in a route is not an extra item without its own quantity.
  if(quantity===undefined&&items.some(i=>i.resource===name)&&!/[;,\n]|\by\b/.test(n.slice(ranges.at(-1)?.end,match.index)))continue;
  if(name==='Sede y mobiliario')quantity=undefined;
  items.push({...defaults,resource:name,...(quantity===undefined?{}:{quantity}),description:name==='Sede y mobiliario'?match[0]:alias,unitCost:0});
  ranges.push({start:match.index!,end});
 }
 let details=text;for(const range of ranges.slice().reverse())details=details.slice(0,range.start)+' '+details.slice(range.end);
 details=details.replace(/\b(?:necesito|necesitamos|quiero|solicito|por favor|también|además)\b/gi,' ').replace(/^[\s,;:.]+|[\s,;:.]+$/g,'').replace(/^(?:y\s+)+|(?:\s+y)+$/gi,'').replace(/\s+/g,' ').trim();
 return {items,details};
}
export function whatsappItems(c:AgentConversation):AgentDraft[]{
 const plan=(c.draft as PlanDraft).whatsappPlan;
 if(!plan)return [c.draft];
 if(!Array.isArray(plan.items)||!plan.items.length||plan.items.length>MAX_WHATSAPP_ITEMS)throw new AgentError('Revise la lista de recursos.');
 return plan.items;
}
export function whatsappRequestIds(c:AgentConversation){return whatsappItems(c).map((_,i)=>'agent-'+c.ownerUid+'-'+c.id+(i?'-'+(i+1):''));}
export function whatsappCreated(c:AgentConversation,closed=false){
 return (closed?'Su petición ya está guardada. No necesita confirmarla otra vez.':'¡Listo! Su petición quedó registrada para revisión de coordinación.')+'\n'+whatsappItems(c).map((item,i)=>`${i+1}. ${item.resource}: ${item.quantity} · Requisición ${requestReference(whatsappRequestIds(c)[i])}`).join('\n')+(closed?'\n':'\nEstado: pendiente de revisión. Coordinación gestionará la asignación según disponibilidad.\n')+'Puede escribir «estado» para consultar o «nueva solicitud» si necesita algo más.';
}
function missingDetails(details:string,transport:boolean){
 const n=normalize(details),missing:string[]=[];
 if(!/\b(hoy|manana|lunes|martes|miercoles|jueves|viernes|sabado|domingo|fecha|dia)\b|\d{1,2}[/-]\d{1,2}|\b\d{1,2}\s+de\s+[a-z]+/.test(n))missing.push('fecha');
 if(!/\ba las\s+[\w]+|\d{1,2}:\d{2}|\d{1,2}\s*(am|pm|a\.\s*m|p\.\s*m|horas)|mediodia|medianoche/.test(n))missing.push('hora');
 if(!/\b(en|desde|hacia|hasta|lugar|destino|sede|parque|barrio|salon|colegio)\b/.test(n))missing.push('lugar');
 if(transport&&!/\b(desde|de)\b.+\b(a|hacia|hasta)\b/.test(n))missing.push('origen y destino del transporte');
 if(transport&&!/regreso|vuelta|solo ida|solamente ida|una via/.test(n))missing.push('si el transporte necesita regreso');
 return missing;
}
export function whatsappReview(plan:Plan,c:AgentContext){
 const list=plan.items.map((item,i)=>`${i+1}. ${item.resource}${item.resource==='Alimentación'?' ('+item.description.split('\nDetalles:')[0]+')':''}: ${item.quantity??'indique cantidad'}${item.resource==='Sede y mobiliario'?' días':''}`).join('\n');
 const quantities=plan.items.map((item,i)=>item.quantity===undefined?String(i+1):'').filter(Boolean);
 if(plan.editing!==undefined)return `Vamos a corregir el renglón ${plan.editing+1}. Escriba la nueva cantidad y, si cambia, el recurso. Por ejemplo: «ahora son 15 almuerzos».`;
 if(quantities.length)return `Tengo esta lista:\n${list}\nIndique las cantidades de los renglones ${quantities.join(', ')}. Puede enviarlas juntas con el nombre del recurso.`;
 const missing=missingDetails(plan.details,plan.items.some(i=>i.resource===TRANSPORT_RESOURCE));
 if(missing.length)return `Tengo esta lista:\n${list}\nPara completarla, indíqueme ${missing.join(', ')}. Puede enviar todos esos datos en un solo mensaje.`;
 return `Revise su petición:\n${list}\nDetalles: ${plan.details}\nLíder solicitante: ${c.leaders.find(l=>l.id===plan.items[0].leaderId)?.name||''}\nMunicipio: ${plan.items[0].municipality}\nJornada: ${c.events.find(e=>e.id===plan.items[0].eventId)?.name||'Operación general'}\nSi está bien, responda «confirmo todo». Puede corregirla escribiendo, por ejemplo, «cambia los almuerzos a 15», «editar 2», «agrega 10 refrigerios» o «quita 2». Para sustituir lugar, fecha u horario, escriba «detalles:» seguido de los datos completos actualizados. También puede cancelar.`;
}
export function advanceWhatsapp(previous:AgentConversation|undefined,turn:AgentTurn,c:AgentContext):AgentConversation{
 validateAgentTurn(turn);
 if(turn.action==='message'&&/^(humano|asesor|persona)$/i.test(turn.text?.trim()||''))return advanceAgent(previous&&(previous.draft as PlanDraft).whatsappPlan?{...previous,draft:whatsappItems(previous)[0]}:previous,turn,c);
 if(turn.action!=='message'&&turn.action!=='confirm')return advanceAgent(previous&&(previous.draft as PlanDraft).whatsappPlan?{...previous,draft:whatsappItems(previous)[0]}:previous,turn,c);
 if(!previous)return advanceAgent(previous,turn,c);
 if(previous.ownerUid!==c.uid||previous.tenantId!==c.tenantId)throw new AgentError('Conversación de otro ámbito.',403);
 if(turn.revision!==previous.revision)throw new AgentError('La conversación cambió. Reintente el mismo mensaje.',409);
 if(['submitted','cancelled','human'].includes(previous.status))throw new AgentError('La conversación ya terminó.',409);
 const prior=(previous.draft as PlanDraft).whatsappPlan;
 const defaults:AgentDraft={leaderId:previous.draft.leaderId,eventId:previous.draft.eventId,municipality:previous.draft.municipality,unitCost:0,direction:'Ida'};
 let plan:Plan=prior?{...prior,items:prior.items.map(i=>({...i}))}:{items:previous.draft.resource?[{...previous.draft}]:[],details:previous.draft.description||''};
 const text=turn.text||'',n=normalize(text);let reply='',status:AgentConversation['status']='draft';
 const confirm=turn.action==='confirm'||isRequestConfirmation(text)||/^(?:si[, ]+)?confirm(?:o|ar) (?:todo|todas|todas las solicitudes)(?: por favor)?[.!]?$/.test(n);
 if(confirm){
  if(previous.status!=='review'||!prior||prior.editing!==undefined||prior.items.some(i=>i.quantity===undefined)||missingDetails(prior.details,prior.items.some(i=>i.resource===TRANSPORT_RESOURCE)).length)throw new AgentError('Primero complete y revise el resumen.');
  status='submitted';
 }else{
  const parsed=parseWhatsappItems(text,defaults);
  const index=n.match(/^(?:editar|corregir|quita|quitar|elimina|eliminar|retira|retirar)\s+(?:el\s+)?(?:renglon\s+)?(\d+)\b/);
  const remove=/^(?:quita|quitar|elimina|eliminar|retira|retirar)\b/.test(n);
  const edit=/^(?:no\b|cambia|cambie|cambiar|corrige|corregir|ahora|editar|modifica)/.test(n);
  if(index){
   const at=Number(index[1])-1;if(!plan.items[at])throw new AgentError('Ese renglón no existe. Escriba el número que aparece en el resumen.');
   if(remove){if(plan.items.length===1)throw new AgentError('Para descartar toda la petición escriba «cancelar».');plan.items.splice(at,1);delete plan.editing;}
   else plan.editing=at;
  }else if(/^(?:editar|corregir|quiero corregir)$/.test(n))reply='Indique qué desea cambiar. Puede escribir «editar 2», «cambia los almuerzos a 15», «agrega 10 refrigerios» o «quita 2».';
  else if(/^detalles\s*:/.test(n)){plan.details=text.replace(/^detalles\s*:/i,'').trim();delete plan.editing;}
  else if(plan.editing!==undefined){
   const at=plan.editing;let replacement=parsed.items[0];
   if(parsed.items.length>1)throw new AgentError('Está editando un renglón. Indique la nueva cantidad y el recurso de ese renglón.');
   if(!replacement){const q=n.match(new RegExp('^(?:(?:no[, ]+)?(?:ahora )?(?:son|seran)\\s+)?('+number+')[.!]?$'));if(q)replacement={...plan.items[at],quantity:numberValue(q[1])};}
   if(!replacement||replacement.quantity===undefined)throw new AgentError('Indique la cantidad nueva, por ejemplo «15 almuerzos».');
   plan.items[at]={...replacement};delete plan.editing;
  }else if(parsed.items.length){
   if(!plan.items.length)plan={items:parsed.items,details:parsed.details};
   else if(remove){
    const names=new Set(parsed.items.map(i=>i.resource));const filtered=plan.items.filter(i=>!names.has(i.resource));
    if(!filtered.length)throw new AgentError('Para descartar toda la petición escriba «cancelar».');
    if(filtered.length===plan.items.length)throw new AgentError('No encontré ese recurso en la lista. Indique su número.');plan.items=filtered;
   }else if(!edit&&previous.status==='draft'&&parsed.items.every(i=>i.quantity===undefined)&&parsed.details){plan.details=[plan.details,parsed.details].filter(Boolean).join('. ');
   }else if(edit||plan.items.some(i=>i.quantity===undefined)){
    for(const item of parsed.items){
     const positions=plan.items.flatMap((v,i)=>v.resource===item.resource?[i]:[]);
     if(positions.length!==1)throw new AgentError('Indique el número del renglón con «editar 2», por ejemplo.');
     let quantity=item.quantity;
     if(quantity===undefined)throw new AgentError('Indique la nueva cantidad y el recurso.');plan.items[positions[0]].quantity=quantity;
    }
   }else if(/^(?:agrega|agregar|agregue|anade|anadir|incluye|incluir|tambien|ademas)\b/.test(n))plan.items.push(...parsed.items);
   else reply='Ya tengo una lista en revisión. Para cambiarla, escriba «cambia los almuerzos a 15»; para ampliarla, «agrega 10 refrigerios».';
  }else if(!plan.items.length)reply='Cuénteme qué recursos necesita y las cantidades. Por ejemplo: «10 almuerzos y transporte para 5 personas». Puede enviar todo en un solo mensaje.';
  else{
   const q=n.match(new RegExp('^(?:(?:no[, ]+)?(?:ahora )?(?:son|seran)\\s+)?('+number+')[.!]?$'));
   const missing=plan.items.flatMap((i,k)=>i.quantity===undefined?[k]:[]);
   if(q&&(missing.length===1||plan.items.length===1))plan.items[missing[0]??0].quantity=numberValue(q[1]);
   else if(q)reply='Indique qué renglón quiere corregir, por ejemplo «editar 2».';
   else if(/^(?:no|cambia|cambiar|corrige)/.test(n))reply='Indique el recurso y la nueva cantidad, o use «detalles:» con lugar, fecha y horario actualizados.';
   else plan.details=[plan.details,text].filter(Boolean).join('. ');
  }
  if(plan.items.length>MAX_WHATSAPP_ITEMS)throw new AgentError(`Puedo reunir hasta ${MAX_WHATSAPP_ITEMS} renglones por petición. Reduzca la lista para continuar.`);
  if(plan.details.length>400)throw new AgentError('Resuma lugar, fecha, horario y trayectos en un mensaje de hasta 400 caracteres. La lista anterior se conserva.');
  if(plan.items.length){
   for(const item of plan.items){if(item.resource===TRANSPORT_RESOURCE)item.direction=/\b(?:solo|solamente|unicamente) regreso\b/.test(normalize(plan.details))?'Regreso':'Ida';item.description=item.description.split('\nDetalles:')[0]+'\nDetalles: '+(plan.details||'Datos de entrega por completar');validateDraft(item);if(!c.leaders.some(l=>l.id===item.leaderId)||!c.events.some(e=>e.id===item.eventId))throw new AgentError('Revise el responsable y la jornada de recepción.');}
   const ready=!reply&&plan.items.every(i=>i.quantity!==undefined)&&plan.editing===undefined&&!missingDetails(plan.details,plan.items.some(i=>i.resource===TRANSPORT_RESOURCE)).length;
   status=ready?'review':'draft';reply=reply||whatsappReview(plan,c);
  }
 }
 const draft=plan.items.length?{...plan.items[0],whatsappPlan:plan}:previous.draft;
 const result:AgentConversation={...previous,draft,status,revision:previous.revision+1,updatedAt:new Date().toISOString(),requestId:status==='submitted'?'agent-'+c.uid+'-'+previous.id:'',messages:[]};
 if(status==='submitted')reply=whatsappCreated(result);
 result.messages=[...previous.messages,{role:'user' as const,text:text||'Confirmar todo'},{role:'assistant' as const,text:reply}].slice(-30);
 return result;
}
