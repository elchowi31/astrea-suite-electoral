// Control de campo de las encuestas: dónde, cuándo y quién tomó cada encuesta,
// para detectar formularios llenados lejos del sitio del estudio (por ejemplo, desde la casa del encuestador).
// Idea y dirección: Wilson José Arias.
// Sin dependencias de navegador ni de Firebase: el servidor (api/) también lo usa.
import type {SurveyAnswer, SurveyDefinition, SurveyQuestion} from './surveys.js';

/** Nombres de los metadatos del formulario de Kobo (tipos start, end, start-geopoint y deviceid). */
export type CaptureFields = {start?: string; end?: string; startPoint?: string; device?: string};

/** Punto y tiempos de captura de un envío. Las coordenadas se guardan con 4 decimales (unos 11 m). */
export type SurveyCapture = {
  latitude?: number; longitude?: number; accuracy?: number;
  startLatitude?: number; startLongitude?: number; startAccuracy?: number;
  startedAt?: string; endedAt?: string;
  /** Usuario de Kobo que envió el formulario, o usuario de la app que respondió. */
  collector?: string;
  /** Huella irreversible del equipo (deviceid de Kobo). */
  device?: string;
};

export type FieldZone = {name: string; latitude: number; longitude: number; radiusMeters: number};
export type FieldControl = {
  enabled: boolean;
  /** En la app, no se puede enviar sin una ubicación GPS reciente. */
  requireGps: boolean;
  maxAccuracyMeters: number;
  samePointMeters: number;
  samePointMin: number;
  minMinutes: number;
  maxSpeedKmh: number;
  zones: FieldZone[];
  /** Pregunta que dice la localidad o barrio de la encuesta; su respuesta elige la zona que se compara. */
  zoneQuestion?: string;
  /** Horario de campo en horas locales (desde, hasta). Una encuesta iniciada fuera de él se marca. 0 y 24 lo apagan. */
  workFrom: number;
  workTo: number;
  /** Pregunta con la fecha que el encuestador declara. Sin elegir, se usa la única pregunta de fecha; vacía, no se compara. */
  dateQuestion?: string;
  /** Zona horaria del trabajo de campo, para la hora y el día locales. */
  timeZone?: string;
};

export const DEFAULT_FIELD_CONTROL: FieldControl = {
  enabled: true, requireGps: true, maxAccuracyMeters: 50, samePointMeters: 20, samePointMin: 3,
  minMinutes: 4, maxSpeedKmh: 80, zones: [], workFrom: 6, workTo: 20,
};
export const FIELD_TIME_ZONE = 'America/Bogota';
export const CAPTURE_DECIMALS = 4;
export const MAX_FIELD_ZONES = 60;

const round = (value: number, decimals = CAPTURE_DECIMALS) => Number(value.toFixed(decimals));
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

export function fieldControlOf(survey: Pick<SurveyDefinition, 'fieldControl'>): FieldControl | null {
  const control = survey.fieldControl;
  return control?.enabled ? {...DEFAULT_FIELD_CONTROL, ...control, zones: control.zones || []} : null;
}

export function validateFieldControl(control: FieldControl, survey: SurveyDefinition): string[] {
  const errors: string[] = [];
  const within = (value: number, min: number, max: number) => finite(value) && value >= min && value <= max;
  if (!within(control.maxAccuracyMeters, 5, 500)) errors.push('La precisión máxima debe estar entre 5 y 500 metros.');
  if (!within(control.samePointMeters, 5, 200)) errors.push('La distancia de «mismo punto» debe estar entre 5 y 200 metros.');
  if (!Number.isInteger(control.samePointMin) || !within(control.samePointMin, 2, 50)) errors.push('El número de encuestas en un mismo punto debe estar entre 2 y 50.');
  if (!within(control.minMinutes, 0, 120)) errors.push('Los minutos mínimos por encuesta deben estar entre 0 y 120.');
  if (!within(control.maxSpeedKmh, 10, 300)) errors.push('La velocidad máxima de traslado debe estar entre 10 y 300 km/h.');
  if (control.zones.length > MAX_FIELD_ZONES) errors.push(`Se admiten hasta ${MAX_FIELD_ZONES} zonas.`);
  control.zones.forEach((zone, index) => {
    const at = `Zona ${index + 1}`;
    if (!zone.name?.trim() || zone.name.length > 120) errors.push(`${at}: escriba un nombre de hasta 120 caracteres.`);
    if (!within(zone.latitude, -90, 90) || !within(zone.longitude, -180, 180)) errors.push(`${at}: revise la latitud y la longitud.`);
    if (!within(zone.radiusMeters, 50, 50000)) errors.push(`${at}: el radio debe estar entre 50 y 50.000 metros.`);
  });
  if (control.zoneQuestion && !survey.questions.some(q => q.name === control.zoneQuestion)) errors.push('La pregunta de localidad elegida no existe en la encuesta.');
  if (!Number.isInteger(control.workFrom) || !Number.isInteger(control.workTo) || !within(control.workFrom, 0, 23) || !within(control.workTo, 1, 24) || control.workFrom >= control.workTo)
    errors.push('El horario de campo debe ir de una hora entera a otra mayor, entre 0 y 24.');
  if (control.dateQuestion && !survey.questions.some(q => q.name === control.dateQuestion && q.type === 'date')) errors.push('La pregunta de fecha elegida no existe o no es de tipo fecha.');
  return errors;
}

/** Lee un geopoint de Kobo («lat lon altitud precisión») o un par [lat, lon]. */
export function parseGeopoint(value: unknown): {latitude: number; longitude: number; accuracy?: number} | undefined {
  const parts = Array.isArray(value) ? value.map(Number) : typeof value === 'string' ? value.trim().split(/[\s,]+/).map(Number) : [];
  const [latitude, longitude, , accuracy] = parts;
  if (!finite(latitude) || !finite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180 || (!latitude && !longitude)) return;
  return {latitude: round(latitude), longitude: round(longitude), ...(finite(accuracy) && accuracy > 0 ? {accuracy: Math.round(accuracy * 10) / 10} : {})};
}

function field(raw: Record<string, unknown>, name?: string): unknown {
  if (!name) return undefined;
  if (name in raw) return raw[name];
  const matches = Object.keys(raw).filter(key => key.endsWith('/' + name));
  return matches.length === 1 ? raw[matches[0]] : undefined;
}

function isoTime(value: unknown): string | undefined {
  const text = typeof value === 'string' ? value.trim() : '';
  if (!text) return;
  const time = Date.parse(text);
  return Number.isNaN(time) ? undefined : new Date(time).toISOString();
}

/** Toma del envío el punto GPS, las horas de inicio y fin y quién lo envió. No copia ningún otro dato. */
export async function captureFromRecord(raw: Record<string, unknown>, survey: SurveyDefinition,
  hash: (text: string) => string | Promise<string>): Promise<SurveyCapture | undefined> {
  const meta = survey.captureFields || {};
  const geopoint = survey.questions.find(q => q.type === 'geopoint');
  const point = parseGeopoint(field(raw, geopoint?.path) ?? field(raw, geopoint?.name)) ?? parseGeopoint(raw._geolocation);
  const start = parseGeopoint(field(raw, meta.startPoint));
  const startedAt = isoTime(field(raw, meta.start)), endedAt = isoTime(field(raw, meta.end));
  const submitter = typeof raw._submitted_by === 'string' ? raw._submitted_by.trim() : '';
  const collector = /^[\w.@+-]{1,120}$/.test(submitter) ? submitter : undefined;
  const deviceText = String(field(raw, meta.device) ?? '').trim();
  const device = deviceText ? (await hash('equipo:' + deviceText)).slice(0, 32) : undefined;
  const capture: SurveyCapture = {
    ...(point ? {latitude: point.latitude, longitude: point.longitude, ...(point.accuracy ? {accuracy: point.accuracy} : {})} : {}),
    ...(start ? {startLatitude: start.latitude, startLongitude: start.longitude, ...(start.accuracy ? {startAccuracy: start.accuracy} : {})} : {}),
    ...(startedAt ? {startedAt} : {}), ...(endedAt ? {endedAt} : {}),
    ...(collector ? {collector} : {}), ...(device ? {device} : {}),
  };
  return Object.keys(capture).length ? capture : undefined;
}

/** Deja solo campos conocidos y válidos antes de guardar. */
export function cleanCapture(capture: SurveyCapture | undefined): SurveyCapture | undefined {
  if (!capture) return;
  const out: SurveyCapture = {};
  if (finite(capture.latitude) && finite(capture.longitude) && Math.abs(capture.latitude) <= 90 && Math.abs(capture.longitude) <= 180) {
    out.latitude = round(capture.latitude); out.longitude = round(capture.longitude);
    if (finite(capture.accuracy) && capture.accuracy > 0 && capture.accuracy < 100000) out.accuracy = Math.round(capture.accuracy * 10) / 10;
  }
  if (finite(capture.startLatitude) && finite(capture.startLongitude) && Math.abs(capture.startLatitude) <= 90 && Math.abs(capture.startLongitude) <= 180) {
    out.startLatitude = round(capture.startLatitude); out.startLongitude = round(capture.startLongitude);
    if (finite(capture.startAccuracy) && capture.startAccuracy > 0 && capture.startAccuracy < 100000) out.startAccuracy = Math.round(capture.startAccuracy * 10) / 10;
  }
  for (const key of ['startedAt', 'endedAt'] as const) { const time = isoTime(capture[key]); if (time) out[key] = time; }
  if (typeof capture.collector === 'string' && /^[\w.@+-]{1,120}$/.test(capture.collector)) out.collector = capture.collector;
  if (typeof capture.device === 'string' && /^[a-f0-9]{8,64}$/.test(capture.device)) out.device = capture.device;
  return Object.keys(out).length ? out : undefined;
}

// ---------- Revisión ----------

export type FieldFlag = 'sin_gps' | 'punto_manual' | 'baja_precision' | 'fuera_de_zona' | 'mismo_punto' | 'muy_rapida' | 'seguidas' | 'traslado_imposible'
  | 'fuera_de_horario' | 'fecha_distinta';
export const FIELD_FLAG_LABELS: Record<FieldFlag, string> = {
  sin_gps: 'Sin ubicación GPS',
  punto_manual: 'Punto marcado a mano (sin precisión de GPS)',
  baja_precision: 'GPS impreciso',
  fuera_de_zona: 'Fuera de la zona asignada',
  mismo_punto: 'Varias encuestas en el mismo punto',
  muy_rapida: 'Duración muy corta',
  seguidas: 'Iniciada muy poco después de otra',
  traslado_imposible: 'Traslado imposible entre encuestas',
  fuera_de_horario: 'Iniciada fuera del horario de campo',
  fecha_distinta: 'La fecha anotada no es el día en que se tomó',
};

export type FieldRow = {id: string; submittedAt: string; answers: Record<string, SurveyAnswer>; capture?: SurveyCapture};
export type AuditedRow = FieldRow & {
  flags: FieldFlag[]; collectorKey: string; zone?: string; zoneDistance?: number; samePoint?: number; minutes?: number;
  /** Día y hora locales en que empezó, y la fecha que se anotó en el formulario. */
  localStart?: string; declaredDate?: string;
};
export type CollectorSummary = {key: string; label: string; total: number; flagged: number; withGps: number};
export type FieldAudit = {rows: AuditedRow[]; collectors: CollectorSummary[]; flagged: number; withGps: number; anonymous: number};

const EARTH = 6371000;
export function distanceMeters(a: {latitude: number; longitude: number}, b: {latitude: number; longitude: number}) {
  const rad = Math.PI / 180, dLat = (b.latitude - a.latitude) * rad, dLon = (b.longitude - a.longitude) * rad;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
}

const normal = (value: unknown) => String(value ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const pointOf = (c?: SurveyCapture) => c && finite(c.latitude) && finite(c.longitude) ? {latitude: c.latitude, longitude: c.longitude} : undefined;

export function collectorLabel(key: string) {
  if (key.startsWith('kobo:')) return key.slice(5);
  if (key.startsWith('app:')) return 'Usuario de la app ···' + key.slice(-6);
  if (key.startsWith('equipo:')) return 'Equipo ···' + key.slice(-6);
  return 'Sin identificar';
}

/** Día (AAAA-MM-DD) y hora (0-23) locales de un instante. */
export function localDayHour(iso: string, timeZone = FIELD_TIME_ZONE): {day: string; hour: number} | undefined {
  const time = Date.parse(iso);
  if (Number.isNaN(time)) return;
  try {
    const parts = Object.fromEntries(new Intl.DateTimeFormat('en-CA', {timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23'})
      .formatToParts(new Date(time)).map(part => [part.type, part.value]));
    return {day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) % 24};
  } catch { return; }
}

/** La pregunta de fecha que se compara: la elegida o, sin elegir, la única de tipo fecha. */
export function declaredDateQuestion(control: FieldControl, survey: SurveyDefinition): SurveyQuestion | undefined {
  if (control.dateQuestion === '') return;
  if (control.dateQuestion) return survey.questions.find(q => q.name === control.dateQuestion && q.type === 'date');
  const dates = survey.questions.filter(q => q.type === 'date');
  return dates.length === 1 ? dates[0] : undefined;
}

/** Elige la zona que corresponde a la localidad respondida, comparando por código o por texto de la opción. */
function zoneFor(row: FieldRow, control: FieldControl, question?: SurveyQuestion): FieldZone | undefined {
  if (!question) return;
  const answer = row.answers[question.name];
  if (answer === null || answer === undefined || Array.isArray(answer)) return;
  const option = question.options?.find(o => o.value === String(answer));
  const names = [normal(answer), normal(option?.label)].filter(Boolean);
  return control.zones.find(zone => names.includes(normal(zone.name)));
}

/**
 * Revisa los envíos y marca los que no parecen tomados en el sitio.
 * Las comparaciones de punto y tiempo se hacen por encuestador; sin encuestador ni equipo no se pueden atribuir.
 */
export function auditFieldWork(rows: FieldRow[], control: FieldControl, survey: SurveyDefinition, source: (row: FieldRow) => string): FieldAudit {
  const question = control.zoneQuestion ? survey.questions.find(q => q.name === control.zoneQuestion) : undefined;
  const dateQuestion = declaredDateQuestion(control, survey);
  const workFrom = control.workFrom ?? DEFAULT_FIELD_CONTROL.workFrom, workTo = control.workTo ?? DEFAULT_FIELD_CONTROL.workTo;
  const audited: AuditedRow[] = rows.map(row => {
    const c = row.capture;
    const collectorKey = c?.collector ? `${source(row) === 'app' ? 'app' : 'kobo'}:${c.collector}` : c?.device ? `equipo:${c.device}` : '';
    const flags: FieldFlag[] = [];
    const point = pointOf(c);
    const started = Date.parse(c?.startedAt || ''), ended = Date.parse(c?.endedAt || '');
    const minutes = Number.isFinite(started) && Number.isFinite(ended) && ended >= started ? (ended - started) / 60000 : undefined;
    const result: AuditedRow = {...row, flags, collectorKey, ...(minutes !== undefined ? {minutes} : {})};
    // La hora y el día salen del reloj del teléfono al abrir el formulario, no de lo que se anota.
    const local = c?.startedAt ? localDayHour(c.startedAt, control.timeZone || FIELD_TIME_ZONE) : undefined;
    if (local) {
      result.localStart = c!.startedAt;
      if ((workFrom > 0 || workTo < 24) && (local.hour < workFrom || local.hour >= workTo)) flags.push('fuera_de_horario');
      const declared = dateQuestion ? String(row.answers[dateQuestion.name] ?? '').match(/^\d{4}-\d{2}-\d{2}/)?.[0] : undefined;
      if (declared) { result.declaredDate = declared; if (declared !== local.day) flags.push('fecha_distinta'); }
    }
    if (!point) { flags.push('sin_gps'); return result; }
    // Un GPS real siempre reporta su precisión. Sin ella (Kobo la guarda en 0) el punto se marcó a mano en el mapa
    // o se escribió, y no prueba que el encuestador estuviera allí.
    if (!finite(c?.accuracy)) flags.push('punto_manual');
    else if (c!.accuracy! > control.maxAccuracyMeters) flags.push('baja_precision');
    if (control.zones.length) {
      const own = zoneFor(row, control, question);
      const candidates = own ? [own] : control.zones;
      const nearest = candidates.map(zone => ({zone, distance: distanceMeters(point, zone) - zone.radiusMeters}))
        .sort((a, b) => a.distance - b.distance)[0];
      result.zone = nearest.zone.name;
      if (nearest.distance > 0) { flags.push('fuera_de_zona'); result.zoneDistance = Math.round(nearest.distance); }
    }
    if (minutes !== undefined && control.minMinutes > 0 && minutes < control.minMinutes) flags.push('muy_rapida');
    return result;
  });

  const groups = new Map<string, AuditedRow[]>();
  for (const row of audited) if (row.collectorKey) groups.set(row.collectorKey, [...(groups.get(row.collectorKey) || []), row]);
  const add = (row: AuditedRow, flag: FieldFlag) => { if (!row.flags.includes(flag)) row.flags.push(flag); };
  for (const group of groups.values()) {
    const located = group.filter(row => pointOf(row.capture));
    for (const row of located) {
      const near = located.filter(other => distanceMeters(pointOf(row.capture)!, pointOf(other.capture)!) <= control.samePointMeters).length;
      if (near >= control.samePointMin) { add(row, 'mismo_punto'); row.samePoint = near; }
    }
    const timed = group.filter(row => Number.isFinite(Date.parse(row.capture?.startedAt || '')))
      .sort((a, b) => Date.parse(a.capture!.startedAt!) - Date.parse(b.capture!.startedAt!));
    for (let i = 1; i < timed.length; i++) {
      const previous = timed[i - 1], current = timed[i];
      const gap = (Date.parse(current.capture!.startedAt!) - Date.parse(previous.capture!.startedAt!)) / 60000;
      if (control.minMinutes > 0 && gap < control.minMinutes) { add(previous, 'seguidas'); add(current, 'seguidas'); }
      const a = pointOf(previous.capture), b = pointOf(current.capture);
      if (!a || !b) continue;
      const meters = distanceMeters(a, b);
      const from = Date.parse(previous.capture!.endedAt || previous.capture!.startedAt!);
      const hours = Math.max(Date.parse(current.capture!.startedAt!) - from, 0) / 3600000;
      if (meters > 1000 && (hours === 0 || meters / 1000 / hours > control.maxSpeedKmh)) add(current, 'traslado_imposible');
    }
  }
  const collectors = [...groups.entries()].map(([key, items]) => ({
    key, label: collectorLabel(key), total: items.length,
    flagged: items.filter(row => row.flags.length).length, withGps: items.filter(row => pointOf(row.capture)).length,
  })).sort((a, b) => b.flagged / b.total - a.flagged / a.total || b.total - a.total);
  return {
    rows: audited, collectors,
    flagged: audited.filter(row => row.flags.length).length,
    withGps: audited.filter(row => pointOf(row.capture)).length,
    anonymous: audited.filter(row => !row.collectorKey).length,
  };
}

/** Polígono aproximado de una zona circular, para dibujarla en el mapa. */
export function zoneOutline(zone: FieldZone, sides = 36) {
  const rad = Math.PI / 180;
  return Array.from({length: sides + 1}, (_, i) => {
    const angle = (i % sides) / sides * 2 * Math.PI;
    const dLat = zone.radiusMeters * Math.cos(angle) / EARTH / rad;
    const dLon = zone.radiusMeters * Math.sin(angle) / (EARTH * Math.cos(zone.latitude * rad)) / rad;
    return {latitude: zone.latitude + dLat, longitude: zone.longitude + dLon};
  });
}
