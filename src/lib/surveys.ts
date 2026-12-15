// Encuestas y sondeos: modelo común para encuestas creadas en la app,
// formularios de KoboToolbox y formularios de Google.
// Autoría funcional: Wilson José Arias.
// Solo importa módulos sin dependencias de navegador, para que el servidor (api/) pueda usarlo tal cual.
import {captureFromRecord,validateFieldControl,type CaptureFields,type FieldControl,type SurveyCapture} from './surveyFieldControl.js';

export const SURVEY_QUESTION_TYPES = ['text', 'paragraph', 'integer', 'decimal', 'single', 'multiple', 'dropdown', 'date', 'rating', 'geopoint', 'note', 'calculated'] as const;
export type SurveyQuestionType = typeof SURVEY_QUESTION_TYPES[number];
export const SURVEY_TYPE_LABELS: Record<SurveyQuestionType, string> = {
  text: 'Texto corto', paragraph: 'Texto largo', integer: 'Número entero', decimal: 'Número decimal', single: 'Selección única',
  multiple: 'Selección múltiple', dropdown: 'Lista desplegable', date: 'Fecha', rating: 'Escala de 1 a 5', geopoint: 'Ubicación GPS',
  note: 'Nota informativa', calculated: 'Cálculo de origen',
};
export type SurveyOption = { value: string; label: string };
/** Se muestra cuando la respuesta de `question` es `equals` (o lo incluye, si es selección múltiple). */
export type SurveyCondition = { question: string; equals: string };
export type SurveyQuestion = {
  name: string; label: string; type: SurveyQuestionType; required: boolean;
  help?: string; options?: SurveyOption[]; section?: string; group?: string; path?: string;
  personal?: boolean; showIf?: SurveyCondition; min?: number; max?: number;
};
export type SurveySection = { id: string; title: string };
/** Regla de consistencia: `total` (o la suma de `sumOf`) debe ser igual al valor de `equals`. */
export type SurveyCheck = { equals: string; label: string; total?: string; sumOf?: string[] };
export type SurveySource = 'app' | 'kobo' | 'google-forms' | 'file';
export type SurveyDefinition = {
  title: string; description: string; sections: SurveySection[]; questions: SurveyQuestion[];
  source: SurveySource; dedupeKeys?: string[]; checks?: SurveyCheck[]; externalId?: string; version?: string;
  /** Control de campo (ubicación, horas y encuestador). Solo con él activo se guardan los puntos de captura. */
  fieldControl?: FieldControl;
  /** Metadatos de Kobo que dicen dónde y cuándo se tomó cada envío. */
  captureFields?: CaptureFields;
};
export type SurveyAnswer = string | number | string[] | null;
export type SurveyResponse = {
  id: string; submittedAt: string; answers: Record<string, SurveyAnswer>; source: SurveySource;
  externalId?: string; householdKey?: string; excluded?: boolean;
  /** Punto, horas y encuestador. Se guarda aparte, en una colección de acceso restringido. */
  capture?: SurveyCapture;
};

export const MAX_SURVEY_QUESTIONS = 200;
const NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
const PERSONAL_PATTERN = /(nombre|apellido|identificaci|c[eé]dula|documento|tel[eé]fono|celular|whats|correo|e-?mail|firma|direcci[oó]n|numero_casa|n[uú]mero de (la )?casa|placa)/i;

export function isPersonalField(name: string, label = ''): boolean {
  return PERSONAL_PATTERN.test(name) || PERSONAL_PATTERN.test(label);
}

export function normalizeKeyText(value: unknown): string {
  return String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function slugName(value: string, fallback = 'pregunta'): string {
  const slug = normalizeKeyText(value).replace(/ /g, '_').slice(0, 48);
  const named = /^[a-z_]/.test(slug) ? slug : `${fallback}_${slug}`;
  return NAME_PATTERN.test(named) ? named : fallback;
}

export function validateSurveyDefinition(survey: SurveyDefinition): string[] {
  const errors: string[] = [];
  if (!survey.title?.trim() || survey.title.length > 200) errors.push('La encuesta necesita un título de hasta 200 caracteres.');
  if ((survey.description || '').length > 2000) errors.push('La descripción supera 2.000 caracteres.');
  const answerable = survey.questions.filter(q => q.type !== 'note' && q.type !== 'calculated');
  if (!answerable.length) errors.push('Agregue al menos una pregunta.');
  if (survey.questions.length > MAX_SURVEY_QUESTIONS) errors.push(`La encuesta admite hasta ${MAX_SURVEY_QUESTIONS} preguntas.`);
  const names = new Set<string>();
  survey.questions.forEach((q, index) => {
    const at = `Pregunta ${index + 1}`;
    if (!NAME_PATTERN.test(q.name)) errors.push(`${at}: el nombre interno solo admite letras, números y guion bajo.`);
    if (names.has(q.name)) errors.push(`${at}: el nombre interno «${q.name}» está repetido.`);
    names.add(q.name);
    if (!SURVEY_QUESTION_TYPES.includes(q.type)) errors.push(`${at}: tipo no admitido.`);
    if (!q.label?.trim() || q.label.length > 500) errors.push(`${at}: escriba el enunciado (hasta 500 caracteres).`);
    if (['single', 'multiple', 'dropdown'].includes(q.type)) {
      const options = q.options || [];
      if (options.length < 2 || options.length > 100) errors.push(`${at}: necesita entre 2 y 100 opciones.`);
      if (new Set(options.map(o => o.value)).size !== options.length) errors.push(`${at}: hay opciones repetidas.`);
      if (options.some(o => !o.value.trim() || !o.label.trim())) errors.push(`${at}: hay opciones vacías.`);
    }
    if (q.min !== undefined && q.max !== undefined && q.min > q.max) errors.push(`${at}: el mínimo supera el máximo.`);
  });
  for (const q of survey.questions) if (q.showIf && !names.has(q.showIf.question)) errors.push(`«${q.label}» depende de una pregunta que no existe.`);
  for (const key of survey.dedupeKeys || []) if (!names.has(key)) errors.push(`La clave de hogar «${key}» no es una pregunta de la encuesta.`);
  for (const check of survey.checks || []) for (const key of [check.equals, check.total, ...(check.sumOf || [])].filter(Boolean) as string[]) if (!names.has(key)) errors.push(`La regla «${check.label}» usa «${key}», que no es una pregunta.`);
  if (survey.fieldControl?.enabled) errors.push(...validateFieldControl(survey.fieldControl, survey));
  return errors;
}

export function ratingOptions(): SurveyOption[] {
  return ['Muy insatisfecho', 'Insatisfecho', 'Regular', 'Satisfecho', 'Muy satisfecho'].map((label, i) => ({ value: String(i + 1), label: `${i + 1} — ${label}` }));
}

export function questionOptions(q: SurveyQuestion): SurveyOption[] {
  return q.type === 'rating' ? (q.options?.length ? q.options : ratingOptions()) : q.options || [];
}

export function fullLabel(q: SurveyQuestion): string {
  return q.group ? `${q.group} · ${q.label}` : q.label;
}

// ---------- KoboToolbox (contenido XLSForm / API v2) ----------

type KoboRow = Record<string, unknown>;
export type KoboContent = { survey?: KoboRow[]; choices?: KoboRow[]; settings?: Record<string, unknown> | Record<string, unknown>[] };

function firstText(value: unknown): string {
  if (Array.isArray(value)) return firstText(value.find(item => typeof item === 'string' && item.trim()) ?? '');
  if (value && typeof value === 'object') return firstText(Object.values(value as Record<string, unknown>));
  return typeof value === 'string' ? value.trim() : value === undefined || value === null ? '' : String(value);
}

function rowLabel(row: KoboRow): string {
  const direct = row.label ?? Object.entries(row).find(([key]) => /^label(::|$)/.test(key))?.[1];
  return firstText(direct);
}

function truthy(value: unknown): boolean {
  return value === true || /^(true|yes|si|sí|true\(\))$/i.test(String(value ?? '').trim());
}

/** Interpreta las condiciones simples de XLSForm: selected(${x},'v') o ${x} = 'v'. */
export function parseRelevant(expression: unknown): SurveyCondition | undefined {
  const text = String(expression ?? '').trim();
  const selected = text.match(/^selected\(\s*\$\{([A-Za-z0-9_]+)\}\s*,\s*['"]([^'"]+)['"]\s*\)$/);
  if (selected) return { question: selected[1], equals: selected[2] };
  const equals = text.match(/^\$\{([A-Za-z0-9_]+)\}\s*=\s*['"]([^'"]+)['"]$/);
  return equals ? { question: equals[1], equals: equals[2] } : undefined;
}

function parseBounds(constraint: unknown): { min?: number; max?: number } {
  const text = String(constraint ?? '');
  const min = text.match(/\.\s*>=\s*(-?\d+(?:\.\d+)?)/), max = text.match(/\.\s*<=\s*(-?\d+(?:\.\d+)?)/);
  return { ...(min ? { min: Number(min[1]) } : {}), ...(max ? { max: Number(max[1]) } : {}) };
}

function settingsOf(content: KoboContent): Record<string, unknown> {
  return Array.isArray(content.settings) ? content.settings[0] || {} : content.settings || {};
}

/** Convierte el contenido de un formulario de Kobo (o un XLSForm leído como filas) al modelo de la app. */
export function koboContentToSurvey(content: KoboContent, fallbackTitle = 'Encuesta de KoboToolbox'): { survey: SurveyDefinition; warnings: string[] } {
  const warnings: string[] = [];
  const lists = new Map<string, SurveyOption[]>();
  for (const choice of content.choices || []) {
    const list = String(choice.list_name ?? '').trim(), value = String(choice.name ?? choice.$autoname ?? '').trim();
    if (!list || !value) continue;
    lists.set(list, [...(lists.get(list) || []), { value, label: rowLabel(choice) || value }]);
  }
  const settings = settingsOf(content);
  const sections: SurveySection[] = [], questions: SurveyQuestion[] = [];
  const stack: { name: string; label: string }[] = [];
  const skipped = new Set<string>();
  const captureFields: CaptureFields = {};
  let conditionalNotes = 0;
  for (const row of content.survey || []) {
    const [rawType, inlineList] = String(row.type ?? '').trim().split(/\s+/);
    const type = rawType.replace(/ /g, '_');
    const name = String(row.name ?? row.$autoname ?? '').trim();
    const label = rowLabel(row);
    if (type === 'begin_group' || type === 'begin' || type === 'begin_repeat') {
      if (type === 'begin_repeat') warnings.push(`El grupo repetible «${label || name}» se importa como un grupo simple.`);
      stack.push({ name, label: label || name });
      if (stack.length === 1) sections.push({ id: name, title: label || name });
      continue;
    }
    // «end group» llega como «end» + «group»; un «end» solo es la hora de fin del formulario.
    if (type === 'end_group' || type === 'end_repeat' || (type === 'end' && /^(group|repeat)$/i.test(inlineList || ''))) { stack.pop(); continue; }
    if (!name) continue;
    if (type === 'start' && !captureFields.start) captureFields.start = name;
    if (type === 'end' && !captureFields.end) captureFields.end = name;
    if (type === 'start-geopoint' && !captureFields.startPoint) captureFields.startPoint = name;
    if (type === 'deviceid' && !captureFields.device) captureFields.device = name;
    const path = [...stack.map(group => group.name), name].join('/');
    const appearance = String(row.appearance ?? '');
    let questionType: SurveyQuestionType | undefined;
    let options: SurveyOption[] | undefined;
    switch (type) {
      case 'text': questionType = /multiline/.test(appearance) ? 'paragraph' : 'text'; break;
      case 'integer': questionType = 'integer'; break;
      case 'decimal': questionType = 'decimal'; break;
      case 'date': questionType = 'date'; break;
      case 'geopoint': questionType = 'geopoint'; break;
      case 'note': questionType = 'note'; break;
      case 'calculate': questionType = 'calculated'; break;
      case 'select_one': case 'select_multiple': case 'select_one_from_file': {
        const list = String(row.select_from_list_name ?? inlineList ?? '');
        options = lists.get(list) || [];
        if (!options.length) { warnings.push(`La pregunta «${label || name}» no tiene opciones y se omitió.`); skipped.add(name); continue; }
        const isRating = type === 'select_one' && options.length === 5 && options.every((o, i) => o.value === String(i + 1));
        questionType = type === 'select_multiple' ? 'multiple' : isRating ? 'rating' : /minimal/.test(appearance) ? 'dropdown' : 'single';
        break;
      }
      default:
        if (!['start', 'end', 'start-geopoint', 'background-geopoint', 'today', 'deviceid', 'username', 'phonenumber', 'audit', 'simserial', 'subscriberid', 'email'].includes(type)) {
          if (type) warnings.push(`El campo «${label || name}» (${type}) no se copia a la plataforma.`);
        }
        skipped.add(name);
        continue;
    }
    const groups = stack.slice(1).map(group => group.label).filter(Boolean);
    const question: SurveyQuestion = {
      name, label: label || name, type: questionType, required: truthy(row.required),
      ...(firstText(row.hint) ? { help: firstText(row.hint).slice(0, 500) } : {}),
      ...(options ? { options } : {}),
      ...(stack[0] ? { section: stack[0].name } : {}),
      ...(groups.length ? { group: groups.join(' · ') } : {}),
      path,
      ...(isPersonalField(name, label) ? { personal: true } : {}),
      ...(['integer', 'decimal'].includes(questionType) ? parseBounds(row.constraint) : {}),
    };
    const condition = parseRelevant(row.relevant);
    if (condition) question.showIf = condition;
    else if (row.relevant && questionType === 'note') { conditionalNotes++; continue; }
    else if (row.relevant) warnings.push(`La condición de «${question.label}» es avanzada; en la app la pregunta se muestra siempre.`);
    questions.push(question);
  }
  if (conditionalNotes) warnings.push(`${conditionalNotes} avisos condicionales de Kobo (resúmenes y alertas calculadas) no se muestran al responder en la app; el tablero hace esas revisiones.`);
  if (skipped.size) warnings.push(`${skipped.size} campos técnicos o de archivo (firma, fotos, marcas de tiempo) no se copian a la plataforma.`);
  const names = new Set(questions.map(q => q.name));
  const dedupeKeys = ['localidad', 'direccion', 'numero_hogar_vivienda'].filter(key => names.has(key));
  const checks: SurveyCheck[] = names.has('total_poblacion') && names.has('total_hogar_declarado')
    ? [{ total: 'total_poblacion', equals: 'total_hogar_declarado', label: 'La suma por edades coincide con el total del hogar' }] : [];
  for (const q of questions) if (q.showIf && !names.has(q.showIf.question)) delete q.showIf;
  return {
    survey: {
      title: firstText(settings.form_title) || fallbackTitle, description: '', sections, questions, source: 'kobo',
      ...(dedupeKeys.length >= 2 ? { dedupeKeys } : {}), ...(checks.length ? { checks } : {}),
      ...(settings.version ? { version: String(settings.version) } : {}),
      ...(Object.keys(captureFields).length ? { captureFields } : {}),
    },
    warnings,
  };
}

/** Prepara el contenido para crear el formulario en KoboToolbox desde una encuesta de la app. */
export function surveyToKoboContent(survey: SurveyDefinition): Required<Omit<KoboContent, 'settings'>> & { settings: Record<string, unknown> } {
  const rows: KoboRow[] = [], choices: KoboRow[] = [];
  const addedLists = new Set<string>();
  const addList = (list: string, options: SurveyOption[]) => {
    if (addedLists.has(list)) return;
    addedLists.add(list);
    for (const option of options) choices.push({ list_name: list, name: option.value, label: [option.label] });
  };
  const questionRow = (q: SurveyQuestion): KoboRow | null => {
    const base: KoboRow = { name: q.name, label: [q.label], ...(q.required ? { required: true } : {}), ...(q.help ? { hint: [q.help] } : {}) };
    if (q.showIf) base.relevant = `selected(\${${q.showIf.question}}, '${q.showIf.equals.replace(/'/g, '')}')`;
    const bounds = [q.min !== undefined ? `. >= ${q.min}` : '', q.max !== undefined ? `. <= ${q.max}` : ''].filter(Boolean).join(' and ');
    switch (q.type) {
      case 'text': return { ...base, type: 'text' };
      case 'paragraph': return { ...base, type: 'text', appearance: 'multiline' };
      case 'integer': case 'decimal': return { ...base, type: q.type, ...(bounds ? { constraint: bounds } : {}) };
      case 'date': return { ...base, type: 'date' };
      case 'geopoint': {
        // Con control de campo la ubicación es obligatoria y KoboCollect la acepta sola al alcanzar la precisión pedida.
        const control = survey.fieldControl?.enabled ? survey.fieldControl : undefined;
        // La restricción rechaza un punto sin precisión, que es lo que deja el formulario web cuando se marca a mano en el mapa.
        return { ...base, type: 'geopoint', ...(control ? {
          required: true, parameters: `capture-accuracy=${Math.min(control.maxAccuracyMeters, 20)} warning-accuracy=${control.maxAccuracyMeters}`,
          constraint: 'number(selected-at(., 3)) > 0',
          constraint_message: ['Tome la ubicación con el GPS del teléfono en el sitio. No se acepta un punto marcado a mano en el mapa.'],
        } : {}) };
      }
      case 'note': return { ...base, type: 'note' };
      case 'rating': addList('escala_1_5', questionOptions(q)); return { ...base, type: 'select_one', select_from_list_name: 'escala_1_5' };
      case 'single': case 'dropdown': case 'multiple': {
        const list = `${q.name}_opciones`.slice(0, 60);
        addList(list, q.options || []);
        return { ...base, type: q.type === 'multiple' ? 'select_multiple' : 'select_one', select_from_list_name: list, ...(q.type === 'dropdown' ? { appearance: 'minimal' } : {}) };
      }
      default: return null;
    }
  };
  // Marcas de tiempo y, con control de campo, el punto GPS que Kobo toma al abrir el formulario.
  const used = new Set(survey.questions.map(q => q.name));
  const metaName = (base: string) => { let name = base, i = 2; while (used.has(name)) name = `${base}_${i++}`; used.add(name); return name; };
  rows.push({ type: 'start', name: metaName('inicio') }, { type: 'end', name: metaName('fin') });
  if (survey.fieldControl?.enabled) rows.push({ type: 'start-geopoint', name: metaName('gps_inicio') }, { type: 'deviceid', name: metaName('dispositivo') });
  const sectionIds = new Set(survey.sections.map(s => s.id));
  const loose = survey.questions.filter(q => !q.section || !sectionIds.has(q.section));
  for (const q of loose) { const row = questionRow(q); if (row) rows.push(row); }
  for (const section of survey.sections) {
    const members = survey.questions.filter(q => q.section === section.id).map(questionRow).filter(Boolean) as KoboRow[];
    if (!members.length) continue;
    rows.push({ type: 'begin_group', name: section.id, label: [section.title] }, ...members, { type: 'end_group' });
  }
  return { survey: rows, choices, settings: { form_title: survey.title } };
}

// ---------- Respuestas ----------

function readPath(raw: Record<string, unknown>, q: SurveyQuestion): unknown {
  if (q.path && q.path in raw) return raw[q.path];
  if (q.name in raw) return raw[q.name];
  const suffix = `/${q.name}`;
  const flatKey = Object.keys(raw).find(key => key.endsWith(suffix));
  if (flatKey) return raw[flatKey];
  let cursor: unknown = raw;
  for (const part of (q.path || q.name).split('/')) {
    if (!cursor || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

export function coerceAnswer(q: SurveyQuestion, value: unknown): SurveyAnswer {
  if (value === undefined || value === null || (typeof value === 'string' && !value.trim())) return null;
  if (Array.isArray(value)) return q.type === 'multiple' ? value.map(String).filter(Boolean) : coerceAnswer(q, value.join(' '));
  const text = String(value).trim();
  switch (q.type) {
    case 'integer': case 'decimal': {
      const number = Number(text.replace(',', '.'));
      return Number.isFinite(number) ? number : null;
    }
    case 'rating': {
      const number = Number(text);
      return Number.isFinite(number) ? number : text.slice(0, 200);
    }
    case 'calculated': {
      const number = Number(text);
      return text && Number.isFinite(number) ? number : text.slice(0, 500);
    }
    case 'multiple': return text.split(/\s+/).filter(Boolean);
    case 'geopoint': {
      const [lat, lon] = text.split(/[\s,]+/).map(Number);
      // Se conserva una ubicación aproximada (unos 100 m) y no el punto exacto de la vivienda.
      return Number.isFinite(lat) && Number.isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 ? `${lat.toFixed(3)} ${lon.toFixed(3)}` : null;
    }
    case 'date': return text.slice(0, 10);
    case 'note': return null;
    default: return text.slice(0, 2000);
  }
}

/** Si el archivo trae etiquetas ("5 — Muy satisfecho") en lugar de códigos, las traduce al código. */
export function matchOptionValues(q: SurveyQuestion, answer: SurveyAnswer): SurveyAnswer {
  if (answer === null || !['single', 'dropdown', 'multiple', 'rating'].includes(q.type)) return answer;
  const options = questionOptions(q), byLabel = new Map(options.map(o => [normalizeKeyText(o.label), o.value]));
  const valueOf = (item: string) => options.some(o => o.value === item) ? item : byLabel.get(normalizeKeyText(item)) ?? item;
  if (Array.isArray(answer)) return answer.map(valueOf);
  if (q.type === 'rating') return typeof answer === 'number' ? answer : Number(valueOf(String(answer))) || null;
  return valueOf(String(answer));
}

export type KeyHasher = (text: string) => string | Promise<string>;

/** Clave de hogar irreversible a partir de los campos de identificación de la vivienda. */
export async function householdKeyFor(survey: SurveyDefinition, values: Record<string, unknown>, hash: KeyHasher): Promise<string | undefined> {
  if (!survey.dedupeKeys?.length) return undefined;
  const parts = survey.dedupeKeys.map(key => normalizeKeyText(values[key]));
  if (parts.every(part => !part)) return undefined;
  return hash(parts.join('|'));
}

export async function sha256Hex(text: string): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

function parseKoboTime(value: unknown): string {
  const text = String(value ?? '').trim();
  if (!text) return '';
  const date = new Date(/[zZ]|[+-]\d\d:?\d\d$/.test(text) ? text : `${text}Z`);
  return Number.isNaN(date.getTime()) ? '' : date.toISOString();
}

/**
 * Convierte un envío (de Kobo, de un archivo exportado o de Google Forms) en una respuesta de la app.
 * Las preguntas marcadas como datos personales nunca se copian; solo sirven para la clave de hogar.
 */
export async function toSurveyResponse(raw: Record<string, unknown>, survey: SurveyDefinition, options: { source: SurveySource; hash: KeyHasher; externalId?: string; submittedAt?: string }): Promise<SurveyResponse | null> {
  const externalId = String(options.externalId ?? raw._id ?? raw._uuid ?? '').trim();
  if (!externalId) return null;
  const answers: Record<string, SurveyAnswer> = {}, keyValues: Record<string, unknown> = {};
  for (const q of survey.questions) {
    const value = readPath(raw, q);
    if (survey.dedupeKeys?.includes(q.name)) keyValues[q.name] = value;
    if (q.personal || q.type === 'note') continue;
    const answer = matchOptionValues(q, coerceAnswer(q, value));
    if (answer !== null) answers[q.name] = answer;
  }
  const householdKey = await householdKeyFor(survey, keyValues, options.hash);
  const submittedAt = options.submittedAt || parseKoboTime(raw._submission_time ?? raw.end ?? raw.fin) || new Date(0).toISOString();
  // La app toma su propio punto al responder; para los demás orígenes se lee del envío.
  const capture = options.source === 'app' ? undefined : await captureFromRecord(raw, survey, options.hash);
  return { id: externalId.slice(0, 120), externalId: externalId.slice(0, 120), submittedAt, answers, source: options.source, ...(householdKey ? { householdKey } : {}), ...(capture ? { capture } : {}) };
}

function numericId(value: string): number {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

/**
 * Aplica la definición guardada en la plataforma a respuestas que vienen de fuera: elimina las preguntas
 * marcadas como dato personal (aunque Kobo o Google no las reconozcan así) y los avisos.
 */
export function applySavedPrivacy(survey: SurveyDefinition, response: SurveyResponse): SurveyResponse {
  const blocked = new Set(survey.questions.filter(q => q.personal || q.type === 'note').map(q => q.name));
  if (!blocked.size) return response;
  return { ...response, answers: Object.fromEntries(Object.entries(response.answers).filter(([name]) => !blocked.has(name))) as Record<string, SurveyAnswer> };
}

/** Conserva los códigos de opción existentes al editar etiquetas, para no romper respuestas ni condiciones. */
export function optionsFromLabels(labels: string[], previous: SurveyOption[] = []): SurveyOption[] {
  const clean = labels.map(label => label.trim()).filter(Boolean).slice(0, 100);
  const byLabel = new Map(previous.map(o => [normalizeKeyText(o.label), o.value]));
  const kept = new Set(clean.map(label => byLabel.get(normalizeKeyText(label))).filter((v): v is string => !!v));
  const taken = new Set<string>(kept);
  return clean.map((label, index) => {
    let value = byLabel.get(normalizeKeyText(label));
    // Una etiqueta corregida en la misma línea conserva el código que tenía esa línea.
    if (!value && previous[index] && !kept.has(previous[index].value) && !taken.has(previous[index].value)) value = previous[index].value;
    if (!value) {
      const base = slugName(label, 'opcion');
      value = base; let i = 2;
      while (taken.has(value)) value = `${base.slice(0, 58)}_${i++}`;
    }
    taken.add(value);
    return { value, label };
  });
}

/** Compara instantes, incluso si se mezclan zonas horarias. Un envío sin fecha no desplaza a uno fechado. */
export function compareSubmissions(a: SurveyResponse, b: SurveyResponse) {
  const time = (r: SurveyResponse) => Date.parse(r.submittedAt) || 0;
  return time(a) - time(b) || numericId(a.externalId || a.id) - numericId(b.externalId || b.id) || a.id.localeCompare(b.id);
}

export function dedupeResponses(responses: SurveyResponse[]): { kept: SurveyResponse[]; duplicates: number } {
  const byHousehold = new Map<string, SurveyResponse>(), loose: SurveyResponse[] = [];
  for (const response of responses) {
    if (!response.householdKey?.trim()) { loose.push(response); continue; }
    const current = byHousehold.get(response.householdKey);
    if (!current || compareSubmissions(response, current) > 0) byHousehold.set(response.householdKey, response);
  }
  const kept = [...loose, ...byHousehold.values()].sort(compareSubmissions);
  return { kept, duplicates: responses.length - kept.length };
}

export function failedChecks(survey: SurveyDefinition, response: SurveyResponse): string[] {
  return (survey.checks || []).filter(check => {
    const equals = response.answers[check.equals];
    const parts = (check.sumOf || []).map(name => response.answers[name]).filter((v): v is number => typeof v === 'number');
    const total = check.total ? response.answers[check.total] : parts.length ? parts.reduce((a, b) => a + b, 0) : undefined;
    return typeof total === 'number' && typeof equals === 'number' && total !== equals;
  }).map(check => check.label);
}

export function isQuestionVisible(q: SurveyQuestion, answers: Record<string, SurveyAnswer>): boolean {
  if (!q.showIf) return true;
  const answer = answers[q.showIf.question];
  return Array.isArray(answer) ? answer.includes(q.showIf.equals) : String(answer ?? '') === q.showIf.equals;
}

/** Valida una respuesta diligenciada dentro de la app. */
export function validateAnswers(survey: SurveyDefinition, answers: Record<string, SurveyAnswer>): string[] {
  const errors: string[] = [];
  for (const q of survey.questions) {
    if (q.type === 'note' || q.type === 'calculated' || !isQuestionVisible(q, answers)) continue;
    const value = answers[q.name];
    const empty = value === null || value === undefined || value === '' || (Array.isArray(value) && !value.length);
    if (empty) { if (q.required) errors.push(`Responda «${q.label}».`); continue; }
    if ((q.type === 'integer' || q.type === 'decimal') && typeof value === 'number') {
      if (q.type === 'integer' && !Number.isInteger(value)) errors.push(`«${q.label}» debe ser un número entero.`);
      if (q.min !== undefined && value < q.min) errors.push(`«${q.label}» debe ser mayor o igual a ${q.min}.`);
      if (q.max !== undefined && value > q.max) errors.push(`«${q.label}» debe ser menor o igual a ${q.max}.`);
    }
    const allowed = new Set(questionOptions(q).map(o => o.value));
    if (['single', 'dropdown'].includes(q.type) && !allowed.has(String(value))) errors.push(`«${q.label}» tiene una opción no válida.`);
    if (q.type === 'rating' && !allowed.has(String(value))) errors.push(`«${q.label}» debe estar entre 1 y 5.`);
    if (q.type === 'multiple' && Array.isArray(value) && value.some(v => !allowed.has(v))) errors.push(`«${q.label}» tiene opciones no válidas.`);
  }
  return errors;
}

// ---------- Tablero de resultados ----------

export type ChoiceCount = { value: string; label: string; count: number };
export type QuestionSummary =
  | { kind: 'choice'; name: string; label: string; answered: number; counts: ChoiceCount[]; multiple: boolean }
  | { kind: 'rating'; name: string; label: string; answered: number; counts: ChoiceCount[]; average: number; satisfied: number }
  | { kind: 'number'; name: string; label: string; answered: number; sum: number; average: number; min: number; max: number }
  | { kind: 'text'; name: string; label: string; answered: number }
  | { kind: 'location'; name: string; label: string; answered: number }
  | { kind: 'date'; name: string; label: string; answered: number; first: string; last: string };
export type SurveySummary = {
  received: number; excluded: number; duplicates: number; considered: number; inconsistent: number;
  firstAt: string; lastAt: string; questions: QuestionSummary[];
};

const round = (value: number, digits = 2) => Math.round(value * 10 ** digits) / 10 ** digits;

export function validRating(value: SurveyAnswer) {
  return (typeof value === 'number' || typeof value === 'string') && /^[1-5]$/.test(String(value));
}

export function validSurveyDate(value: SurveyAnswer): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(value);
  return Number.isFinite(+parsed) && parsed.toISOString().slice(0,10) === value;
}

/** La misma codificación para frecuencias, filtros y cruces. No publicar texto de «Otro» como opción. */
export function choiceReader(q: SurveyQuestion) {
  const options = questionOptions(q);
  const codes = new Set(options.map(o => o.value));
  const labels = new Map(options.map(o => [normalizeKeyText(o.label), o.value]));
  return (value: SurveyAnswer): string[] => {
    if (q.type === 'rating') return validRating(value) ? [String(value)] : [];
    if (value == null || (Array.isArray(value) && q.type !== 'multiple')) return [];
    const found = new Set<string>();
    for (const item of Array.isArray(value) ? value : [String(value)]) {
      const key = item.trim();
      if (!key) continue;
      const code = codes.has(key) ? key : labels.get(normalizeKeyText(key));
      if (code) found.add(code);
    }
    return [...found];
  };
}

export function summarizeQuestion(q: SurveyQuestion, responses: SurveyResponse[]): QuestionSummary | null {
  if (q.type === 'note' || q.personal) return null;
  const base = { name: q.name, label: fullLabel(q), answered: 0 };
  if (q.type === 'single' || q.type === 'dropdown' || q.type === 'multiple' || q.type === 'rating') {
    const options = questionOptions(q), tally = new Map(options.map(o => [o.value, 0]));
    const read = choiceReader(q);
    for (const response of responses) {
      const items = read(response.answers[q.name]);
      if (items.length) base.answered++;
      for (const item of items) tally.set(item, (tally.get(item) || 0) + 1);
    }
    const labels = new Map(options.map(o => [o.value, o.label]));
    const counts = [...tally].map(([value, count]) => ({ value, label: labels.get(value) || value, count }));
    if (q.type !== 'rating') return { kind: 'choice', ...base, counts, multiple: q.type === 'multiple' };
    const sum = counts.reduce((n,c) => c.count ? n + Number(c.value) * c.count : n, 0);
    const high = (tally.get('4') || 0) + (tally.get('5') || 0);
    return { kind: 'rating', ...base, counts, average: base.answered ? round(sum / base.answered) : 0, satisfied: base.answered ? round(high / base.answered, 4) : 0 };
  }
  const values = responses.map(r => r.answers[q.name]).filter(v => {
    if (q.type === 'date') return validSurveyDate(v);
    if (q.type === 'integer' || q.type === 'decimal') {
      return typeof v === 'number' && Number.isFinite(v) && (q.type !== 'integer' || Number.isInteger(v))
        && (q.min === undefined || v >= q.min) && (q.max === undefined || v <= q.max);
    }
    return v != null && (typeof v !== 'string' || !!v.trim()) && !(Array.isArray(v) && !v.length);
  });
  base.answered = values.length;
  const numbers = values.filter((v): v is number => typeof v === 'number');
  if (q.type === 'integer' || q.type === 'decimal' || (q.type === 'calculated' && numbers.length && numbers.length === values.length)) {
    const sum = numbers.reduce((a, b) => a + b, 0);
    return { kind: 'number', ...base, sum: round(sum), average: numbers.length ? round(sum / numbers.length) : 0, min: numbers.length ? numbers.reduce((a,b)=>Math.min(a,b)) : 0, max: numbers.length ? numbers.reduce((a,b)=>Math.max(a,b)) : 0 };
  }
  if (q.type === 'geopoint') return { kind: 'location', ...base };
  if (q.type === 'date') {
    const dates = values.map(String).sort();
    return { kind: 'date', ...base, first: dates[0] || '', last: dates.at(-1) || '' };
  }
  if (q.type === 'calculated') return null;
  return { kind: 'text', ...base };
}

export function surveySample(responses: SurveyResponse[], excludedIds: string[]) {
  const ids = new Set(excludedIds);
  const isTest = (r: SurveyResponse) => !!r.excluded || ids.has(r.id) || (!!r.externalId && ids.has(r.externalId));
  const included = responses.filter(r => !isTest(r));
  return { ...dedupeResponses(included), excluded: responses.length - included.length, isTest };
}

/** Totales y resultados por pregunta, sin respuestas excluidas (pruebas) ni hogares repetidos. */
export function summarizeSurvey(survey: SurveyDefinition, responses: SurveyResponse[], excludedIds: string[] = []): SurveySummary {
  const { kept, duplicates, excluded } = surveySample(responses, excludedIds);
  const times = kept.map(r => r.submittedAt).sort();
  return {
    received: responses.length, excluded, duplicates, considered: kept.length,
    inconsistent: kept.filter(r => failedChecks(survey, r).length).length,
    firstAt: times[0] || '', lastAt: times.at(-1) || '',
    questions: survey.questions.map(q => summarizeQuestion(q, kept)).filter(Boolean) as QuestionSummary[],
  };
}

export function distinctValues(survey: SurveyDefinition, responses: SurveyResponse[], name: string): string[] {
  const q = survey.questions.find(item => item.name === name);
  if (!q) return [];
  return [...new Set(responses.map(r => r.answers[name]).flatMap(v => Array.isArray(v) ? v : v === null || v === undefined ? [] : [String(v)]))].sort((a, b) => a.localeCompare(b, 'es'));
}

/** Preguntas útiles para filtrar el tablero (por ejemplo, localidad o barrio). */
export function filterableQuestions(survey: SurveyDefinition): SurveyQuestion[] {
  return survey.questions.filter(q => !q.personal && ['single', 'dropdown', 'text'].includes(q.type) && !/observ|detalle|motivo|gusta|comentario/i.test(q.name));
}

// ---------- Google Forms ----------

type GoogleFormItem = {
  itemId?: string; title?: string; description?: string;
  questionItem?: { question?: { questionId?: string; required?: boolean; textQuestion?: { paragraph?: boolean }; choiceQuestion?: { type?: string; options?: { value?: string; isOther?: boolean }[] }; scaleQuestion?: { low?: number; high?: number }; dateQuestion?: unknown } };
  pageBreakItem?: unknown; textItem?: unknown;
};
export type GoogleFormContent = { formId?: string; info?: { title?: string; documentTitle?: string; description?: string }; items?: GoogleFormItem[] };

export function googleFormToSurvey(form: GoogleFormContent): { survey: SurveyDefinition; warnings: string[] } {
  const warnings: string[] = [], sections: SurveySection[] = [], questions: SurveyQuestion[] = [];
  let section: string | undefined;
  for (const item of form.items || []) {
    if (item.pageBreakItem) { section = `seccion_${sections.length + 1}`; sections.push({ id: section, title: item.title || `Sección ${sections.length + 1}` }); continue; }
    const question = item.questionItem?.question;
    if (!question?.questionId) { if (!item.textItem) warnings.push(`El elemento «${item.title || 'sin título'}» no es una pregunta compatible y se omitió.`); continue; }
    const label = (item.title || 'Pregunta').slice(0, 500), name = `g_${question.questionId}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64);
    let type: SurveyQuestionType = 'text', options: SurveyOption[] | undefined;
    if (question.textQuestion) type = question.textQuestion.paragraph ? 'paragraph' : 'text';
    else if (question.dateQuestion) type = 'date';
    else if (question.scaleQuestion) {
      const low = question.scaleQuestion.low ?? 1, high = question.scaleQuestion.high ?? 5;
      if (low === 1 && high === 5) type = 'rating';
      else { type = 'single'; options = Array.from({ length: Math.max(0, high - low + 1) }, (_, i) => ({ value: String(low + i), label: String(low + i) })); }
    } else if (question.choiceQuestion) {
      type = question.choiceQuestion.type === 'CHECKBOX' ? 'multiple' : question.choiceQuestion.type === 'DROP_DOWN' ? 'dropdown' : 'single';
      options = (question.choiceQuestion.options || []).filter(o => !o.isOther && o.value).map(o => ({ value: o.value!, label: o.value! }));
    } else { warnings.push(`La pregunta «${label}» usa un tipo de Google Forms no compatible y se omitió.`); continue; }
    questions.push({ name, label, type, required: !!question.required, ...(item.description ? { help: item.description.slice(0, 500) } : {}), ...(options ? { options } : {}), ...(section ? { section } : {}), ...(isPersonalField('', label) ? { personal: true } : {}) });
  }
  return { survey: { title: form.info?.title || form.info?.documentTitle || 'Formulario de Google', description: form.info?.description || '', sections, questions, source: 'google-forms', ...(form.formId ? { externalId: form.formId } : {}) }, warnings };
}

export type GoogleFormResponse = { responseId?: string; createTime?: string; lastSubmittedTime?: string; answers?: Record<string, { textAnswers?: { answers?: { value?: string }[] } }> };

/** Convierte una respuesta de Google Forms al formato plano que entiende toSurveyResponse. */
export function googleResponseRecord(response: GoogleFormResponse): Record<string, unknown> {
  const record: Record<string, unknown> = { _id: response.responseId, _submission_time: response.lastSubmittedTime || response.createTime };
  for (const [questionId, answer] of Object.entries(response.answers || {})) {
    const values = (answer.textAnswers?.answers || []).map(item => item.value || '').filter(Boolean);
    // Se conserva la lista aunque tenga un solo valor: una casilla «Agua potable» no debe partirse por espacios.
    record[`g_${questionId}`.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 64)] = values.length ? values : null;
  }
  return record;
}

/**
 * Las exportaciones de Kobo a Excel pueden usar el nombre de la pregunta, la ruta del grupo
 * ("grupo/pregunta") o la etiqueta como encabezado. Este mapa permite leer cualquiera de ellos.
 */
export function recordFromExportRow(survey: SurveyDefinition, row: Record<string, string>): Record<string, unknown> {
  const byHeader = new Map(Object.entries(row).map(([header, value]) => [normalizeKeyText(header), value]));
  const record: Record<string, unknown> = {};
  for (const [header, value] of Object.entries(row)) if (header.startsWith('_')) record[header] = value;
  for (const q of survey.questions) {
    const candidates = [q.path, q.name, q.label, q.path?.replace(/\//g, '.'), q.path?.replace(/\//g, '-')].filter(Boolean).map(normalizeKeyText);
    const value = candidates.map(c => byHeader.get(c)).find(v => v !== undefined && v !== '');
    if (value !== undefined) record[q.name] = value;
  }
  if (!record._id) record._id = row._id || row['_uuid'] || row.ID || row.id;
  return record;
}
