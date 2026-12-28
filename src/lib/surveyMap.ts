// Envíos de encuestas (Kobo, app, Google Forms o archivo) como puntos del mapa de Ubicaciones.
// Sin dependencias del navegador: la usan el mapa y las pruebas.
import {CHANNELS, optionName} from './surveyAnalytics.js';
import {isPersonalField, normalizeKeyText, questionOptions, type SurveyAnswer, type SurveyDefinition, type SurveyQuestion, type SurveyResponse} from './surveys.js';
import {groupMapMarkers, validLocation, type Coordinate, type TerritoryPoint} from './territorialMaps.js';

export const SURVEY_POINT_COLOR = '#e11d48';
const POINT_PREFIX = 'encuesta-';
// Igual que el tablero gerencial: identificadores y datos del encuestador no se muestran.
const HIDDEN_FIELD = /^(numero_hogar_vivienda|encuestador|id|uuid|id_.*|.*_id)$/i;
const AREA = /^(municipio|localidad( barrio sector)?|barrio|vereda|comuna|corregimiento|zona|sector)$/;
const dateTime = new Intl.DateTimeFormat('es-CO', {timeZone: 'America/Bogota', dateStyle: 'medium', timeStyle: 'short'});

export type SurveyMapSource = {id: string; title: string; definition: SurveyDefinition};
export type SurveyField = {name: string; label: string; value: string; section: string};

/** Lee una respuesta de tipo «Ubicación GPS» ("lat lon", como la guarda la plataforma). */
export function parseSurveyLocation(value: SurveyAnswer | undefined): Coordinate | null {
  if (typeof value !== 'string') return null;
  const [latitude, longitude] = value.trim().split(/[\s,]+/).map(Number);
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  // 0,0 es el valor que dejan algunos formularios cuando el GPS no respondió.
  if (latitude === 0 && longitude === 0) return null;
  return {latitude, longitude};
}

/** Preguntas de ubicación que pueden situar un envío en el mapa. */
export function locationQuestions(definition: SurveyDefinition): SurveyQuestion[] {
  return definition.questions.filter(q => q.type === 'geopoint' && !q.personal);
}

/** Preguntas de ubicación excluidas porque alguien las marcó como dato personal: no se guardan y no pueden ir al mapa. */
export function hiddenLocationQuestions(definition: SurveyDefinition): SurveyQuestion[] {
  return definition.questions.filter(q => q.type === 'geopoint' && q.personal);
}

export const surveyPointId = (surveyId: string, responseId: string) => `${POINT_PREFIX}${surveyId}--${responseId}`;
export const isSurveyPoint = (point: Pick<TerritoryPoint, 'type'>) => point.type === 'survey';

export function submissionTime(response: Pick<SurveyResponse, 'submittedAt'>): string {
  const date = new Date(response.submittedAt);
  // Las importaciones sin fecha llevan el instante cero como marcador.
  return Number.isFinite(+date) && +date !== 0 ? dateTime.format(date) : 'Sin fecha de envío';
}

function areaOf(definition: SurveyDefinition, response: SurveyResponse): string {
  for (const q of definition.questions) {
    if (q.personal || !AREA.test(normalizeKeyText(q.name))) continue;
    const value = response.answers[q.name];
    if (value === null || value === undefined || Array.isArray(value)) continue;
    const text = q.type === 'text' ? String(value).trim() : optionName(q, String(value));
    if (text && text !== 'Sin opción válida') return text.slice(0, 90);
  }
  return '';
}

/**
 * Convierte los envíos filtrados en puntos. Los envíos sin ubicación válida se cuentan aparte
 * para que el mapa no oculte que existen.
 */
export function surveyMapPoints(survey: SurveyMapSource, responses: SurveyResponse[], locationField?: string) {
  const field = locationField || locationQuestions(survey.definition)[0]?.name;
  const points: TerritoryPoint[] = [];
  let missing = 0;
  for (const response of responses) {
    const location = field ? parseSurveyLocation(response.answers[field]) : null;
    if (!location) { missing++; continue; }
    const area = areaOf(survey.definition, response);
    const date = new Date(response.submittedAt);
    points.push({
      ...location, id: surveyPointId(survey.id, response.id), recordId: response.id, type: 'survey',
      name: area ? `${survey.title} · ${area}` : survey.title,
      subtitle: `${CHANNELS[response.source] || response.source} · ${submissionTime(response)}`,
      municipality: area, status: survey.title, color: SURVEY_POINT_COLOR,
      ...(Number.isFinite(+date) && +date !== 0 ? {capturedAt: date.toISOString()} : {}),
    });
  }
  return {points, missing, field: field || ''};
}

function readable(q: SurveyQuestion, value: SurveyAnswer): string {
  if (value === null || value === undefined) return '';
  const name = (item: string) => {
    if (!questionOptions(q).length) return item;
    const label = optionName(q, item);
    return label === 'Sin opción válida' ? item : label;
  };
  if (Array.isArray(value)) return value.map(item => name(String(item))).filter(Boolean).join(', ');
  if (['single', 'dropdown', 'rating'].includes(q.type)) return name(String(value));
  if (typeof value === 'number') return value.toLocaleString('es-CO', {maximumFractionDigits: 4});
  return String(value).trim();
}

/** Datos enviados de un envío, en el orden del formulario. Nunca incluye datos personales ni avisos. */
export function submissionFields(definition: SurveyDefinition, response: SurveyResponse): SurveyField[] {
  const sections = new Map(definition.sections.map(section => [section.id, section.title]));
  return definition.questions.flatMap(q => {
    if (q.personal || q.type === 'note' || q.type === 'geopoint' || isPersonalField(q.name, q.label) || HIDDEN_FIELD.test(q.name)) return [];
    const value = readable(q, response.answers[q.name]);
    if (!value) return [];
    const label = q.group && q.group !== q.label ? `${q.group} · ${q.label}` : q.label;
    return [{name: q.name, label, value, section: (q.section && sections.get(q.section)) || ''}];
  });
}

export {pointsAtSameLocation} from './territorialMaps.js';
export const surveyMarkers = (points: TerritoryPoint[], selectedId = '') => groupMapMarkers(points, selectedId, 'envíos');

export function matchesMapSurvey(title: string, organization: string, query: string) {
  const text = normalizeKeyText(title + ' ' + organization);
  return normalizeKeyText(query).split(' ').every(word => text.includes(word));
}

/** Colores para distinguir encuestas cuando se muestran todas a la vez. El primero es el de siempre. */
export const SURVEY_PALETTE = ['#e11d48', '#f97316', '#0ea5e9', '#a855f7', '#22c55e', '#eab308', '#ec4899', '#14b8a6', '#6366f1', '#84cc16'];
export const ALL_SURVEYS = '*';
// Las zonas municipales nunca forman parte de la agrupación de envíos individuales.
export const PAVING_MAP_ID = '@paving';
export const PAVING_MAP_TITLE = 'Encuesta previa a la pavimentación · Astrea, Cesar';

/** Recibe únicamente celdas agregadas. Ningún marcador identifica una entrevista. */
export function pavingCoverage(coverage: ReadonlyArray<Coordinate & {count:number;pointCounts?:number[];unverified?:boolean}>) {
  const markers: TerritoryPoint[] = [], labels: Record<string,string> = {};
  const bounds: Coordinate[] = [];
  let count=0,unverified=0;
  const cells=new Map<string,number>();
  for(const row of coverage){
    if(!validLocation(row)||!Number.isSafeInteger(row.count)||row.count<1||row.count>50000)continue;
    const latitude=Number(row.latitude.toFixed(2)),longitude=Number(row.longitude.toFixed(2));
    if(!latitude&&!longitude)continue;
    const cell=latitude+','+longitude;
    const grouped=Array.isArray(row.pointCounts)&&row.pointCounts.every(n=>Number.isSafeInteger(n)&&n>0)
      &&row.pointCounts.reduce((a,b)=>a+b,0)===row.count&&!row.unverified;
    if(!grouped&&row.count>1)unverified+=row.count;
    const counts:number[]=grouped?row.pointCounts!:Array(row.count).fill(1);
    if(!cells.has(cell)){
      for(const d of [-0.005,0.005])bounds.push({latitude:Math.min(90,Math.max(-90,latitude+d)),
        longitude:Math.min(180,Math.max(-180,longitude+d))});
    }
    let i=cells.get(cell)??0;
    for(const n of counts){
      const id='pavimento-'+cell+'-'+i++;
      labels[id]=String(n);
      markers.push({latitude,longitude,id,recordId:'',type:'survey',color:'#0e7490',
        name:n===1?'1 visita':n+' visitas con el mismo GPS',
        subtitle:'Cobertura aproximada · 1,1 km por lado',municipality:'Astrea',status:PAVING_MAP_TITLE});
    }
    cells.set(cell,i);count+=row.count;
  }
  return {markers,labels,bounds,count,zones:cells.size,unverified};
}

/** El ámbito del mapa se mantiene separado de la organización activa en la plataforma. */
export function surveyMapScope<T extends {tenantId:string; definition:SurveyDefinition}>(
  surveys:T[], home:string, requested:string, global:boolean,
) {
  if (!global) return home;
  if (requested) return requested;
  // Preferir la organización actual. Si no tiene formularios con GPS, abrir una que sí los tenga.
  const located = surveys.filter(item => locationQuestions(item.definition).length);
  const options = located.length ? located : surveys;
  return options.some(item => item.tenantId === home) ? home : options[0]?.tenantId || home;
}

export type SurveyMapEntry = {surveyId: string; response: SurveyResponse};
export type CombinedSource = SurveyMapSource & {points: TerritoryPoint[]; responses: SurveyResponse[]};

/**
 * Junta los puntos de varias encuestas. Cada encuesta conserva su propia depuración (pruebas y hogares repetidos)
 * y recibe un color fijo según su orden. Devuelve también cómo encontrar el envío de cada punto.
 */
export function combineSurveyPoints(sources: CombinedSource[]) {
  const points: TerritoryPoint[] = [];
  const entries = new Map<string, SurveyMapEntry>();
  const legend: {surveyId: string; title: string; color: string; count: number}[] = [];
  sources.forEach((source, index) => {
    const color = SURVEY_PALETTE[index % SURVEY_PALETTE.length];
    const byId = new Map(source.responses.map(row => [row.id, row]));
    let count = 0;
    for (const point of source.points) {
      const response = byId.get(point.recordId || '');
      if (!response) continue;
      points.push({...point, color});
      entries.set(point.id, {surveyId: source.id, response});
      count++;
    }
    legend.push({surveyId: source.id, title: source.title, color, count});
  });
  return {points, entries, legend};
}
