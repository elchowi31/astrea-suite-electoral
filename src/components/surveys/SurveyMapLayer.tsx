import {MapCloseUp} from '../MapCloseUp';
import {displayGroups} from '../../lib/pointGroups';
import {MapSurveyNames} from './MapSurveyNames';
import {BackToRecords} from '../PointRecordList';
import React, {useEffect, useMemo, useState} from 'react';
import {ChevronLeft, ChevronRight, ClipboardList, X} from 'lucide-react';
import type {Tenant, UserProfile} from '../../types';
import {operatesSurveys} from '../../lib/surveyAccess';
import {SURVEY_STATUS_LABELS, canCorrectSurvey, saveSurveyCorrection, subscribeSurveyResponses, subscribeSurveys, type StoredSurvey} from '../../lib/surveyStore';
import {useSurveyGps} from './useSurveyGps';
import {correctMappedAnswers, correctedFields, editableQuestions} from '../../lib/surveyCorrections';
import {questionOptions, type SurveyAnswer, type SurveyQuestion, type SurveyResponse, type SurveySource} from '../../lib/surveys';
import {ALL_SEGMENTS, CHANNELS, analyzeSurvey, displayLabel, prepareSurvey, type Segments} from '../../lib/surveyAnalytics';
import {ALL_SURVEYS, PAVING_MAP_ID, PAVING_MAP_TITLE, pavingCoverage, surveyMapScope, combineSurveyPoints, hiddenLocationQuestions, locationQuestions, matchesMapSurvey, pointsAtSameLocation, submissionFields, submissionTime, surveyMapPoints} from '../../lib/surveyMap';
import {googleLocationUrl, type Coordinate, type TerritoryPoint} from '../../lib/territorialMaps';
import {koboStatus, type KoboStatus} from '../../lib/koboApi';
import {usePavingLive} from './usePavingLive';

const input = 'min-h-11 w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-200';
const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';

export const canMapSurveys = (user: Pick<UserProfile, 'role'>, readOnly: boolean) => !readOnly && operatesSurveys(user.role);

type Analysis = ReturnType<typeof analyzeSurvey>;
type Base = ReturnType<typeof prepareSurvey>;

/**
 * Estado de la capa. Por omisión muestra todas las encuestas de la organización a la vez (cada una con su color),
 * como espejo de Análisis › Encuestas. Al elegir una sola se habilitan los filtros por respuesta.
 */
export function useSurveyMapLayer(home: string, user: UserProfile, enabled: boolean, initialTenant?: string, initialSurveyId?: string) {
  const [allSurveys, setSurveys] = useState<StoredSurvey[]>([]);
  const [requested, setRequested] = useState(initialTenant || (initialSurveyId ? home : ''));
  const [surveyId, setSurveyId] = useState(initialSurveyId || ALL_SURVEYS);
  const [responses, setResponses] = useState<Record<string, SurveyResponse[]>>({});
  const [cached, setCached] = useState<Record<string, boolean>>({});
  const [listing, setListing] = useState(true);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [listError, setListError] = useState('');
  const [filters, setFilters] = useState<Segments>(ALL_SEGMENTS);
  const [locationField, setLocationField] = useState('');


  // Al cambiar de organización o de perfil se descarta todo lo anterior.
  useEffect(() => {
    setSurveys([]); setListing(true); setListError('');
    if (!enabled) return;
    return subscribeSurveys(home, user, items => {setSurveys(items); setListing(false);},
      message => {setSurveys([]); setListError(message); setListing(false);});
  }, [home, user.uid, user.role, user.assignedCandidateId, enabled]);
  const tenantId = surveyMapScope(allSurveys, home, requested, user.role === 'AdminGlobal');
  const [connection,setConnection] = useState<{scope:string;status:KoboStatus}|null>(null);
  const [retry,setRetry] = useState(0);
  const scope = enabled && user.role === 'AdminGlobal' && tenantId
    ? JSON.stringify([user.uid,tenantId,retry]) : '';
  useEffect(() => {
    let active = true;
    setConnection(null);
    if (scope) void koboStatus(tenantId).then(status => {
      if (active) setConnection({scope,status});
    });
    return () => { active=false; };
  },[scope,tenantId]);
  const status = scope && connection?.scope===scope ? connection.status : null;
  const checking = !!scope && !status;
  const pavingAvailable = status?.paving === true;
  const paving = surveyId === PAVING_MAP_ID;
  const live = usePavingLive(tenantId,paving && pavingAvailable,true);
  const report = paving && pavingAvailable ? live.report : null;
  const coverage = useMemo(()=>pavingCoverage(report?.summary.coverage || []),[report?.summary.coverage]);
  const pavingError = checking ? '' : pavingAvailable ? live.error
    : status?.error || 'La encuesta elegida no está disponible en esta organización.';
  useEffect(() => {
    if (enabled && !listing && !requested && allSurveys.some(item=>item.tenantId===tenantId)) setRequested(tenantId);
  }, [enabled, listing, requested, tenantId, allSurveys]);
  const surveys = useMemo(() => allSurveys.filter(item => item.tenantId === tenantId), [allSurveys, tenantId]);
  const all = surveyId === ALL_SURVEYS;
  const survey = all || paving ? undefined : surveys.find(item => item.id === surveyId);
  const selected = useMemo(() => all ? surveys : survey ? [survey] : [], [all, surveys, survey]);
  // Una recepción puede reordenar las encuestas sin cambiar las suscripciones necesarias.
  const selectedKey = selected.map(item => item.id).sort().join('|');

  const chooseSurvey = (id:string, organization = tenantId) => {
    setRequested(organization); setSurveyId(id); setLocationField('');
    setFilters(previous => !paving && id!==PAVING_MAP_ID && organization && organization === tenantId
      ? {...ALL_SEGMENTS,from:previous.from,to:previous.to} : ALL_SEGMENTS);
  };
  useEffect(() => {
    setResponses({}); setErrors({}); setCached({});
    if (!enabled || !selected.length) return;
    const stops = selected.map(item => subscribeSurveyResponses(tenantId, item.id,
      rows => { setResponses(previous => ({...previous, [item.id]: rows})); setErrors(previous => { const {[item.id]: _, ...rest} = previous; return rest; }); },
      message => {
        setResponses(previous => {const {[item.id]: _, ...rest} = previous; return rest;});
        setErrors(previous => ({...previous, [item.id]: message}));
      },
      value => setCached(previous => previous[item.id] === value ? previous : {...previous, [item.id]: value})));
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

  const gps=useSurveyGps(tenantId,user.uid,results,enabled&&!paving);
  const combined = useMemo(() => combineSurveyPoints(gps.sources),[gps.sources]);
  const single = !all ? results[0] : undefined;
  const places = useMemo(() => paving ? displayGroups(coverage.markers,'',coverage.labels) : displayGroups(combined.points), [combined.points,paving,coverage]);
  const lastKobo = selected.filter(item => item.source === 'kobo' && item.lastSync)
    .map(item => Date.parse(item.lastSync!.at)).filter(Number.isFinite).sort((a,b) => b-a)[0];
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
    enabled, user, tenantId, surveys, allSurveys, survey, surveyId, setSurveyId:chooseSurvey, all, selected,
    gps, paving, pavingAvailable, coverage, report, checking, connectionError: status?.error,
    refresh: pavingAvailable ? live.refresh : () => setRetry(n=>n+1),
    listing, loading: paving ? checking || live.loading || (!report && !pavingError) : listing || selected.length > results.length,
    error: paving ? pavingError : listError || Object.values(errors)[0] || '',
    cached: selected.some(item => cached[item.id] !== false), lastKobo, places,
    base: single?.base ?? null, analysis: single?.analysis ?? null, channels, filters, setFilters,
    locationField: located.field, setLocationField, located, legend: combined.legend,
    entryFor: (pointId: string) => {
      const entry = combined.entries.get(pointId);
      const owner = entry && surveysById.get(entry.surveyId);
      if (!entry || !owner) return undefined;
      const field = (!all && located.field) || locationQuestions(owner.definition)[0]?.name || '';
      return {survey: owner, response: entry.response, field, flagged: flagged.has(owner.id + '|' + entry.response.id)};
    },
    points: enabled ? (paving ? coverage.markers : combined.points) : [],
  };
}

export type SurveyMapLayer = ReturnType<typeof useSurveyMapLayer>;

type PanelProps = {layer: SurveyMapLayer; onMarker:(point:TerritoryPoint)=>void; onSelect: (point: TerritoryPoint) => void; onFit: () => void; onLoad: (surveyId:string, tenantId:string) => void; tenants?: Tenant[]};

/** En modo de datos de prueba la capa no lee Firestore: se explica cómo verla en lugar de ocultar el botón. */
export function SurveyMapDemoNotice({onUseRealData}: {onUseRealData?: () => void}) {
  return <div className="space-y-3 text-xs text-slate-300">
    <p className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-amber-200">Está viendo datos de prueba. Las encuestas de Kobo, Google Forms y la app se muestran aquí con datos reales.</p>
    {onUseRealData && <button className={button} onClick={onUseRealData}>Usar datos reales</button>}
  </div>;
}

export function SurveyMapPanel({layer, onSelect, onMarker, onFit, onLoad, tenants = []}: PanelProps) {
  const {survey, base, analysis, filters, setFilters, located, all} = layer;
  const [limit,setLimit]=useState(80);
  useEffect(()=>{setLimit(80);},[layer.tenantId,layer.surveyId,layer.filters,layer.locationField]);
  const [query, setQuery] = useState('');
  const searching = query.trim().length > 0;
  const orgName = (id:string) => tenants.find(t => t.tenantId === id)?.name || 'Organización';
  const organizations = [...new Set([layer.tenantId,...layer.allSurveys.map(item => item.tenantId),
    ...tenants.filter(t=>t.active).map(t=>t.tenantId)])];
  // Una organización con solo el proyecto de Kobo puede no tener encuestas guardadas en Firestore.
  const municipal = {id:PAVING_MAP_ID,tenantId:layer.tenantId,title:PAVING_MAP_TITLE};
  const catalog = layer.pavingAvailable ? [municipal,...layer.allSurveys] : layer.allSurveys;
  const matches = catalog.filter(item => matchesMapSurvey(item.title, orgName(item.tenantId), query));
  const [field, setField] = useState('');
  useEffect(() => setField(''), [layer.surveyId,layer.tenantId]);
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

  return <div className="min-w-0 space-y-3 break-words">
    <label className="block text-xs">Buscar encuesta
      <input type="search" className={'mt-1 ' + input} placeholder="Nombre de la encuesta u organización" value={query} onChange={e => setQuery(e.target.value)}/>
    </label>
    {(layer.listing || layer.checking) && <p role="status" className="text-xs">Buscando encuestas…</p>}
    {searching && !layer.listing && !layer.checking && !layer.error && !matches.length && <p role="status" className="text-xs">No hay encuestas que coincidan con la búsqueda.</p>}
    {searching && matches.map(item => <button key={item.id} type="button" className={button + ' flex w-full flex-col gap-1 text-left'} onClick={() => {setQuery(''); onLoad(item.id,item.tenantId);}}>
      {layer.user.role === 'AdminGlobal' && <span className="text-slate-400">{orgName(item.tenantId)}</span>}
      <span className="break-words">{item.title}</span><span className="text-cyan-300">Cargar en el mapa</span>
    </button>)}
    {layer.error && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{layer.error}</p>}
    {!layer.paving && layer.connectionError && <button type="button" className={button} onClick={()=>layer.refresh()}>Reintentar conexión con Kobo</button>}
    {!searching && layer.user.role === 'AdminGlobal' && organizations.length > 1 &&
      <label className="block text-xs">Organización de las encuestas
        <select aria-label="Organización de las encuestas" className={'mt-1 ' + input} value={layer.tenantId}
          onChange={event => layer.setSurveyId(ALL_SURVEYS, event.target.value)}>
          {organizations.map(id => <option key={id} value={id}>{orgName(id)}</option>)}
        </select>
      </label>}
    {!searching && <label className="block min-w-0 text-xs">Encuesta por título
      <select aria-label="Encuesta en el mapa" className={'mt-1 max-w-full truncate ' + input} value={layer.surveyId}
        onChange={event => onLoad(event.target.value,layer.tenantId)}>
        <option value={ALL_SURVEYS}>Todas las encuestas guardadas ({layer.surveys.length})</option>
        {layer.pavingAvailable && <option value={PAVING_MAP_ID}>{PAVING_MAP_TITLE}</option>}
        {!all && !survey && !(layer.paving && layer.pavingAvailable) && <option value={layer.surveyId} disabled>
          {layer.checking || layer.listing ? 'Consultando…' : 'Encuesta no disponible'}
        </option>}
        {layer.surveys.map(item => <option key={item.id} value={item.id}>{item.title} · {CHANNELS[item.source] || item.source} · {SURVEY_STATUS_LABELS[item.status]}</option>)}
      </select>
    </label>}
    {!layer.listing && !layer.checking && !layer.pavingAvailable && !layer.surveys.length && !layer.error && !searching && <p className="text-xs text-slate-400">No hay encuestas disponibles para su perfil en esta organización.</p>}
    {!layer.listing && !all && !survey && !layer.paving && !layer.error && <p className="text-xs text-amber-200">La encuesta elegida ya no está disponible en este perfil.</p>}
    {layer.pavingAvailable && !searching && all && <button type="button" className={button+' min-h-11 w-full text-left'}
      onClick={()=>onLoad(PAVING_MAP_ID,layer.tenantId)}>
      {PAVING_MAP_TITLE}<span className="block text-cyan-300">Ver cobertura por separado</span>
    </button>}
    {layer.paving && !searching && !layer.checking && <section className="space-y-2 rounded-xl border border-cyan-900 bg-slate-900 p-3 text-xs text-slate-200">
      {layer.pavingAvailable && <h4 className="font-semibold text-cyan-200">{PAVING_MAP_TITLE}</h4>}
      {layer.loading && <p role="status">Consultando Kobo…</p>}
      {layer.report && <>
        <p className="text-slate-300">Última consulta · {new Date(layer.report.asOf).toLocaleString('es-CO',
          {dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'})} (Bogotá)</p>
        {!layer.report.deployed && <p className="text-amber-200">La recolección está inactiva en Kobo.</p>}
        <p role="status">{layer.coverage.count ? <strong className="text-cyan-200">{layer.coverage.count} {layer.coverage.count===1?'visita':'visitas'} con GPS en {layer.coverage.zones} {layer.coverage.zones===1?'zona':'zonas'}</strong>
          : !layer.report.gps ? 'El formulario aún no tiene un campo GPS.'
          : !layer.report.summary.received ? 'Aún no hay envíos de Kobo. El mapa se actualizará al llegar la primera visita con GPS.'
          : 'Aún no hay visitas de campo con ubicación GPS válida.'}</p>
        <PointTotals layer={layer} onMarker={onMarker}/>
        <p>El número suma las visitas de la zona de 1,1 km por lado. Un punto sin número representa una visita. Toque un punto para consultar el desglose por GPS.</p>
        {layer.coverage.unverified>0&&<p className="text-amber-200">{layer.coverage.unverified} sin GPS original verificable. Se incluyen en el total de su zona.</p>}
      </>}
      <div className="flex flex-wrap gap-2">
        <button type="button" className={button+' min-h-11'} disabled={layer.loading} onClick={()=>layer.refresh()}>{layer.error?'Reintentar':'Actualizar'}</button>
        {!!layer.points.length && <button type="button" className={button+' min-h-11'} onClick={onFit}>Ver zonas</button>}
      </div>
    </section>}
    {shown && !searching && <>
        <div className="grid grid-cols-2 gap-2">
          <label className="text-xs">Desde<input type="date" aria-label="Envíos desde" max={filters.to || undefined} className={'mt-1 ' + input} value={filters.from} onChange={event => setFilters({...filters, from: event.target.value})}/></label>
          <label className="text-xs">Hasta<input type="date" aria-label="Envíos hasta" min={filters.from || undefined} className={'mt-1 ' + input} value={filters.to} onChange={event => setFilters({...filters, to: event.target.value})}/></label>
        </div>
      {(filters.from || filters.to) && <button className={button} onClick={() => setFilters({...filters,from:'',to:''})}>Todas las fechas</button>}
      {layer.loading && !layer.error && <p role="status" className="text-xs">Cargando envíos…</p>}
      {!layer.loading && !layer.error && <div role="status" className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        <p className={layer.cached ? 'text-amber-200' : 'text-emerald-300'}>{layer.cached ? 'Datos guardados en el dispositivo. Esperando confirmación del servidor.' : 'Conectado a Astrea · Actualización automática'}</p>
        {layer.lastKobo !== undefined && <p>Última carga de Kobo · {new Date(layer.lastKobo).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'})}</p>}
        <p><strong className="text-rose-200">{located.points.length} {located.points.length===1?'envío':'envíos'} con GPS</strong> · {layer.places.markers.length} {layer.places.markers.length===1?'marcador':'marcadores'} · {located.missing} sin ubicación · {located.outside} fuera del filtro</p>
        <PointTotals layer={layer} onMarker={onMarker}/>
        <p className="text-slate-300">Cada número suma los envíos de un punto aproximado. Pueden ser GPS distintos. Toque el punto para ver la lista y abrir cada ficha.</p>
        {layer.gps.checking?<p role="status">Comparando coordenadas con Kobo…</p>:layer.gps.unverified>0&&<p className="text-amber-200">
          {layer.gps.unverified} sin GPS original verificable. Se incluyen en el total de su zona.
        </p>}
        {layer.gps.failed&&<button type="button" className={button} onClick={layer.gps.retry}>Reintentar comparación</button>}
        <button type="button" className={button + ' w-full'} disabled={!located.points.length} onClick={onFit}>Cargar en el mapa</button>
      </div>}
      {survey && !geopoints.length && !hiddenGeopoints.length && <p className="rounded-lg border border-slate-700 p-3 text-xs text-slate-300">Esta encuesta no tiene una pregunta de «Ubicación GPS». Sus envíos no se pueden situar en el mapa; agregue un campo <code>geopoint</code> (o la ubicación automática <code>start-geopoint</code>) en Kobo y vuelva a sincronizar.</p>}
      {hiddenGeopoints.length > 0 && <p role="alert" className="rounded-lg border border-amber-700 bg-amber-950/40 p-3 text-xs text-amber-200">{hiddenGeopoints.map(q => '«' + displayLabel(q) + '»').join(', ')} está marcada como dato personal, por eso sus envíos no se guardan con ubicación ni aparecen aquí. Para verlos, quite esa marca en Análisis › Encuestas y sondeos › editar encuesta y vuelva a sincronizar con Kobo. Se guardará una ubicación aproximada (unos 100 m).</p>}
      {withoutLocation.length > 0 && <p className="text-[11px] text-slate-400">Sin pregunta de ubicación: {withoutLocation.map(item => item.title).join(', ')}.</p>}
      {geopoints.length > 1 && <label className="block text-xs">Ubicación usada
        <select aria-label="Pregunta de ubicación" className={'mt-1 ' + input} value={layer.locationField} onChange={event => layer.setLocationField(event.target.value)}>
          {geopoints.map(q => <option key={q.name} value={q.name}>{displayLabel(q)}</option>)}
        </select></label>}
      {all && layer.legend.length > 1 && <ul aria-label="Encuestas en el mapa" className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        {layer.legend.map(item => <li key={item.surveyId}><button className="flex w-full items-center gap-2 rounded px-1 py-1 text-left hover:bg-slate-800" onClick={() => layer.setSurveyId(item.surveyId)}>
          <span aria-hidden className="inline-block h-3 w-3 shrink-0 rounded-full" style={{background: item.color}}/>
          <span className="min-w-0 flex-1 break-words">{item.title}</span><span className="text-slate-400">{item.count}</span></button></li>)}
        <li className="pt-1 text-[11px] text-slate-500">Toque una encuesta para verla sola y filtrar por sus respuestas.</li>
      </ul>}

      <details open className="space-y-3 rounded-xl border border-rose-900/70 p-3">
        <summary className="text-sm font-semibold text-rose-200">Filtrar envíos</summary>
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

      {!layer.loading && <div className="space-y-1 rounded-xl bg-slate-900 p-3 text-xs">
        <p className="text-[11px] text-slate-400">Como en el tablero gerencial, se retiran las pruebas y se conserva el envío más reciente de cada hogar ({located.excluded} de prueba, {located.duplicates} repetidos). La ubicación es aproximada (unos 100 m).</p>
      </div>}
      <button className={button} disabled={!located.points.length} onClick={onFit}>Encuadrar envíos</button>
      <div className="space-y-2">
        {located.points.slice(0, limit).map(point => <button key={point.id} className="block w-full rounded-lg bg-slate-900 p-3 text-left text-xs hover:bg-slate-800" onClick={() => onSelect(point)}>
          <strong className="flex items-center gap-2 break-words">{all && <span aria-hidden className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{background: point.color}}/>}{all ? point.name : point.municipality || 'Envío'}</strong><span className="text-slate-400">{point.subtitle}</span></button>)}
        {located.points.length>limit&&<button type="button" className={button+' w-full min-h-11'} onClick={()=>setLimit(n=>n+80)}>Ver más envíos · {limit} de {located.points.length}</button>}
      </div>
    </>}
  </div>;
}

function PointTotals({layer,onMarker}:Pick<PanelProps,'layer'|'onMarker'>){
  const {markers,labels,total,singles}=layer.places;
  if(!total)return null;
  return <details className="rounded-lg border border-slate-700 bg-slate-950/60 text-xs">
    <summary className="cursor-pointer p-2.5 font-semibold text-cyan-200">
      Ver conteo por punto
      <span className="mt-1 block font-normal tabular-nums text-slate-200">{total-singles} en puntos numerados + {singles} individuales = {total}</span>
    </summary>
    <div className="max-h-60 divide-y divide-slate-800 overflow-auto overscroll-contain px-2">
      {markers.map((p,i)=><button type="button" key={p.id} className="flex min-h-11 w-full items-center gap-2 py-1 text-left hover:bg-slate-800" onClick={()=>onMarker(p)}>
        <span className="flex-1">Punto {i+1}<span className="block text-[11px] tabular-nums text-slate-400">{p.latitude}, {p.longitude}</span></span>
        <b className="text-cyan-100">{labels[p.id]} {layer.paving?(labels[p.id]==='1'?'visita':'visitas'):(labels[p.id]==='1'?'envío':'envíos')}</b><ChevronRight size={14}/>
      </button>)}
    </div>
  </details>;
}

type CardProps = {
  onBackToList?:()=>void;
  onCloseUp?:()=>void;
  layer: SurveyMapLayer; point: TerritoryPoint; onSelect: (point: TerritoryPoint) => void; onClose: () => void;
  /** Corrección de ubicación: el mapa entrega el punto tocado mientras `placing` está activo. */
  placing?: boolean; onPlacing?: (active: boolean) => void; picked?: Coordinate | null;
};

export function SurveySubmissionCard({layer, point, onSelect, onClose, onCloseUp, onBackToList, placing = false, onPlacing, picked}: CardProps) {
  const entry = layer.entryFor(point.id);
  const survey = entry?.survey, response = entry?.response;
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState<Record<string, unknown>>({});
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');
  useEffect(() => { setEditing(false); setDraft({}); setNotice(''); onPlacing?.(false); }, [point.id]);
  const allowed = !!survey && !!response && response.source !== 'app' && canCorrectSurvey(layer.user, survey);
  const save = async (edits: Record<string, unknown>) => {
    if (!survey || !response) return;
    setSaving(true); setNotice('');
    try {
      const result = await correctMappedAnswers(survey.definition, response.answers, edits,survey.tenantId);
      if (!result.changed.length) { setNotice('No hay cambios para guardar.'); return; }
      await saveSurveyCorrection(survey, response.id, result.answers);
      setEditing(false); setDraft({}); onPlacing?.(false);
      setNotice('Corrección guardada en Firestore. Una nueva sincronización con Kobo no la reemplaza.');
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
  const group=layer.places.byId.get(point.id);
  const sameSpot=group?.members || [point];
  const exact=pointsAtSameLocation(sameSpot,point);
  const index = sameSpot.findIndex(item => item.id === point.id);
  if (!survey || !response) return null;
  const flagged = entry.flagged;
  return <article aria-label="Ficha del envío de encuesta" className="flex max-h-full flex-col overflow-hidden rounded-2xl border border-slate-600 bg-slate-900 text-slate-200 shadow-2xl">
    <header className="flex items-start gap-3 border-b border-slate-700 p-4">
      <ClipboardList className="mt-1 shrink-0 text-rose-300" size={20}/>
      <div className="min-w-0 flex-1">
        <MapSurveyNames layer={layer} ids={[point.id]}>{({names})=>
          <p className="break-words text-sm font-semibold text-rose-300">{names.get(point.id)||('Envío '+(index+1))}</p>}
        </MapSurveyNames>
        <h3 className="mt-1 break-words text-lg font-bold text-white">{survey.title}</h3>
        <p className="mt-1 text-xs text-slate-400">{CHANNELS[response.source] || response.source} · {submissionTime(response)}</p>
      </div>
      <button className="rounded-lg p-2 hover:bg-slate-700" aria-label="Cerrar ficha del envío" onClick={onClose}><X size={20}/></button>
    </header>
    <div className="min-h-0 space-y-4 overflow-auto overscroll-contain p-4">
      {sameSpot.length>1&&onBackToList&&!editing&&!placing&&!saving&&<BackToRecords count={sameSpot.length} onClick={onBackToList}/>}
      {sameSpot.length > 1 && !editing&&!placing&&!saving&&<div className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 p-2 text-xs">
        <button className={button} aria-label="Envío anterior en este punto" disabled={index <= 0} onClick={() => onSelect(sameSpot[index - 1])}><ChevronLeft size={14}/></button>
        <span>{index + 1} de {sameSpot.length} envíos en este punto</span>
        <button className={button} aria-label="Envío siguiente en este punto" disabled={index >= sameSpot.length - 1} onClick={() => onSelect(sameSpot[index + 1])}><ChevronRight size={14}/></button>
      </div>}
      {flagged && <p className="rounded-lg border border-amber-700 p-2 text-xs text-amber-200">Este envío tiene una inconsistencia en los totales declarados. Revíselo en el tablero gerencial.</p>}
      <div className="text-xs"><p className="font-mono text-rose-200">{point.latitude}, {point.longitude}</p><p className="mt-1 text-[11px] text-slate-400">Ubicación aproximada (unos 100 m). {point.gpsKey?.startsWith('individual:')?(layer.gps.checking?'Comparando GPS…':'GPS original sin verificar.'):(exact.length>1?exact.length+' envíos comparten el GPS original.':'No hay otro envío confirmado con el mismo GPS.')}</p>
        {onCloseUp&&!editing&&!placing&&!saving&&<div className="mt-2"><MapCloseUp onClick={onCloseUp}/></div>}
        <a className={button + ' mt-2 inline-block'} href={googleLocationUrl(point)} target="_blank" rel="noreferrer">Ver en Google Maps ↗</a>
        {allowed && entry.field && <div className="mt-3 space-y-2 rounded-lg border border-slate-700 p-2">
          {!placing ? <button className={button} disabled={saving} onClick={() => { setNotice(''); onPlacing?.(true); }}>Corregir ubicación en el mapa</button> : <>
            <p className="text-amber-200">{picked ? `Nueva ubicación: ${picked.latitude.toFixed(3)}, ${picked.longitude.toFixed(3)}` : 'Toque en el mapa el lugar correcto del envío.'}</p>
            <div className="flex flex-wrap gap-2">
              <button className={button} disabled={!picked || saving} onClick={() => picked && void save({[entry.field]: `${picked.latitude} ${picked.longitude}`})}>Guardar ubicación</button>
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
      <p className="text-[11px] text-slate-500">El nombre solo se consulta con autorización vigente para visitas. La ficha omite documento, teléfono, firma y dirección.</p>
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
