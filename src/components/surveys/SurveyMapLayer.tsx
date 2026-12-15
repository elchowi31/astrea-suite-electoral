// Capa «Encuestas» del mapa de Ubicaciones: cada envío con ubicación GPS se muestra como un punto
// y su ficha enseña los datos enviados. Reutiliza la depuración y los filtros del tablero gerencial.
import React, {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, ClipboardList, X} from 'lucide-react';
import type {UserProfile} from '../../types';
import {operatesSurveys} from '../../lib/surveyAccess';
import {SURVEY_STATUS_LABELS, subscribeSurveyResponses, subscribeSurveys, type StoredSurvey} from '../../lib/surveyStore';
import type {SurveyResponse, SurveySource} from '../../lib/surveys';
import {ALL_SEGMENTS, CHANNELS, analyzeSurvey, displayLabel, prepareSurvey, type Segments} from '../../lib/surveyAnalytics';
import {hiddenLocationQuestions, locationQuestions, pointsAtSameLocation, submissionFields, submissionTime, surveyMapPoints} from '../../lib/surveyMap';
import {googleLocationUrl, type Coordinate, type TerritoryPoint} from '../../lib/territorialMaps';

const input = 'w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-200';
const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';

export const canMapSurveys = (user: Pick<UserProfile, 'role'>, readOnly: boolean) => !readOnly && operatesSurveys(user.role);

/** Estado de la capa: encuesta elegida, envíos, filtros y puntos resultantes. */
export function useSurveyMapLayer(tenantId: string, user: UserProfile, enabled: boolean) {
  const [surveys, setSurveys] = useState<StoredSurvey[]>([]);
  const [surveyId, setSurveyId] = useState('');
  const [responses, setResponses] = useState<SurveyResponse[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState<Segments>(ALL_SEGMENTS);
  const [locationField, setLocationField] = useState('');
  const [visible, setVisible] = useState(true);

  // Al cambiar de organización o de perfil se descarta todo lo anterior.
  useEffect(() => {
    setSurveys([]); setSurveyId(''); setError('');
    if (!enabled) return;
    return subscribeSurveys(tenantId, user, setSurveys, setError);
  }, [tenantId, user.uid, user.role, enabled]);
  const survey = surveys.find(item => item.id === surveyId);
  useEffect(() => {
    setResponses([]); setFilters(ALL_SEGMENTS); setLocationField(''); setError('');
    if (!enabled || !surveyId) return;
    setLoading(true);
    return subscribeSurveyResponses(tenantId, surveyId, rows => { setResponses(rows); setLoading(false); }, message => { setError(message); setLoading(false); });
  }, [tenantId, surveyId, enabled]);

  const base = useMemo(() => survey ? prepareSurvey(survey.definition, responses, survey.excludedIds || []) : null, [survey, responses]);
  const analysis = useMemo(() => base ? analyzeSurvey(base, filters) : null, [base, filters]);
  const located = useMemo(() => survey && analysis
    ? surveyMapPoints({id: survey.id, title: survey.title, definition: survey.definition}, analysis.selected, locationField)
    : {points: [] as TerritoryPoint[], missing: 0, field: ''}, [survey, analysis, locationField]);
  const responsesById = useMemo(() => new Map(responses.map(row => [row.id, row])), [responses]);
  return {
    enabled, surveys, survey, surveyId, setSurveyId, loading, error, base, analysis, filters, setFilters,
    locationField: located.field, setLocationField, visible, setVisible, responsesById,
    points: enabled && visible ? located.points : [], located,
  };
}
export type SurveyMapLayer = ReturnType<typeof useSurveyMapLayer>;

type PanelProps = {layer: SurveyMapLayer; onSelect: (point: TerritoryPoint) => void; onFit: (label: string, coordinates: Coordinate[]) => void};

export function SurveyMapPanel({layer, onSelect, onFit}: PanelProps) {
  const {survey, base, analysis, filters, setFilters, located} = layer;
  const [field, setField] = useState('');
  useEffect(() => setField(''), [layer.surveyId]);
  const dimension = base?.dimensions.find(d => d.q.name === field) ?? base?.dimensions[0];
  const chosen = dimension ? filters.answers[dimension.q.name] || [] : [];
  const active = Object.entries(filters.answers as Record<string, string[]>).filter(([, items]) => items.length);
  const toggle = (value: string) => {
    if (!dimension) return;
    const next = chosen.includes(value) ? chosen.filter(item => item !== value) : [...chosen, value];
    setFilters({...filters, answers: {...filters.answers, [dimension.q.name]: next}});
  };
  const geopoints = survey ? locationQuestions(survey.definition) : [];
  const hiddenGeopoints = survey ? hiddenLocationQuestions(survey.definition) : [];
  const anyFilter = !!(filters.from || filters.to || filters.source || active.length);

  return <div className="space-y-4">
    <p className="text-xs text-slate-400">Cada envío con ubicación GPS aparece como un punto <span className="font-semibold text-rose-300">● rosado</span>. Al tocarlo se abre su ficha con los datos enviados.</p>
    {layer.error && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{layer.error}</p>}
    <label className="block text-xs">Encuesta
      <select aria-label="Encuesta en el mapa" className={'mt-1 ' + input} value={layer.surveyId} onChange={event => layer.setSurveyId(event.target.value)}>
        <option value="">Seleccione una encuesta</option>
        {layer.surveys.map(item => <option key={item.id} value={item.id}>{item.title} · {CHANNELS[item.source] || item.source} · {SURVEY_STATUS_LABELS[item.status]}</option>)}
      </select>
    </label>
    {!layer.surveys.length && !layer.error && <p className="text-xs text-slate-400">No hay encuestas disponibles para su perfil en esta organización. Se crean o se traen desde Kobo en Análisis › Encuestas y sondeos.</p>}
    {survey && <>
      {layer.loading && <p role="status" className="text-xs">Cargando envíos…</p>}
      {!geopoints.length && !hiddenGeopoints.length && <p className="rounded-lg border border-slate-700 p-3 text-xs text-slate-300">Esta encuesta no tiene una pregunta de «Ubicación GPS». Sus envíos no se pueden situar en el mapa; agregue un campo <code>geopoint</code> (o la ubicación automática <code>start-geopoint</code>) en Kobo y vuelva a sincronizar.</p>}
      {hiddenGeopoints.length > 0 && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{hiddenGeopoints.map(q => '«' + displayLabel(q) + '»').join(', ')} está marcada como dato personal, por eso sus envíos no se guardan con ubicación ni aparecen aquí. Para verlos, quite esa marca en Análisis › Encuestas y sondeos › editar encuesta y vuelva a sincronizar con Kobo. Se guardará una ubicación aproximada (unos 100 m).</p>}
      {geopoints.length > 1 && <label className="block text-xs">Ubicación usada
        <select aria-label="Pregunta de ubicación" className={'mt-1 ' + input} value={layer.locationField} onChange={event => layer.setLocationField(event.target.value)}>
          {geopoints.map(q => <option key={q.name} value={q.name}>{displayLabel(q)}</option>)}
        </select></label>}
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={layer.visible} onChange={event => layer.setVisible(event.target.checked)}/>Mostrar envíos en el mapa</label>

      <details open className="space-y-3 rounded-xl border border-rose-900/70 p-3">
        <summary className="text-sm font-semibold text-rose-200">Filtrar envíos</summary>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Desde<input type="date" aria-label="Envíos desde" className={'mt-1 ' + input} value={filters.from} onChange={event => setFilters({...filters, from: event.target.value})}/></label>
          <label className="text-xs">Hasta<input type="date" aria-label="Envíos hasta" className={'mt-1 ' + input} value={filters.to} onChange={event => setFilters({...filters, to: event.target.value})}/></label>
        </div>
        {(base?.channels.length || 0) > 1 && <label className="block text-xs">Origen
          <select aria-label="Origen de los envíos" className={'mt-1 ' + input} value={filters.source} onChange={event => setFilters({...filters, source: event.target.value as SurveySource | ''})}>
            <option value="">Todos los orígenes</option>{base!.channels.map(channel => <option key={channel} value={channel}>{CHANNELS[channel]}</option>)}
          </select></label>}
        {dimension ? <>
          <label className="block text-xs">Filtrar por respuesta a
            <select aria-label="Pregunta para filtrar" className={'mt-1 ' + input} value={dimension.q.name} onChange={event => setField(event.target.value)}>
              {base!.dimensions.map(d => <option key={d.q.name} value={d.q.name}>{displayLabel(d.q)}{filters.answers[d.q.name]?.length ? ' · filtrada' : ''}</option>)}
            </select></label>
          <fieldset className="max-h-48 space-y-1 overflow-auto rounded-lg bg-slate-900 p-2"><legend className="sr-only">Respuestas de {displayLabel(dimension.q)}</legend>
            {dimension.options.map(option => <label key={option.value} className="flex items-start gap-2 py-1 text-xs"><input type="checkbox" className="mt-0.5" checked={chosen.includes(option.value)} onChange={() => toggle(option.value)}/><span className="break-words">{option.label}</span></label>)}
          </fieldset>
          <p className="text-[11px] text-slate-400">Puede marcar varias respuestas y cambiar de pregunta para sumar condiciones. Un envío debe cumplir todas las preguntas filtradas.</p>
        </> : base && <p className="text-xs text-slate-400">Esta encuesta no tiene preguntas de opción para filtrar.</p>}
        {anyFilter && analysis && <ul className="space-y-1 text-[11px] text-rose-100">{analysis.descriptions.map(text => <li key={text}>• {text}</li>)}</ul>}
        <button className={button} disabled={!anyFilter} onClick={() => setFilters(ALL_SEGMENTS)}>Limpiar filtros de encuesta</button>
      </details>

      {analysis && <div role="status" className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        <p><strong className="text-rose-200">{located.points.length}</strong> envíos en el mapa · {located.missing} sin ubicación · {analysis.outside} fuera del filtro</p>
        <p className="text-[11px] text-slate-400">Como en el tablero gerencial, se retiran las pruebas y se conserva el envío más reciente de cada hogar ({base!.excluded} de prueba, {base!.duplicates} repetidos). La ubicación es aproximada (unos 100 m).</p>
      </div>}
      <button className={button} disabled={!located.points.length} onClick={() => onFit(`Encuesta: ${survey.title}`, located.points)}>Encuadrar envíos</button>
      <div className="space-y-2">
        {located.points.slice(0, 80).map(point => <button key={point.id} className="block w-full rounded-lg bg-slate-900 p-3 text-left text-xs hover:bg-slate-800" onClick={() => onSelect(point)}>
          <strong className="block break-words">{point.municipality || 'Envío'}</strong><span className="text-slate-400">{point.subtitle}</span></button>)}
        {located.points.length > 80 && <p className="text-xs text-slate-400">Primeros 80 envíos en esta lista. Todos los envíos filtrados están en el mapa.</p>}
      </div>
    </>}
  </div>;
}

type CardProps = {layer: SurveyMapLayer; point: TerritoryPoint; onSelect: (point: TerritoryPoint) => void; onClose: () => void};

export function SurveySubmissionCard({layer, point, onSelect, onClose}: CardProps) {
  const response = layer.responsesById.get(point.recordId);
  const survey = layer.survey;
  const groups = useMemo(() => {
    const result: {title: string; fields: ReturnType<typeof submissionFields>}[] = [];
    for (const item of survey && response ? submissionFields(survey.definition, response) : []) {
      const last = result.at(-1);
      if (last && last.title === item.section) last.fields.push(item);
      else result.push({title: item.section, fields: [item]});
    }
    return result;
  }, [survey, response]);
  const sameSpot = useMemo(() => pointsAtSameLocation(layer.points, point), [layer.points, point]);
  const index = sameSpot.findIndex(item => item.id === point.id);
  if (!survey || !response) return null;
  const flagged = layer.base?.flagged.has(response.id);
  return <article aria-label="Ficha del envío de encuesta" className="flex max-h-full flex-col overflow-hidden rounded-2xl border border-slate-600 bg-slate-900 text-slate-200 shadow-2xl">
    <header className="flex items-start gap-3 border-b border-slate-700 p-4">
      <ClipboardList className="mt-1 shrink-0 text-rose-300" size={20}/>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] uppercase tracking-widest text-rose-300">Envío de encuesta</p>
        <h3 className="mt-1 break-words text-lg font-bold text-white">{survey.title}</h3>
        <p className="mt-1 text-xs text-slate-400">{CHANNELS[response.source] || response.source} · {submissionTime(response)}</p>
      </div>
      <button className="rounded-lg p-2 hover:bg-slate-700" aria-label="Cerrar ficha del envío" onClick={onClose}><X size={20}/></button>
    </header>
    <div className="min-h-0 space-y-4 overflow-auto overscroll-contain p-4">
      {sameSpot.length > 1 && <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 p-2 text-xs">
        <button className={button} aria-label="Envío anterior en este punto" disabled={index <= 0} onClick={() => onSelect(sameSpot[index - 1])}><ChevronLeft size={14}/></button>
        <span>{index + 1} de {sameSpot.length} envíos en este punto</span>
        <button className={button} aria-label="Envío siguiente en este punto" disabled={index >= sameSpot.length - 1} onClick={() => onSelect(sameSpot[index + 1])}><ChevronRight size={14}/></button>
      </div>}
      {flagged && <p className="rounded-lg border border-amber-700 p-2 text-xs text-amber-200">Este envío tiene una inconsistencia en los totales declarados. Revíselo en el tablero gerencial.</p>}
      <div className="text-xs"><p className="font-mono text-rose-200">{point.latitude}, {point.longitude}</p><p className="mt-1 text-[11px] text-slate-400">Ubicación aproximada (unos 100 m).</p>
        <a className={button + ' mt-2 inline-block'} href={googleLocationUrl(point)} target="_blank" rel="noreferrer">Ver en Google Maps ↗</a></div>
      {groups.length ? groups.map((group, index) => <section key={index}>
        {group.title && <h4 className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">{group.title}</h4>}
        <dl className="divide-y divide-slate-800">{group.fields.map(item => <div key={item.name} className="py-2.5"><dt className="break-words text-xs text-slate-400">{item.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">{item.value}</dd></div>)}</dl>
      </section>) : <p className="text-sm text-slate-400">Este envío no tiene respuestas visibles.</p>}
      <p className="text-[11px] text-slate-500">Los datos personales (nombre, documento, teléfono, firma, dirección) no se guardan en la plataforma y no aparecen aquí.</p>
    </div>
  </article>;
}
