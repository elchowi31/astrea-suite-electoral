import {fullLabel, isPersonalField, normalizeKeyText, summarizeQuestion,
  type QuestionSummary, type SurveyDefinition, type SurveyResponse} from './surveys.js';

const general='observaciones_generales';
const categories=[
  ['yes','Sí votaría'],['no','No votaría'],['unclear','Sin postura explícita'],['blank','Sin observación'],
] as const;
type Category=typeof categories[number][0];

// Se cuentan expresiones del campo de cierre. Un «sí» aislado, una buena
// calificación o el apoyo a la continuidad de la obra no indican intención de voto.
function declaration(value:unknown):Category {
  if(value==null||typeof value==='string'&&!value.trim())return 'blank';
  if(typeof value!=='string')return 'unclear';
  const text=normalizeKeyText(value);
  if(/[¿?]/.test(value)||/\b(no (?:lo )?(?:se|sabe|sabemos|saben|sabria|sabia|tiene claro|esta segur[oa]|estoy segur[oa]|ha decidido|he decidido|responde|opina|contesta)|duda|no (?:esta|estoy) decidid[oa]|no decidid[oa]|indecis[oa]|depende|de pronto|tal vez|quizas?|posiblemente|probablemente|a lo mejor|creo que|cree que|no es cierto|no dijo|no dice|no asegura|no afirma|no cree|no creo|no es seguro|no sabe si|aun no|todavia no|en blanco)\b/.test(text))return 'unclear';
  const deny=/\b(?:no|nunca|jamas|tampoco)(?: (?:le|lo|la|se|les|volveria a|voy a|va a|estoy dispuest[oa] a|esta dispuest[oa] a|pienso|quiero))? (?:votaria|votare|votar)\b/g;
  const negative=deny.test(text);
  const rest=text.replace(deny,' ');
  const positive=/\bsi (?:le |lo |la |se |les |volveria a )?(?:votaria|votare)\b/.test(rest)
    || /^(?:(?:(?:la persona|el encuestado|la encuestada) )?(?:dice|dijo|manifiesta|afirma|indica|expresa|asegura|responde) (?:que )?)?(?:yo )?(?:si )?(?:(?:le |lo |la |se |les )?(?:votaria|votare)|(?:estoy dispuest[ao] a|esta dispuest[ao] a|voy a|va a|volveria a|pienso|quiero) votar)\b/.test(rest);
  if(/\b(?:votaria|votare|votar) (?:solo si|unicamente si|si|siempre (?:que|y cuando)|con la condicion|dependiendo|en contra|por nadie)\b/.test(text)||/\b(?:no|nunca|jamas)\b/.test(rest)&&positive)return 'unclear';
  if(negative&&/\b(?:votaria|votare|votar)\b/.test(rest))return 'unclear';
  return negative?'no':positive?'yes':'unclear';
}

// Únicamente totales de la muestra completa, sin vincular la categoría a la
// ficha, a una dirección, a un segmento, a una exportación de filas o al mapa.
export function observationTotals(def:SurveyDefinition,kept:SurveyResponse[]){
  const q=def.questions.find(f=>f.name===general);
  if(!q||!['text','paragraph'].includes(q.type)||q.personal||isPersonalField(q.name,q.label)||
    !['q08_general','q14_continuidad'].every(key=>def.questions.some(f=>f.name===key)))return null;
  const n={yes:0,no:0,unclear:0,blank:0};
  for(const r of kept)n[declaration(r.answers[general])]++;
  return {total:kept.length,explicit:n.yes+n.no,rows:categories.map(([key,label])=>({key,label,count:n[key]}))};
}

export function surveyCoverage(def:SurveyDefinition,selected:SurveyResponse[],stats:QuestionSummary[]){
  const sections=new Map((def.sections||[]).map(s=>[s.id,s.title]));
  const known=new Map(stats.map(s=>[s.name,s]));
  return def.questions.filter(q=>q.type!=='note').map(q=>{
    const reserved=q.personal||isPersonalField(q.name,q.label);
    const summary=reserved?undefined:known.get(q.name)??summarizeQuestion(q,selected);
    const answered=reserved?null:summary?.answered??selected.filter(row=>{
      const value=row.answers[q.name];
      return value!=null&&String(value).trim()!=='';
    }).length;
    const label=q.group&&q.group!==q.label&&!q.group.startsWith('grupo_edad_')?fullLabel(q):q.label;
    return {name:q.name,label:label||q.name,section:sections.get(q.section||'')||'Datos generales',answered,type:q.type};
  });
}
