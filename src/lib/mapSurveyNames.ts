import {canReadSurveyResults, candidateRole, supervisesSurveys} from './surveyAccess';
import {FOLLOW_UP_PAGE_SIZE, type FollowUpCard} from './surveyFollowUp';
import type {UserProfile} from '../types';
import type {SurveyResponse} from './surveys';
import type {StoredSurvey} from './surveyStore';

type Source = {
  enabled:boolean; paving:boolean; tenantId:string;
  user:Pick<UserProfile,'uid'|'role'|'tenantId'|'assignedCandidateId'|'active'|'accessVersion'>;
  entryFor:(id:string)=> {
    field:string;
    survey:Pick<StoredSurvey,'id'|'ownerId'|'tenantId'|'candidateId'|'externalId'|'source'|'definition'|'revision'>;
    response:Pick<SurveyResponse,'id'|'source'|'externalId'|'submittedAt'|'householdKey'>;
  } | undefined;
};
type ListNames = (tenantId:string, surveyId:string, input:{action:'list';ids:string[]})=>Promise<FollowUpCard[]>;

/** Solo consulta la página visible. Los identificadores de Kobo son locales a cada formulario. */
export function surveyNamePage(layer:Source, ids:readonly string[]) {
  const {user,tenantId}=layer;
  if (!layer.enabled || layer.paving || !tenantId || !user.uid || user.active===false ||
      !(supervisesSurveys(user.role)||candidateRole(user.role)) ||
      !ids.length || ids.length>FOLLOW_UP_PAGE_SIZE) return;
  const groups=new Map<string,Map<string,string>>();
  const versions=[];
  for(const pointId of new Set(ids)){
    const entry=layer.entryFor(pointId);
    if(!entry || entry.field!=='ubicacion_gps')continue;
    const {survey,response}=entry, id=response.externalId;
    if(survey.tenantId!==tenantId || !canReadSurveyResults(user,survey) ||
       survey.source!=='kobo' || !survey.externalId || response.source!=='kobo' ||
       !id || !/^\d{1,18}$/.test(id) || response.id!==survey.id+'--kobo-'+id ||
       !['nombre_encuestado','ubicacion_gps'].every(name=>survey.definition.questions.some(q=>q.name===name)))continue;
    const rows=groups.get(survey.id) ?? new Map<string,string>();
    rows.set(id,pointId);
    groups.set(survey.id,rows);
    versions.push([pointId,survey.id,survey.externalId,survey.revision,id,response.submittedAt,response.householdKey]);
  }
  if(!groups.size)return;
  const key=JSON.stringify([tenantId,user.tenantId,user.uid,user.role,user.assignedCandidateId,user.accessVersion,versions]);
  return {tenantId,groups,key};
}

/** No expone la constancia, los datos de contacto ni las coordenadas originales. */
export async function loadSurveyNames(page:ReturnType<typeof surveyNamePage>, list:ListNames) {
  const names=new Map<string,string>();
  let failed=false;
  if(page)await Promise.all(Array.from(page.groups,async ([surveyId,rows])=>{
    const ids=Array.from(rows.keys());
    try{
      const cards=await list(page.tenantId,surveyId,{action:'list',ids});
      if(cards.length!==ids.length || cards.some((card,i)=>card.id!==ids[i])){failed=true;return;}
      for(const card of cards){
        if(card.state!=='active' || card.visitAllowed!==true || card.problem)continue;
        if(typeof card.name==='string' && card.name.trim())names.set(rows.get(card.id)!,card.name.trim());
      }
    }catch{failed=true;}
  }));
  return {names,failed};
}
