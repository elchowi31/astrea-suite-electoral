import type {Coordinate} from './territorialMaps.js';
import {validLocation} from './territorialMaps.js';
import {validRating,validSurveyDate,type SurveyResponse} from './surveys.js';
import {displayLabel, type Prepared} from './surveyAnalytics.js';

export const FOLLOW_UP_PAGE_SIZE = 6;
export const SATISFACTION = [
  {label:'Todas las notas',values:[]},
  {label:'Insatisfechos · 1–2',values:['1','2']},
  {label:'Regular · 3',values:['3']},
  {label:'Satisfechos · 4–5',values:['4','5']},
];
export type FollowUpRequest =
  | {action:'list'|'register'; ids:string[]}
  | {action:'detail'; id:string}
  | {action:'grant'; id:string; revision:number; evidence:string; confirmed:boolean; phone:boolean; visit:boolean}
  | {action:'revoke'; id:string; revision:number};
export type VisitPoint = Coordinate & {accuracy?:number};
export type FollowUpCard = {
  id:string; revision:number; state:'pending'|'active'|'revoked'; name?:string;
  phoneAllowed?:boolean; visitAllowed?:boolean; phone?:string; location?:VisitPoint;
  problem?:string; automatic?:boolean;
};
export type FollowUpResult = {cards:FollowUpCard[]};

export function visitPoint(raw:unknown):VisitPoint|undefined{
  if(typeof raw!=='string')return;
  const parts=raw.trim().split(/\s+/);
  if(parts.length<2||parts.length>4||!parts.every(s=>/^-?\d+(?:\.\d+)?$/.test(s)))return;
  const [latitude,longitude,,accuracy]=parts.map(Number);
  if(!validLocation({latitude,longitude})||(!latitude&&!longitude))return;
  return {latitude,longitude,...(Number.isFinite(accuracy)&&accuracy>0?{accuracy}: {})};
}

const comments=new Set(['q09_detalle','q11_gusta','q12_entidad','q13_profesional','q14_motivo','observaciones_generales']);
/** Solo en la ficha verificada. Nunca usar para la exportación agregada. */
export function responseFacts(base:Prepared,row:SurveyResponse){
  return base.questions.flatMap(q=>{
    const value=row.answers[q.name];
    const label=displayLabel(q);
    if(q.type==='rating'){
      return validRating(value)?[{name:q.name,label,answer:String(value)+' / 5'}]:[];
    }
    if(q.type==='date'&&validSurveyDate(value))return [{name:q.name,label,answer:String(value)}];
    if((q.type==='integer'||q.type==='decimal')&&typeof value==='number'&&Number.isFinite(value)){
      return [{name:q.name,label:q.group&&q.group!==q.label?q.group+' · '+label:label,answer:value.toLocaleString('es-CO')}];
    }
    if((comments.has(q.name)||/^q0[1-8]_observaciones$/.test(q.name))&&typeof value==='string'&&value.trim()){
      return [{name:q.name,label,answer:value.trim()}];
    }
    const dimension=base.dimensions.find(d=>d.q.name===q.name);
    if(!dimension)return [];
    const selected=dimension.read(row);
    const labels=dimension.options.filter(o=>selected.includes(o.value)).map(o=>o.label);
    return labels.length?[{name:q.name,label,answer:labels.join(' · ')}]:[];
  });
}
