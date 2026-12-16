// Capa «Encuestas» del mapa de Ubicaciones: cada envío con ubicación GPS se muestra como un punto
// y su ficha enseña los datos enviados. Reutiliza la depuración y los filtros del tablero gerencial.
import React, {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, ClipboardList, X} from 'lucide-react';
import type {Tenant, UserProfile} from '../../types';
import {operatesSurveys} from '../../lib/surveyAccess';
import {SURVEY_STATUS_LABELS, canCorrectSurvey, saveSurveyCorrection, subscribeSurveyResponses, subscribeSurveys, type StoredSurvey} from '../../lib/surveyStore';
import {applyCorrections, correctedFields, editableQuestions, relocationEdits} from '../../lib/surveyCorrections';
import {questionOptions, type SurveyAnswer, type SurveyQuestion, type SurveyResponse, type SurveySource} from '../../lib/surveys';
import {ALL_SEGMENTS, CHANNELS, analyzeSurvey, displayLabel, prepareSurvey, type Segments} from '../../lib/surveyAnalytics';
import {ALL_SURVEYS, MAX_COMBINED_SURVEYS, combineSurveyPoints, hiddenLocationQuestions, locationQuestions, pointsAtSameLocation, submissionFields, submissionTime, surveyMapPoints} from '../../lib/surveyMap';
import {googleLocationUrl, type Coordinate, type TerritoryPoint} from '../../lib/territorialMaps';

const input = 'w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-200';
const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';

export const canMapSurveys = (user: Pick<UserProfile, 'role'>, readOnly: boolean) => !readOnly && operatesSurveys(user.role);

type Analysis = ReturnType<typeof analyzeSurvey>;
type Base = ReturnType<typeof prepareSurvey>;

/**
 * Estado de la capa. Por omisión muestra todas las encuestas de la organización a la vez (cada una con su color),
 * como espejo de Análisis › Encuestas. Al elegir una sola se habilitan los filtros por respuesta.
 */
export function useSurveyMapLayer(tenantId: string, user: UserProfile, enabled: boolean) {
  const [allSurveys, setSurveys] = useState<StoredSurvey[]>([]);
  const [surveyId, setSurveyId] = useState(ALL_SURVEYS);
  const [responses, setResponses] = useState<Record<string, SurveyResponse[]>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [listError, setListError] = useState('');
  const [filters, setFilters] = useState<Segments>(ALL_SEGMENTS);
  const [locationField, setLocationField] = useState('');
  const [visible, setVisible] = useState(true);

  // Al cambiar de organización o de perfil se descarta todo lo anterior.
  useEffect(() => {
    setSurveys([]); setSurveyId(ALL_SURVEYS); setListError('');
    if (!enabled) return;
    return subscribeSurveys(tenantId, user, setSurveys, setListError);
  }, [tenantId, user.uid, user.role, enabled]);
  // El administrador global recibe encuestas de todas las organizaciones; el mapa solo usa las de esta.
  const surveys = useMemo(() => allSurveys.filter(item => item.tenantId === tenantId), [allSurveys, tenantId]);
  const all = surveyId === ALL_SURVEYS;
  const survey = all ? undefined : surveys.find(item => item.id === surveyId);
  const selected = useMemo(() => all ? surveys.slice(0, MAX_COMBINED_SURVEYS) : survey ? [survey] : [], [all, surveys, survey]);
  const selectedKey = selected.map(item => item.id).join('|');

  useEffect(() => { setFilters(ALL_SEGMENTS); setLocationField(''); }, [surveyId]);
  useEffect(() => {
    setResponses({}); setErrors({});
    if (!enabled || !selected.length) return;
    const stops = selected.map(item => subscribeSurveyResponses(tenantId, item.id,
      rows => { setResponses(previous => ({...previous, [item.id]: rows})); setErrors(previous => { const {[item.id]: _, ...rest} = previous; return rest; }); },
      message => setErrors(previous => ({...previous, [item.id]: message}))));
    return () => stops.forEach(stop => stop());
  }, [tenantId, selectedKey, enabled]);

  const results = useMemo(() => selected.map(item => {
    const rows = responses[item.id];
    if (!rows) return null;
    const base = prepareSurvey(item.definition, rows, item.excludedIds || []);
    // Con varias encuestas solo se aplican fechas y origen: las preguntas son distintas en cada una.
    const analysis = analyzeSurvey(base, all ? {...filters, answers: {}} : filters);
    const located = surveyMapPoints({id: item.id, title: item.title, definition: item.definition}, analysis.selected, all ? undefined : locationField);
    return {survey: item, rows, base, analysis, located};
  }).filter((item): item is {survey: StoredSurvey; rows: SurveyResponse[]; base: Base; analysis: Analysis; located: ReturnType<typeof surveyMapPoints>} => !!item),
  [selected, responses, filters, locationField, all]);

  const combined = useMemo(() => combineSurveyPoints(results.map(item => ({
    id: item.survey.id, title: item.survey.title, definition: item.survey.definition, points: item.located.points, responses: item.rows,
  }))), [results]);
  const single = !all ? results[0] : undefined;
  const located = {
    points: combined.points,
    missing: results.reduce((sum, item) => sum + item.located.missing, 0),
    outside: results.reduce((sum, item) => sum + item.analysis.outside, 0),
    excluded: results.reduce((sum, item) => sum + item.base.excluded, 0),
    duplicates: results.reduce((sum, item) => sum + item.base.duplicates, 0),
    field: single?.located.field || '',
  };
  const surveysById = useMemo(() => new Map(surveys.map(item => [item.id, item])), [surveys]);
  const flagged = useMemo(() => new Set(results.flatMap(item => [...item.base.flagged].map(id => item.survey.id + '|' + id))), [results]);
  const channels = [...new Set(results.flatMap(item => item.base.channels))];
  return {
    enabled, user, surveys, elsewhere: allSurveys.filter(item => item.tenantId !== tenantId), survey, surveyId, setSurveyId, all, selected, truncated: all && surveys.length > MAX_COMBINED_SURVEYS,
    loading: selected.length > results.length, error: listError || Object.values(errors)[0] || '',
    base: single?.base ?? null, analysis: single?.analysis ?? null, channels, filters, setFilters,
    locationField: located.field, setLocationField, visible, setVisible, located, legend: combined.legend,
    entryFor: (pointId: string) => {
      const entry = combined.entries.get(pointId);
      const owner = entry && surveysById.get(entry.surveyId);
      if (!entry || !owner) return undefined;
      const field = (!all && located.field) || locationQuestions(owner.definition)[0]?.name || '';
      return {survey: owner, response: entry.response, field, flagged: flagged.has(owner.id + '|' + entry.response.id)};
    },
    points: enabled && visible ? combined.points : [],
  };
}

export type SurveyMapLayer = ReturnType<typeof useSurveyMapLayer>;

type PanelProps = {layer: SurveyMapLayer; onSelect: (point: TerritoryPoint) => void; onFit: (label: string, coordinates: Coordinate[]) => void; tenants?: Tenant[]; onSelectTenant?: (tenant: Tenant) => void};

/** En modo de datos de prueba la capa no lee Firestore: se explica cómo verla en lugar de ocultar el botón. */
export function SurveyMapDemoNotice({onUseRealData}: {onUseRealData?: () => void}) {
  return <div className="space-y-3 text-xs text-slate-300">
    <p className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-amber-200">Está viendo datos de prueba. Las encuestas de Kobo, Google Forms y la app se muestran aquí con datos reales.</p>
    {onUseRealData && <button className={button} onClick={onUseRealData}>Usar datos reales</button>}
  </div>;
}

export function SurveyMapPanel({layer, onSelect, onFit, tenants = [], onSelectTenant}: PanelProps) {
  const {survey, base, analysis, filters, setFilters, located, all} = layer;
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
  const withoutLocation = all ? layer.selected.filter(item => !locationQuestions(item.definition).length) : [];
  const anyFilter = !!(filters.from || filters.to || filters.source || (!all && active.length));
  const shown = all ? layer.selected.length > 0 : !!survey;

  return <div className="space-y-4">
    <p className="text-xs text-slate-400">Cada envío con ubicación GPS aparece como un punto en el mapa. Al tocarlo se abre su ficha con los datos enviados. Es el mismo contenido de Análisis › Encuestas y sondeos, reunido en un solo mapa.</p>
    {layer.error && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{layer.error}</p>}
    <label className="block text-xs">Encuesta
      <select aria-label="Encuesta en el mapa" className={'mt-1 ' + input} value={layer.surveyId} onChange={event => layer.setSurveyId(event.target.value)}>
        <option value={ALL_SURVEYS}>Todas las encuestas ({layer.surveys.length})</option>
        {layer.surveys.map(item => <option key={item.id} value={item.id}>{item.title} · {CHANNELS[item.source] || item.source} · {SURVEY_STATUS_LABELS[item.status]}</option>)}
      </select>
    </label>
    {!layer.surveys.length && !layer.error && <p className="text-xs text-slate-400">No hay encuestas disponibles para su perfil en esta organización. Se crean o se traen desde Kobo y Google Forms en Análisis › Encuestas y sondeos.</p>}
    {layer.elsewhere.length > 0 && <OtherOrganizations surveys={layer.elsewhere} tenants={tenants} onSelectTenant={onSelectTenant} empty={!layer.surveys.length}/>}
    {layer.truncated && <p className="text-xs text-amber-200">Se muestran las {MAX_COMBINED_SURVEYS} encuestas modificadas más recientemente. Elija una encuesta para ver cualquiera de las demás.</p>}
    {shown && <>
      {layer.loading && <p role="status" className="text-xs">Cargando envíos…</p>}
      {survey && !geopoints.length && !hiddenGeopoints.length && <p className="rounded-lg border border-slate-700 p-3 text-xs text-slate-300">Esta encuesta no tiene una pregunta de «Ubicación GPS». Sus envíos no se pueden situar en el mapa; agregue un campo <code>geopoint</code> (o la ubicación automática <code>start-geopoint</code>) en Kobo y vuelva a sincronizar.</p>}
      {hiddenGeopoints.length > 0 && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{hiddenGeopoints.map(q => '«' + displayLabel(q) + '»').join(', ')} está marcada como dato personal, por eso sus envíos no se guardan con ubicación ni aparecen aquí. Para verlos, quite esa marca en Análisis › Encuestas y sondeos › editar encuesta y vuelva a sincronizar con Kobo. Se guardará una ubicación aproximada (unos 100 m).</p>}
      {withoutLocation.length > 0 && <p className="text-[11px] text-slate-400">Sin pregunta de ubicación: {withoutLocation.map(item => item.title).join(', ')}.</p>}
      {geopoints.length > 1 && <label className="block text-xs">Ubicación usada
        <select aria-label="Pregunta de ubicación" className={'mt-1 ' + input} value={layer.locationField} onChange={event => layer.setLocationField(event.target.value)}>
          {geopoints.map(q => <option key={q.name} value={q.name}>{displayLabel(q)}</option>)}
        </select></label>}
      <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={layer.visible} onChange={event => layer.setVisible(event.target.checked)}/>Mostrar envíos en el mapa</label>

      {all && layer.legend.length > 0 && <ul aria-label="Encuestas en el mapa" className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        {layer.legend.map(item => <li key={item.surveyId}><button className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-slate-800" onClick={() => layer.setSurveyId(item.surveyId)}>
          <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{background: item.color}}/>
          <span className="min-w-0 flex-1 break-words">{item.title}</span><span className="text-slate-400">{item.count}</span></button></li>)}
        <li className="pt-1 text-[11px] text-slate-500">Toque una encuesta para verla sola y filtrar por sus respuestas.</li>
      </ul>}

      <details open className="space-y-3 rounded-xl border border-rose-900/70 p-3">
        <summary className="text-sm font-semibold text-rose-200">Filtrar envíos</summary>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Desde<input type="date" aria-label="Envíos desde" className={'mt-1 ' + input} value={filters.from} onChange={event => setFilters({...filters, from: event.target.value})}/></label>
          <label className="text-xs">Hasta<input type="date" aria-label="Envíos hasta" className={'mt-1 ' + input} value={filters.to} onChange={event => setFilters({...filters, to: event.target.value})}/></label>
        </div>
        {layer.channels.length > 1 && <label className="block text-xs">Origen
          <select aria-label="Origen de los envíos" className={'mt-1 ' + input} value={filters.source} onChange={event => setFilters({...filters, source: event.target.value as SurveySource | ''})}>
            <option value="">Todos los orígenes</option>{layer.channels.map(channel => <option key={channel} value={channel}>{CHANNELS[channel as SurveySource]}</option>)}
          </select></label>}
        {all ? <p className="text-[11px] text-slate-400">Para filtrar por respuestas, elija una sola encuesta: cada una tiene preguntas distintas.</p>
        : dimension ? <>
          <label className="block text-xs">Filtrar por respuesta a
            <select aria-label="Pregunta para filtrar" className={'mt-1 ' + input} value={dimension.q.name} onChange={event => setField(event.target.value)}>
              {base!.dimensions.map(d => <option key={d.q.name} value={d.q.name}>{displayLabel(d.q)}{filters.answers[d.q.name]?.length ? ' · filtrada' : ''}</option>)}
            </select></label>
          <fieldset className="max-h-48 space-y-1 overflow-auto rounded-lg bg-slate-900 p-2"><legend className="sr-only">Respuestas de {displayLabel(dimension.q)}</legend>
            {dimension.options.map(option => <label key={option.value} className="flex items-start gap-2 py-1 text-xs"><input type="checkbox" className="mt-0.5" checked={chosen.includes(option.value)} onChange={() => toggle(option.value)}/><span className="break-words">{option.label}</span></label>)}
          </fieldset>
          <p className="text-[11px] text-slate-400">Puede marcar varias respuestas y cambiar de pregunta para sumar condiciones. Un envío debe cumplir todas las preguntas filtradas.</p>
        </> : base && <p className="text-xs text-slate-400">Esta encuesta no tiene preguntas de opción para filtrar.</p>}
        {!all && anyFilter && analysis && <ul className="space-y-1 text-[11px] text-rose-100">{analysis.descriptions.map(text => <li key={text}>• {text}</li>)}</ul>}
        <button className={button} disabled={!anyFilter} onClick={() => setFilters(ALL_SEGMENTS)}>Limpiar filtros de encuesta</button>
      </details>

      {!layer.loading && <div role="status" className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        <p><strong className="text-rose-200">{located.points.length}</strong> envíos en el mapa · {located.missing} sin ubicación · {located.outside} fuera del filtro</p>
        <p className="text-[11px] text-slate-400">Como en el tablero gerencial, se retiran las pruebas y se conserva el envío más reciente de cada hogar ({located.excluded} de prueba, {located.duplicates} repetidos). La ubicación es aproximada (unos 100 m).</p>
      </div>}
      <button className={button} disabled={!located.points.length} onClick={() => onFit(all ? 'Todas las encuestas' : `Encuesta: ${survey!.title}`, located.points)}>Encuadrar envíos</button>
      <div className="space-y-2">
        {located.points.slice(0, 80).map(point => <button key={point.id} className="block w-full rounded-lg bg-slate-900 p-3 text-left text-xs hover:bg-slate-800" onClick={() => onSelect(point)}>
          <strong className="flex items-center gap-2 break-words">{all && <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{background: point.color}}/>}{all ? point.name : point.municipality || 'Envío'}</strong><span className="text-slate-400">{point.subtitle}</span></button>)}
        {located.points.length > 80 && <p className="text-xs text-slate-400">Primeros 80 envíos en esta lista. Todos los envíos filtrados están en el mapa.</p>}
      </div>
    </>}
  </div>;
}

type CardProps = {
  layer: SurveyMapLayer; point: TerritoryPoint; onSelect: (point: TerritoryPoint) => void; onClose: () => void;
  /** Corrección de ubicación: el mapa entrega el punto tocado mientras `placing` está activo. */
  placing?: boolean; onPlacing?: (active: boolean) => void; picked?: Coordinate | null;
};

export function SurveySubmissionCard({layer, point, onSelect, onClose, placing = false, onPlacing, picked}: CardProps) {
  const entry = layer.entryFor(point.id);
  const survey = entry?.survey, response = entry?.response;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  const [moveAll, setMoveAll] = useState(false);
  useEffect(() => { setEditing(false); setDraft({}); setNotice(''); setMoveAll(false); onPlacing?.(false); }, [point.id]);
  const allowed = !!survey && !!response && response.source !== 'app' && canCorrectSurvey(layer.user, survey);
  const save = async (edits: Record<string, unknown>) => {
    if (!survey || !response) return;
    setSaving(true); setNotice('');
    try {
      const result = applyCorrections(survey.definition, response.answers, edits);
      if (!result.changed.length) { setNotice('No hay cambios para guardar.'); return; }
      await saveSurveyCorrection(survey, response.id, result.answers);
      setEditing(false); setDraft({}); onPlacing?.(false);
      setNotice('Corrección guardada en Firestore. Una nueva sincronización con Kobo no la reemplaza.');
    } catch (error) { setNotice((error as Error).message); } finally { setSaving(false); }
  };
  // Otros envíos dibujados en el mismo punto. Si alguno es el mismo envío llegado por otra vía (Kobo y archivo),
  // se mueve siempre junto con este para que no quede una copia en el lugar anterior.
  const neighbours = useMemo(() => pointsAtSameLocation(layer.points, point).filter(item => item.id !== point.id)
    .map(item => ({point: item, entry: layer.entryFor(item.id)}))
    .filter((item): item is {point: TerritoryPoint; entry: NonNullable<ReturnType<typeof layer.entryFor>>} => !!item.entry && item.entry.response.source !== 'app' && canCorrectSurvey(layer.user, item.entry.survey)),
  [layer, point]);
  const twins = neighbours.filter(item => !!response && item.entry.survey.id === survey?.id && item.entry.response.externalId === response.externalId);
  const others = neighbours.filter(item => !twins.includes(item));
  const relocate = async (target: Coordinate) => {
    if (!survey || !response || !entry) return;
    setSaving(true); setNotice('');
    try {
      const moving = [entry, ...twins.map(item => item.entry), ...(moveAll ? others.map(item => item.entry) : [])];
      let moved = 0;
      for (const item of moving) {
        if (!item.field) continue;
        const result = applyCorrections(item.survey.definition, item.response.answers, relocationEdits(item.survey.definition, item.response.answers, item.field, target.latitude, target.longitude));
        if (!result.changed.length) continue;
        await saveSurveyCorrection(item.survey, item.response.id, result.answers);
        moved++;
      }
      onPlacing?.(false); setMoveAll(false);
      const left = moveAll ? 0 : others.length;
      setNotice(!moved ? 'El envío ya estaba en ese lugar.' : `Ubicación corregida${moved > 1 ? ` en ${moved} envíos` : ''}. El punto ya no aparece en el lugar anterior.`
        + (left ? ` En ese lugar siguen ${left === 1 ? 'otro envío distinto' : `otros ${left} envíos distintos`}; ábralos para moverlos si también están mal ubicados.` : '')
        + ' El cambio queda solo en la plataforma: Kobo conserva el dato original.');
    } catch (error) { setNotice((error as Error).message); } finally { setSaving(false); }
  };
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
  const flagged = entry.flagged;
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
        <a className={button + ' mt-2 inline-block'} href={googleLocationUrl(point)} target="_blank" rel="noreferrer">Ver en Google Maps ↗</a>
        {allowed && entry.field && <div className="mt-3 space-y-2 rounded-lg border border-slate-700 p-2">
          {!placing ? <button className={button} disabled={saving} onClick={() => { setNotice(''); onPlacing?.(true); }}>Corregir ubicación en el mapa</button> : <>
            <p className="text-amber-200">{picked ? `Nueva ubicación: ${picked.latitude.toFixed(3)}, ${picked.longitude.toFixed(3)}` : 'Toque en el mapa el lugar correcto del envío.'}</p>
            {others.length > 0 && <label className="flex items-start gap-2 text-slate-300"><input type="checkbox" className="mt-0.5" checked={moveAll} onChange={event => setMoveAll(event.target.checked)}/>
              <span>Mover también {others.length === 1 ? 'el otro envío' : `los otros ${others.length} envíos`} de este mismo punto. Si no lo marca, solo se mueve este y los demás siguen en el lugar actual.</span></label>}
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={!picked || saving} onClick={() => picked && void relocate(picked)}>Guardar ubicación</button>
              <button className={button} disabled={saving} onClick={() => onPlacing?.(false)}>Cancelar</button>
            </div></>}
        </div>}
      </div>
      {correctedFields(response.answers).length > 0 && <p className="text-[11px] text-cyan-200">Corregido a mano en la plataforma: {correctedFields(response.answers).map(name => { const q = survey.definition.questions.find(item => item.name === name); return q ? displayLabel(q) : name; }).join(', ')}.</p>}
      {notice && <p role="status" className="rounded-lg border border-cyan-800 p-2 text-xs text-cyan-100">{notice}</p>}
      {allowed && !editing && <button className={button} onClick={() => { setEditing(true); setNotice(''); }}>Corregir datos del envío</button>}
      {editing && <CorrectionForm survey={survey} answers={response.answers} draft={draft} setDraft={setDraft} saving={saving}
        onCancel={() => { setEditing(false); setDraft({}); }} onSave={() => void save(draft)}/>}
      {!allowed && response.source !== 'app' && <p className="text-[11px] text-slate-500">Solo los administradores de la organización (o quien creó la encuesta, si no es de Kobo) pueden corregir este envío.</p>}
      {groups.length ? groups.map((group, index) => <section key={index}>
        {group.title && <h4 className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">{group.title}</h4>}
        <dl className="divide-y divide-slate-800">{group.fields.map(item => <div key={item.name} className="py-2.5"><dt className="break-words text-xs text-slate-400">{item.label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm text-slate-100">{item.value}</dd></div>)}</dl>
      </section>) : <p className="text-sm text-slate-400">Este envío no tiene respuestas visibles.</p>}
      <p className="text-[11px] text-slate-500">Los datos personales (nombre, documento, teléfono, firma, dirección) no se guardan en la plataforma y no aparecen aquí.</p>
    </div>
  </article>;
}

type FormProps = {survey: StoredSurvey; answers: Record<string, SurveyAnswer>; draft: Record<string, unknown>; setDraft: (value: Record<string, unknown>) => void; saving: boolean; onCancel: () => void; onSave: () => void};

/** Formulario de corrección: una casilla por pregunta guardada, con las mismas opciones del formulario. */
function CorrectionForm({survey, answers, draft, setDraft, saving, onCancel, onSave}: FormProps) {
  const questions = editableQuestions(survey.definition).filter(q => q.type !== 'geopoint');
  const valueOf = (q: SurveyQuestion) => q.name in draft ? draft[q.name] : answers[q.name];
  const set = (name: string, value: unknown) => setDraft({...draft, [name]: value});
  return <form className="space-y-3 rounded-xl border border-cyan-900 p-3" onSubmit={event => { event.preventDefault(); onSave(); }}>
    <p className="text-xs font-semibold text-cyan-200">Corregir datos del envío</p>
    {questions.map(q => {
      const value = valueOf(q);
      const options = questionOptions(q);
      const label = displayLabel(q);
      if (q.type === 'multiple') {
        const selected = Array.isArray(value) ? value.map(String) : [];
        return <fieldset key={q.name} className="text-xs"><legend className="text-slate-400">{label}</legend>
          {options.map(option => <label key={option.value} className="flex items-start gap-2 py-0.5"><input type="checkbox" className="mt-0.5" checked={selected.includes(option.value)}
            onChange={() => set(q.name, selected.includes(option.value) ? selected.filter(item => item !== option.value) : [...selected, option.value])}/>{option.label}</label>)}
        </fieldset>;
      }
      const text = value === null || value === undefined ? '' : String(value);
      return <label key={q.name} className="block text-xs text-slate-400">{label}
        {options.length ? <select className={'mt-1 ' + input} value={text} onChange={event => set(q.name, event.target.value)}>
          <option value="">Sin respuesta</option>{options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
        : q.type === 'paragraph' ? <textarea className={'mt-1 ' + input} rows={3} value={text} onChange={event => set(q.name, event.target.value)}/>
        : <input className={'mt-1 ' + input} value={text} type={q.type === 'integer' || q.type === 'decimal' ? 'number' : q.type === 'date' ? 'date' : 'text'}
            step={q.type === 'decimal' ? 'any' : undefined} onChange={event => set(q.name, event.target.value)}/>}
      </label>;
    })}
    <p className="text-[11px] text-slate-500">Los nombres, documentos y teléfonos no se guardan en la plataforma por protección de datos; esos se corrigen en Kobo. Lo que corrija aquí se conserva aunque vuelva a sincronizar.</p>
    <div className="flex flex-wrap gap-2"><button type="submit" className={button} disabled={saving || !Object.keys(draft).length}>{saving ? 'Guardando…' : 'Guardar corrección'}</button>
      <button type="button" className={button} disabled={saving} onClick={onCancel}>Cancelar</button></div>
  </form>;
}

/** El administrador global ve en Análisis encuestas de todas las organizaciones; el mapa muestra solo las de la organización activa. */
function OtherOrganizations({surveys, tenants, onSelectTenant, empty}: {surveys: StoredSurvey[]; tenants: Tenant[]; onSelectTenant?: (tenant: Tenant) => void; empty: boolean}) {
  const groups = [...new Set(surveys.map(item => item.tenantId))].map(id => ({id, tenant: tenants.find(item => item.tenantId === id), items: surveys.filter(item => item.tenantId === id)}));
  return <div className="space-y-2 rounded-lg border border-cyan-800 bg-cyan-950/30 p-3 text-xs text-cyan-100">
    <p>{empty ? 'Las encuestas que ve en Análisis pertenecen a otra organización.' : 'También hay encuestas en otras organizaciones.'} El mapa muestra las de la organización activa; cambie de organización para verlas aquí.</p>
    {groups.map(group => <div key={group.id} className="flex flex-wrap items-center justify-between gap-2 rounded bg-slate-950 p-2">
      <span className="min-w-0 break-words"><strong>{group.tenant?.name || 'Organización'}</strong> · {group.items.map(item => item.title).join(', ')}</span>
      {group.tenant && onSelectTenant && <button className={button} onClick={() => onSelectTenant(group.tenant!)}>Ver en el mapa</button>}
    </div>)}
  </div>;
}
