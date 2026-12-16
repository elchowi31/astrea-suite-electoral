// Correcciones manuales de un envío de encuesta (ubicación y respuestas guardadas).
// Las preguntas corregidas quedan anotadas en `answers._correcciones` para que una nueva
// sincronización con Kobo, Google Forms o un archivo no borre lo que se corrigió a mano.
import {coerceAnswer, matchOptionValues, type SurveyAnswer, type SurveyDefinition, type SurveyQuestion} from './surveys.js';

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
export function applyCorrections(definition: SurveyDefinition, answers: Record<string, SurveyAnswer>, edits: Record<string, unknown>) {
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
    if (JSON.stringify(value ?? null) === JSON.stringify(answers[name] ?? null)) continue;
    if (value === null) delete next[name]; else next[name] = value;
    changed.push(name);
  }
  if (changed.length) next[CORRECTIONS_FIELD] = [...new Set([...correctedFields(answers), ...changed])].sort();
  return {answers: next, changed};
}

/** Al volver a importar, las preguntas corregidas a mano conservan el valor corregido. */
export function keepCorrections(previous: Record<string, SurveyAnswer> | undefined, incoming: Record<string, SurveyAnswer>) {
  const fields = previous ? correctedFields(previous) : [];
  if (!fields.length) return incoming;
  const next: Record<string, SurveyAnswer> = {...incoming, [CORRECTIONS_FIELD]: fields};
  for (const name of fields) {
    if (previous![name] === undefined) delete next[name]; else next[name] = previous![name];
  }
  return next;
}

const sameSpot = (a: SurveyAnswer | undefined, b: SurveyAnswer | undefined) => {
  const parse = (value: SurveyAnswer | undefined) => typeof value === 'string' ? value.trim().split(/[\s,]+/).slice(0, 2).map(Number) : [];
  const [x, y] = [parse(a), parse(b)];
  return x.length === 2 && y.length === 2 && x.every(Number.isFinite) && Math.abs(x[0] - y[0]) < 5e-4 && Math.abs(x[1] - y[1]) < 5e-4;
};

/**
 * Cambios para mover un envío a otra ubicación. Se corrige la pregunta que dibuja el mapa y, además,
 * cualquier otra pregunta de ubicación del mismo envío que marcaba el mismo lugar, para que ninguna
 * vista siga mostrando el punto viejo. Las ubicaciones distintas (por ejemplo, otro sitio visitado) no se tocan.
 */
export function relocationEdits(definition: SurveyDefinition, answers: Record<string, SurveyAnswer>, field: string, latitude: number, longitude: number) {
  const value = `${latitude} ${longitude}`;
  const edits: Record<string, string> = {[field]: value};
  for (const q of editableQuestions(definition)) {
    if (q.type === 'geopoint' && q.name !== field && sameSpot(answers[q.name], answers[field])) edits[q.name] = value;
  }
  return edits;
}
