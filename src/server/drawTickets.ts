import {randomInt} from 'node:crypto';
import {AgentError} from '../lib/requestAgent.js';

export type Tickets=Record<string,number>;

// Muestreo sin reemplazo. Se conserva la reserva aunque una persona se retire.
export function allocateTickets(previous:Tickets|undefined,ids:string[]):Tickets{
  const tickets={...previous};
  const pending=[...new Set(ids)].filter(id=>!tickets[id]);
  const used=Object.values(tickets);
  const occupied=new Set(used);
  if(occupied.size!==used.length||used.some(n=>!Number.isInteger(n)||n<1||n>9999))
    throw new AgentError('Revise los números del sorteo antes de continuar.',409);
  if(!pending.length)return tickets;
  const available:number[]=[];
  for(let n=1;n<=9999;n++)if(!occupied.has(n))available.push(n);
  if(available.length<pending.length)throw new AgentError('Ya se asignaron todos los números de este sorteo.',409);
  for(const id of pending){
    const index=randomInt(available.length);
    tickets[id]=available[index];
    const end=available.pop()!;
    if(index<available.length)available[index]=end;
  }
  return tickets;
}
