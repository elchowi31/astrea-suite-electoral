// Correcciones manuales de un envío de encuesta (ubicación y respuestas guardadas).
// Las preguntas corregidas quedan anotadas en `answers._correcciones` para que una nueva
// sincronización con Kobo, Google Forms o un archivo no borre lo que se corrigió a mano.
import {gpsMeta,localGpsIdentity,coerceAnswer, matchOptionValues, type SurveyAnswer, type SurveyDefinition, type SurveyQuestion} from './surveys.js';

export const CORRECTIONS_FIELD = '_correcciones';

/** Preguntas que se pueden corregir: las que la plataforma guarda (nunca datos personales, avisos ni cálculos). */
export function editableQuestions(definition: SurveyDefinition): SurveyQuestion[] {
  return definition.questions.filter(q => !q.personal && q.type !== 'note' && q.type !== 'calculated');
}

export function correctedFields(answers: Record<string, SurveyAnswer>): string[] {
  const value = answers[CORRECTIONS_FIELD];
  return Array.isArray(value) ? value.filter(item => typeof item === 'string') : [];
}

/**
 * Aplica los cambios al envío. Cada valor se normaliza como si viniera del formulario
 * (opciones por código, números, ubicación redondeada a unos 100 m). Devuelve las respuestas nuevas
 * y qué preguntas cambiaron; un valor vacío borra la respuesta.
 */
export function applyCorrections(definition: SurveyDefinition, answers: Record<string, SurveyAnswer>, edits: Record<string, unknown>, gps:Record<string,string>={}) {
  const allowed = new Map(editableQuestions(definition).map(q => [q.name, q]));
  const next: Record<string, SurveyAnswer> = {...answers};
  const changed: string[] = [];
  for (const [name, raw] of Object.entries(edits)) {
    const q = allowed.get(name);
    if (!q) throw new Error('Esta pregunta no se puede corregir desde la plataforma.');
    const value = matchOptionValues(q, coerceAnswer(q, raw));
    if (raw !== null && raw !== undefined && String(raw).trim() !== '' && value === null) {
      throw new Error(`Revise el valor de «${q.label}».`);
    }
    const fresh=q.type==='geopoint'?gps[name]:undefined;
    if (JSON.stringify(value ?? null) === JSON.stringify(answers[name] ?? null)&&(!fresh||fresh===answers[gpsMeta(name)])) continue;
    if(q.type==='geopoint'){
      if(value!==null&&fresh)next[gpsMeta(name)]=fresh;
      else delete next[gpsMeta(name)];
    }
    if (value === null) delete next[name]; else next[name] = value;
    changed.push(name);
  }
  if (changed.length) next[CORRECTIONS_FIELD] = [...new Set([...correctedFields(answers), ...changed])].sort();
  return {answers: next, changed};
}

export async function correctMappedAnswers(definition:SurveyDefinition,answers:Record<string,SurveyAnswer>,edits:Record<string,unknown>,tenantId:string){
  const keys:Record<string,string>={};
  for(const q of definition.questions){
    if(q.type!=='geopoint'||q.personal||!Object.hasOwn(edits,q.name))continue;
    const key=await localGpsIdentity(tenantId,edits[q.name]);
    if(key)keys[q.name]=key;
  }
  return applyCorrections(definition,answers,edits,keys);
}

/** Al volver a importar, las preguntas corregidas a mano conservan el valor corregido. */
export function keepCorrections(previous: Record<string, SurveyAnswer> | undefined, incoming: Record<string, SurveyAnswer>) {
  const fields = previous ? correctedFields(previous) : [];
  if (!fields.length) return incoming;
  const next: Record<string, SurveyAnswer> = {...incoming, [CORRECTIONS_FIELD]: fields};
  for (const name of fields) {
    const meta=gpsMeta(name);
    if(previous![meta]===undefined)delete next[meta];else next[meta]=previous![meta];
    if (previous![name] === undefined) delete next[name]; else next[name] = previous![name];
  }
  return next;
}
