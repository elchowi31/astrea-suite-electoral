import type {UserProfile} from '../types.js';

type Actor=Pick<UserProfile,'role'|'uid'|'tenantId'|'assignedCandidateId'>;
type Scope={tenantId:string;ownerId:string;candidateId?:string};
export const supervisesSurveys=(role:string)=>role==='AdminGlobal'||role==='AdminTenant';
export const candidateRole=(role:string)=>['Gobernador','Alcalde','Diputado','Concejal','JefePolitico'].includes(role);
export const operatesSurveys=(role:string)=>supervisesSurveys(role)||candidateRole(role)||['Supervisor','Operador','LiderVeredal'].includes(role);

export function canReadSurveyResults(user:Actor,survey:Scope){
  if(user.role==='AdminGlobal')return true;
  if(user.tenantId!==survey.tenantId||!operatesSurveys(user.role))return false;
  return user.role==='AdminTenant'||survey.ownerId===user.uid||
    (candidateRole(user.role)&&!!user.assignedCandidateId&&user.assignedCandidateId===survey.candidateId);
}
