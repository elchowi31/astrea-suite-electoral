import {visibleLivePositions} from '../lib/livePosition';
import {BackToRecords,PointRecordList} from './PointRecordList';
import {MapSurveyNames} from './surveys/MapSurveyNames';
import {displayGroups} from '../lib/pointGroups';
import {MapCloseUp} from './MapCloseUp';
import {LeaderLocationDialog} from './LeaderLocationDialog';
import {PageReportMenu,usePageReport,type PageReport} from './PageReports';
import {CHANNELS} from '../lib/surveyAnalytics';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Bus, MapPin, Navigation, Route, Users, X, ArrowLeft, SlidersHorizontal, Store, ClipboardList, Gift } from 'lucide-react';
import {createPortal} from 'react-dom';
import {GeographicFeatureCard} from './GeographicFeatureCard';
import {mapTeams,matchesMapTeam} from '../lib/mapTeams';
import { isTrackingAdministrator } from '../lib/trackingPermissions';
import type { Candidate, Leader, Tenant, TransportVehicle, UserProfile, UserRole } from '../types';
import { filterLeadersByScope, filterVehiclesByScope } from '../lib/permissions';
import { ASTREA_CENTER, calculateRoadRoute, currentDeviceLocation, googleDirectionsUrl, googleLocationUrl,
  groupMapMarkers,pointsAtSameLocation,territoryPoints, type Coordinate, type RouteStop, type TerritorialRoute, type TerritoryPoint } from '../lib/territorialMaps';
import { saveTerritorialLocation, saveVehicleRoute } from '../lib/mapPersistence';
import {MapStyleButtons,useMapStyle} from './common/MapStyle';
import { SatelliteRadarCanvas } from './SatelliteRadarCanvas';
import { GoogleTerritorialMap } from './GoogleTerritorialMap';
import { GeographicImportPanel } from './GeographicImportPanel';
import { subscribeToCollection } from '../lib/firebase';
import { importedPoints, layerCoordinates, geographicFeatureMatches, geographicProperty, type GeographicLayer,type GeographicImportDraft } from '../lib/geographicImport';
import {useTeamPositions} from './useTeamPositions';
import {useRouteTracking} from './RouteTrackingProvider';
import {teamLocations} from '../lib/teamLocations';
import {TeamLocationList} from './TeamLocationList';
import {canEditElectoralData} from '../lib/electoralTeam';
import {EMPTY_GEOGRAPHIC_FILTERS,geographicAttributes,geographicFilterOptions,matchesGeographicAttributes,geographicKml,type GeographicFilters} from '../lib/geographicAttributes';
import {downloadText} from '../lib/statisticalData';
import {canMapSurveys,SurveyMapDemoNotice,SurveyMapPanel,SurveySubmissionCard,useSurveyMapLayer} from './surveys/SurveyMapLayer';
import {operatesSurveys} from '../lib/surveyAccess';
import {ALL_SURVEYS,PAVING_MAP_TITLE} from '../lib/surveyMap';
import {canMapDraws,filters as prizeFilters,RewardMapCard,RewardMapPanel,useRewardMapLayer} from './RewardMapLayer';

type MapMode = 'layers' | 'surveys' | 'draws';
type Drawer = MapMode | 'filters' | 'teams' | 'tools';
const EMPTY_LAYERS:GeographicLayer[] = [];

interface Props {
  candidates?:Candidate[]; tenants?:Tenant[]; initialSurveyTenant?:string; initialSurveyId?:string; onExit?:()=>void;onUseRealData?:(draft?:GeographicImportDraft)=>void;initialImport?:GeographicImportDraft;onImportRestored?:()=>void;
  leaders?: Leader[]; vehicles?: TransportVehicle[]; tenantName?: string;
  tenantId: string; currentUser: UserProfile; userRole: UserRole; members?:UserProfile[]; readOnly?: boolean; onOpenTracking?: (routeId?:string) => void;
}
const input = 'w-full min-w-0 rounded-lg border border-slate-700 bg-slate-950 p-2.5 text-xs text-slate-200';
const button = 'rounded-lg border border-slate-700 bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-700 disabled:opacity-40';
const section = 'rounded-2xl border border-slate-800 bg-slate-900 p-4 sm:p-5';
const EMPTY_GEOMETRY: Coordinate[] = [];
export const TerritorialMapView: React.FC<Props> = ({ candidates=[],tenants=[],initialSurveyTenant,initialSurveyId,onExit,onUseRealData,initialImport,onImportRestored,leaders = [], vehicles = [], members=[], tenantName = 'Organización', tenantId, currentUser, userRole, readOnly = false, onOpenTracking }) => {
  const scopedLeaders = useMemo(() => filterLeadersByScope(leaders, currentUser, userRole, tenantId), [leaders, currentUser, userRole, tenantId]);
  const scopedVehicles = useMemo(() => filterVehiclesByScope(vehicles, currentUser, userRole, tenantId), [vehicles, currentUser, userRole, tenantId]);
  const [geographicLayers,setGeographicLayers]=useState<GeographicLayer[]>([]);const [hiddenLayers,setHiddenLayers]=useState<Set<string>>(new Set());
  const [previewLayers,setPreviewLayers]=useState<GeographicLayer[]>([]);
  useEffect(()=>{setGeographicLayers([]);return readOnly?undefined:subscribeToCollection<GeographicLayer>('capas_geograficas',setGeographicLayers,[],tenantId);},[tenantId,readOnly]);
  const shownLayers=useMemo(()=>[...geographicLayers,...previewLayers].filter(layer=>!hiddenLayers.has(layer.importId)),[geographicLayers,previewLayers,hiddenLayers]);
  const tracking=useRouteTracking(), live=useTeamPositions(currentUser,tenantId,!readOnly);
  const administrator=isTrackingAdministrator(currentUser)&&!readOnly;
  const livePositions=useMemo(()=>visibleLivePositions(tenantId,tracking.routes,live.positions,live.now),[tenantId,tracking.routes,live.positions,live.now]);
  const teamMembers=useMemo(()=>currentUser.tenantId===tenantId?[currentUser,...members.filter(u=>u.uid!==currentUser.uid)]:members,[currentUser,members,tenantId]);
  const teams=useMemo(()=>teamLocations({viewer:administrator?currentUser:null,tenantId,leaders:scopedLeaders,vehicles:scopedVehicles,members:teamMembers,positions:livePositions,routes:tracking.routes,now:live.now}),[administrator,currentUser,tenantId,scopedLeaders,scopedVehicles,teamMembers,livePositions,tracking.routes,live.now]);
  const teamRows=useMemo(()=>mapTeams({viewer:currentUser,tenantId,leaders:scopedLeaders,members:teamMembers,positions:livePositions,teams,now:live.now}),[currentUser,tenantId,scopedLeaders,teamMembers,livePositions,teams,live.now]);
  const points = useMemo(() => [...(administrator?teamRows.flatMap(row=>row.point?[row.point]:[]):territoryPoints(scopedLeaders, scopedVehicles)),...importedPoints(shownLayers)], [administrator,teamRows,scopedLeaders, scopedVehicles,shownLayers]);
  const surveysAvailable=operatesSurveys(currentUser.role);
  const drawsAvailable=canMapDraws(currentUser,readOnly);
  const initialMode:MapMode=(initialSurveyTenant!==undefined || !!initialSurveyId) && surveysAvailable && !initialImport ? 'surveys' : 'layers';
  // Cerrar las opciones deja la vista activa. La organización del archivo nunca cambia al buscar una encuesta.
  const [mode,setMode]=useState<MapMode>(initialMode);
  const [drawer,setDrawer]=useState<Drawer|null>(initialImport?'layers':initialMode==='surveys'?'surveys':null);
  const businessMode=mode==='layers';
  const surveying=mode==='surveys';
  const surveyLayer=useSurveyMapLayer(tenantId,currentUser,surveying && canMapSurveys(currentUser,readOnly),initialSurveyTenant,initialSurveyId);
  const rewards=useRewardMapLayer(mode==='draws',currentUser,readOnly,tenantId,tenants);
  const visibleTenantId=surveying?surveyLayer.tenantId:mode==='draws'?rewards.draw?.tenantId:tenantId;
  const visibleTenant=tenants.find(t=>t.tenantId===visibleTenantId)?.name || tenantName;
  const [pendingSurvey,setPendingSurvey]=useState(initialSurveyId||'');
  const [listingPoint,setListingPoint]=useState(false);
  const [surveyPointId,setSurveyPointId]=useState('');
  const [surveyPlacing,setSurveyPlacing]=useState(false),[surveyPicked,setSurveyPicked]=useState<Coordinate|null>(null);
  const [candidate,setCandidate]=useState('all'),[leader,setLeader]=useState('all'),[source,setSource]=useState('all');
  const [businessFilters,setBusinessFilters]=useState<GeographicFilters>({...EMPTY_GEOGRAPHIC_FILTERS});
  const businessOptions=useMemo(()=>geographicFilterOptions(shownLayers),[shownLayers]);
  const [featureRef,setFeatureRef]=useState<{layerId:string;featureId:string}|null>(null),[placing,setPlacing]=useState(false);
  const [municipality, setMunicipality] = useState('todos'); const [zone, setZone] = useState('todos');
  const [type, setType] = useState('all'); const [search, setSearch] = useState('');
  const [view,setView]=useMapStyle();
  const locatedLeaders=useMemo(()=>new Set(scopedLeaders.filter(l=>l.latitude!=null&&l.longitude!=null).map(l=>l.id)),[scopedLeaders]);
  const [editingLeader,setEditingLeader]=useState('');
  const leaderToLocate=administrator&&drawer==='teams'&&editingLeader
    ?scopedLeaders.find(row=>row.id===editingLeader&&row.tenantId===tenantId):undefined;
  const [selectedId, setSelectedId] = useState(''); const [picked, setPicked] = useState<Coordinate | null>(null);
  const [pickedSource, setPickedSource] = useState<'GPS' | 'Mapa'>('Mapa');
  const [focus, setFocus] = useState<(Coordinate & {close?:boolean}) | null>(null); const [recordId, setRecordId] = useState('');
  const [busy, setBusy] = useState(false); const [message, setMessage] = useState('');
  const mounted = useRef(true);
  const gpsRequest=useRef(0);
  const mapPanel = useRef<HTMLDivElement>(null);
  const layersPanel=useRef<HTMLDivElement>(null),plannerPanel=useRef<HTMLElement>(null);
  const [mapSelection,setMapSelection]=useState<{label:string;coordinates:Coordinate[];kind:'layer'|'route'|'team'}|null>(null);
  const revealMap=()=>requestAnimationFrame(()=>{mapPanel.current?.scrollIntoView({block:'start',behavior:'instant'});mapPanel.current?.focus({preventScroll:true});});
  const clearFilters=()=>{setMunicipality('todos');setZone('todos');setType('all');setSearch('');setCandidate('all');setLeader('all');setSource('all');setBusinessFilters({...EMPTY_GEOGRAPHIC_FILTERS});};
  const viewLayer=(parts:GeographicLayer[])=>{const coordinates=layerCoordinates(parts);if(!coordinates.length)return;setHiddenLayers(previous=>{const next=new Set(previous);next.delete(parts[0].importId);return next;});clearFilters();setFocus({...coordinates[0]});setMapSelection({label:`Capa: ${parts[0].name} · ${parts[0].filename}`,coordinates,kind:'layer'});revealMap();};
  const viewRoute=(saved:TerritorialRoute)=>{setType('all');changeStops(saved.stops);setRoute(saved);setRouteName(saved.name);setFocus({...saved.geometry[0]});setMapSelection({label:`Ruta: ${saved.name}`,coordinates:[...saved.geometry],kind:'route'});revealMap();};
  const [stops, setStops] = useState<RouteStop[]>([]); const [stopChoice, setStopChoice] = useState('');
  const [route, setRoute] = useState<TerritorialRoute | null>(null); const [routeName, setRouteName] = useState('');
  const [routeVehicleId, setRouteVehicleId] = useState(''); const [routing, setRouting] = useState(false);
  const routeRequest = useRef<AbortController | null>(null);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; routeRequest.current?.abort(); }; }, []);
  const filteredTeams=useMemo(()=>teamRows.filter(row=>matchesMapTeam(row,candidate,leader,source)
    &&(type==='all'||type==='team'||row.kind===type)&&(municipality==='todos'||row.point?.municipality===municipality)
    &&(zone==='todos'||row.point?.subtitle===zone)&&`${row.name} ${row.description} ${row.point?.municipality||''}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es').trim())),[teamRows,candidate,leader,source,type,municipality,zone,search]);
  const allowedTeamPoints=new Set(filteredTeams.flatMap(row=>row.point?[row.point.id]:[]));
  const displayLayers=useMemo(()=>type!=='all'&&type!=='import'?[]:shownLayers.map(layer=>({...layer,features:layer.features.filter(feature=>geographicFeatureMatches(feature,search)&&matchesGeographicAttributes(feature,businessFilters)
    &&(municipality==='todos'||geographicProperty(feature,['municipio','municipality'])===municipality)
    &&(zone==='todos'||(geographicProperty(feature,['veredaobarrio','barrio','vereda','zona'])||layer.name)===zone))})).filter(layer=>layer.features.length),[shownLayers,search,municipality,zone,type,businessFilters]);
  const importedVisible=new Set(importedPoints(displayLayers).map(point=>point.id));
  const filtered=points.filter(point=>point.type==='import'?importedVisible.has(point.id):administrator?allowedTeamPoints.has(point.id):
    (type==='all'||type==='team'||point.type===type)&&(municipality==='todos'||point.municipality===municipality)&&(zone==='todos'||point.subtitle===zone)&&`${point.name} ${point.subtitle}`.toLocaleLowerCase('es').includes(search.toLocaleLowerCase('es').trim()));
  const municipalities = [...new Set(points.map(item => item.municipality).filter(Boolean))].sort();
  const zones = [...new Set(points.filter(point => municipality === 'todos' || point.municipality === municipality).map(point => point.subtitle).filter(Boolean))].sort();
  const selected = businessMode ? filtered.find(point => point.id === selectedId) : undefined;
  const places=useMemo(()=>surveyPointId&&!surveyLayer.paving?displayGroups(surveyLayer.points,surveyPointId):surveyLayer.places,
    [surveyLayer.points,surveyPointId,surveyLayer.places,surveyLayer.paving]);
  const businessPlaces=businessMode?groupMapMarkers(filtered,selectedId,'registros'):null;
  const samePoint=selected?pointsAtSameLocation(filtered,selected):[];
  const pager=samePoint.length>1?<BackToRecords count={samePoint.length} onClick={()=>setListingPoint(true)}/>:null;
  const mapPoints=businessPlaces?businessPlaces.markers:surveying?places.markers:rewards.places.markers;
  const counts=businessPlaces?businessPlaces.labels:surveying?places.labels:rewards.places.labels;
  const mapLayers=businessMode?displayLayers:EMPTY_LAYERS;
  const showRoute=businessMode && type!=='import' && !!route;
  const surveyPoint=surveying ? surveyLayer.points.find(point=>point.id===surveyPointId) : undefined;
  const activeRecord=surveying?surveyPoint:mode==='draws'?rewards.point:selected;
  const colocated=mode==='draws'&&rewards.point?pointsAtSameLocation(rewards.points,rewards.point):samePoint;
  const group=surveying?places.byId.get(surveyPointId):{members:colocated,total:colocated.length};
  const openList=listingPoint&&activeRecord&&group&&group.members.length>1&&!(surveying&&surveyLayer.paving)?group:null;
  useEffect(()=>{
    if(listingPoint&&!openList)setListingPoint(false);
  },[listingPoint,!!openList]);
  const selectedLayer=mapLayers.find(layer=>layer.id===featureRef?.layerId),selectedFeature=selectedLayer?.features.find(feature=>feature.id===featureRef?.featureId);
  const center = focus || ASTREA_CENTER;
  const [fitRevision,refit]=React.useReducer((value:number)=>value+1,0);
  const clearSelection=()=>{
    setListingPoint(false);
    gpsRequest.current++;
    setSurveyPointId('');setSurveyPlacing(false);setSurveyPicked(null);setPendingSurvey('');
    rewards.select('');setSelectedId('');setFeatureRef(null);setPicked(null);setPlacing(false);
    setFocus(null);setMapSelection(null);setRecordId('');setMessage('');
  };
  const closeUp=(point:Coordinate)=>{
    setListingPoint(false);
    setSurveyPointId('');setSurveyPlacing(false);setSurveyPicked(null);setPendingSurvey('');
    rewards.select('');setSelectedId('');setFeatureRef(null);setDrawer(null);
    setFocus({latitude:point.latitude,longitude:point.longitude,close:true});
    revealMap();
  };
  const fitActive=()=>{clearSelection();refit();setDrawer(null);revealMap();};
  const openPanel=(next:Drawer)=>{
    setEditingLeader('');
    setListingPoint(false);
    if(next==='filters' && !businessMode)next=mode;
    const target:MapMode=next==='surveys'||next==='draws'?next:'layers';
    const closing=drawer===next;
    if(target!==mode || next==='layers' || next==='surveys' || next==='draws' || next==='teams'){
      clearSelection();refit();
    }
    if(target==='surveys' && !surveying) surveyLayer.setSurveyId(ALL_SURVEYS,'');
    if(next==='layers' && !closing){
      clearFilters();setHiddenLayers(new Set());setType('import');
    } else if(next==='teams' && !closing) setType('team');
    else if(next==='tools' && !closing && type==='import') setType('all');
    setMode(target);setDrawer(closing?null:next);
    if(layersPanel.current)layersPanel.current.scrollTop=0;
  };
  // Reencuadrar al cambiar de vista o recibir coordenadas, sin mover una ficha o una edición abierta.
  const businessBounds=useMemo(()=>layerCoordinates(displayLayers),[displayLayers]);
  // Un reporte de equipo en segundo plano no debe mover las otras vistas.
  const teamKey=filtered.filter(p=>p.type!=='import').map(p=>p.latitude+','+p.longitude).join('|');
  const resourceBounds=useMemo(()=>[...businessBounds,...filtered.filter(p=>p.type!=='import')],[businessBounds,teamKey]);
  const activeBounds=surveying?(surveyLayer.paving?surveyLayer.coverage.bounds:surveyLayer.places.markers):mode==='draws'?rewards.places.markers:
    mapSelection?.coordinates || (showRoute?route.geometry:resourceBounds);
  const pauseFit=surveying?!!surveyPoint||surveyPlacing:mode==='draws'?!!rewards.point:!!(selectedId||featureRef||picked||placing);
  // Un cambio de filtros o un encuadre solicitado se distingue de una actualización en vivo.
  const fitScope=JSON.stringify([visibleTenantId,mode,fitRevision,surveying?
    [surveyLayer.surveyId,surveyLayer.locationField,surveyLayer.filters]:mode==='draws'?
    [rewards.draw?.id,rewards.filter]:[type,municipality,zone,search,businessFilters,candidate,leader,source,[...hiddenLayers],mapSelection?.label]]);
  const fitCoordinates=useMemo(()=>pauseFit?undefined:[...activeBounds],[pauseFit,activeBounds,fitRevision]);
  useEffect(()=>{
    if(!pendingSurvey)return;
    if(drawer!=='surveys'||surveyLayer.error||surveyLayer.surveyId!==pendingSurvey){setPendingSurvey('');return;}
    if(surveyLayer.loading)return;
    setPendingSurvey('');
    if(surveyLayer.points.length)fitActive();
  },[pendingSurvey,drawer,surveyLayer.surveyId,surveyLayer.loading,surveyLayer.error,surveyLayer.points.length]);
  useEffect(()=>{const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous;};},[]);
  const selectFeature=(layerId:string,featureId:string)=>{setSurveyPointId('');setFeatureRef({layerId,featureId});setSelectedId('');setPicked(null);setDrawer(null);};
  const location = picked || selected || null;
  const records = [...scopedLeaders.map(item => ({ key: `leader-${item.id}`, id: item.id, type: 'leader' as const, name: item.fullName })),
    ...scopedVehicles.map(item => ({ key: `vehicle-${item.id}`, id: item.id, type: 'vehicle' as const, name: `${item.licensePlate} · ${item.driverName}` }))];
  const selectedRecord = records.find(item => item.key === recordId);
  const selectPoint = (point: TerritoryPoint) => {
    setListingPoint(false);
    if(point.type==='delivery'){
      rewards.select(point.id);setDrawer(null);setFocus({latitude:point.latitude,longitude:point.longitude});return;
    }
    if(point.type==='survey'){setSurveyPointId(point.id);setSelectedId('');setFeatureRef(null);setPicked(null);setDrawer(null);setFocus({latitude:point.latitude,longitude:point.longitude});return;} setSurveyPointId(''); setSelectedId(point.id);setFeatureRef(point.layerId&&point.featureId?{layerId:point.layerId,featureId:point.featureId}:null);setDrawer(null);setPicked(null);setFocus({...point});setRecordId(records.some(record=>record.key===point.id)?point.id:''); };
  const selectMarker=(point:TerritoryPoint)=>{
    selectPoint(point);
    setSurveyPlacing(false);setSurveyPicked(null);
    setListingPoint(Number(counts[point.id])>1 && !(surveying&&surveyLayer.paving));
  };
  const backToList=()=>{
    setSurveyPicked(null);setSurveyPlacing(false);setListingPoint(true);
  };
  const dismissList=()=>{
    setListingPoint(false);setSurveyPointId('');setSelectedId('');rewards.select('');setFeatureRef(null);setRecordId('');
    revealMap();
  };
  const selectRecord = (key: string) => {
    setRecordId(key); setMessage('');
    // Conserve el punto nuevo que se está asignando; consultar otro registro nunca lo sustituye.
    if (picked) { setSelectedId(''); return; }
    const point = points.find(item=>item.id===key);
    setSelectedId(point?.id || ''); setFocus(point || null);
    if (point) {
      setMunicipality('todos'); setZone('todos'); setType('all'); setSearch('');
      requestAnimationFrame(()=>mapPanel.current?.scrollIntoView({block:'start',behavior:'smooth'}));
    }
  };
  const pickLocation = (point: Coordinate) => { if(surveyPlacing&&surveyPointId){setSurveyPicked(point);return;} if(!businessMode||!placing)return;setFeatureRef(null);setDrawer('tools');setPicked(point); setPickedSource('Mapa'); setSelectedId(''); };
  const changeStops = (next: RouteStop[]) => { routeRequest.current?.abort(); setStops(next); setRoute(null); setRouting(false); };
  const addStop = (point: Coordinate, name: string) => {
    if (stops.length >= 5) return setMessage('La ruta admite hasta cinco paradas.');
    changeStops([...stops, { latitude: point.latitude, longitude: point.longitude, name }]);
  };
  const useGPS = async () => {
    const request=++gpsRequest.current;
    setBusy(true); setMessage('');
    try { const point = await currentDeviceLocation(); if (mounted.current && request===gpsRequest.current) { setPicked(point); setPickedSource('GPS'); setFocus(point); setSelectedId(''); setMessage(`GPS obtenido; precisión aproximada de ${Math.round(point.accuracy)} m. Seleccione un registro para guardar la ubicación.`); } }
    catch (error) { if (mounted.current && request===gpsRequest.current) setMessage((error as Error).message); } finally { if (mounted.current) setBusy(false); }
  };
  const calculate = async () => {
    routeRequest.current?.abort(); const controller = new AbortController(); routeRequest.current = controller;
    setRouting(true); setMessage('');
    try { const result = await calculateRoadRoute(stops, controller.signal); if (!controller.signal.aborted && mounted.current) { setRoute(result); if (!routeName.trim()) setRouteName(result.name); } }
    catch (error) { if (!controller.signal.aborted && mounted.current) setMessage((error as Error).message || 'No se pudo calcular. Abra la ruta en Google Maps.'); }
    finally { if (mounted.current && routeRequest.current === controller) setRouting(false); }
  };

  const activeMode = businessMode && type!=='all' && type!=='import' ? 'teams' : mode;
  usePageReport(():PageReport|null=>{
    // El mapa puede abrir una organización diferente de la seleccionada en la barra de la aplicación.
    const organization=visibleTenantId===tenantId?tenantName:tenants.find(t=>t.tenantId===visibleTenantId)?.name||'Organización seleccionada';
    if(surveying){
      if(!surveyLayer.enabled||surveyLayer.loading||surveyLayer.error)return null;
      if(surveyLayer.paving){
        if(!surveyLayer.report)return null;
        const {count,zones}=surveyLayer.coverage;
        return {
          title:'Cobertura GPS · '+PAVING_MAP_TITLE,organization,demo:false,
          metrics:[{label:'Visitas únicas con GPS',value:count},{label:'Zonas con visitas',value:zones},{label:'Puntos aproximados',value:places.markers.length}],
          tables:[],note:'Hogares y locales por zonas de unos 1,1 km por lado. Corte de Kobo del '+
            new Date(surveyLayer.report.asOf).toLocaleString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium',timeStyle:'short'})+' (Bogotá).',
        };
      }
      if(!surveyLayer.selected.length)return null;
      const {legend,located,filters,analysis}=surveyLayer;
      return {
        title:'Mapa territorial · Encuestas',organization,
        filters:analysis?.reportFilters||[filters.from&&'Desde '+filters.from,filters.to&&'Hasta '+filters.to,
          filters.source&&CHANNELS[filters.source]].filter(Boolean),
        metrics:[{label:'Envíos ubicados',value:surveyLayer.points.length},{label:'Puntos aproximados',value:places.markers.length},{label:'Sin coincidencia verificable',value:surveyLayer.gps.unverified},
          {label:'Sin ubicación',value:located.missing},{label:'Fuera del filtro',value:located.outside},
          {label:'Pruebas',value:located.excluded},{label:'Repetidos',value:located.duplicates}],
        charts:[{title:'Envíos ubicados por encuesta',points:legend.map(r=>[r.title,r.count])}],
        tables:[{title:'Encuestas seleccionadas',columns:['Encuesta','Envíos ubicados'],rows:legend.map(r=>[r.title,r.count])},
          {title:'Envíos por punto aproximado',columns:['Punto','Latitud aproximada','Longitud aproximada','Envíos'],rows:places.markers.map((p,i)=>[i+1,p.latitude,p.longitude,Number(places.labels[p.id])])}],
        note:surveyLayer.cached?'La consulta incluye información guardada en este dispositivo.':'Un punto puede reunir distintos GPS originales. Cada envío con ubicación se cuenta una vez.',
      };
    }
    if(mode==='draws'){
      if(!drawsAvailable||rewards.loading||rewards.error||!rewards.draw||!rewards.roster)return null;
      const count=rewards.members.length,located=rewards.points.length;
      const points:[string,number][]=[['Con ubicación',located],['Sin ubicación',count-located]];
      return {
        title:'Mapa territorial · Sorteos',organization,
        filters:[rewards.draw.name,prizeFilters.find(([key])=>key===rewards.filter)?.[1]||'Todos'],
        metrics:[{label:'Inscritos seleccionados',value:count},{label:'Con ubicación',value:located},
          {label:'Ubicaciones distintas',value:rewards.places.markers.length}],
        charts:[{title:'Cobertura de ubicación',points}],
        tables:[{title:'Disponibilidad de ubicación',columns:['Estado','Inscritos'],rows:points}],
      };
    }
    if(displayLayers.some(l=>l.tenantId!==tenantId))return null;
    const regions=new Map<string,{import:number;leader:number;vehicle:number;member:number}>();
    for(const point of filtered){
      if(point.type==='survey'||point.type==='delivery')continue;
      const key=point.municipality||'Sin municipio';
      const counts=regions.get(key)||{import:0,leader:0,vehicle:0,member:0};
      counts[point.type]++;
      regions.set(key,counts);
    }
    const tables:PageReport['tables']=[{title:'Puntos por municipio',columns:['Municipio','Emprendedores','Líderes','Vehículos','Integrantes'],
      rows:Array.from(regions,([name,r])=>[name,r.import,r.leader,r.vehicle,r.member])}];
    if(displayLayers.length){
      const layers=new Map<string,{name:string;count:number}>();
      for(const layer of displayLayers){
        const group=layers.get(layer.importId)||{name:layer.name,count:0};
        group.count+=layer.features.length;
        layers.set(layer.importId,group);
      }
      tables.push({title:'Capas visibles',columns:['Capa','Fichas'],rows:Array.from(layers.values(),r=>[r.name,r.count])});
    }
    if(showRoute&&route)tables.push({title:'Ruta visible',columns:['Paradas','Distancia (km)','Duración (min)'],
      rows:[[route.stops.length,Number((route.distanceMeters/1000).toFixed(2)),route.durationSeconds?Math.round(route.durationSeconds/60):null]]});
    const category:Record<string,string>={vehicle:'Vehículos',leader:'Líderes',member:'Integrantes',team:'Equipos',import:'Emprendedores'};
    const origins:Record<string,string>={gps:'Reportes GPS',registered:'Ubicaciones registradas',missing:'Sin ubicación'};
    return {
      title:'Mapa territorial · '+(category[type]||'Emprendedores y equipos'),organization,
      filters:[municipality!=='todos'?municipality:'',zone!=='todos'?'Zona seleccionada':'',search?'Búsqueda activa':'',
        candidate!=='all'?'Filtro de candidatura':'',leader!=='all'?'Filtro de líder':'',origins[source]||'',
        Object.values(businessFilters).some(v=>v!=='all')?'Filtros de emprendedores activos':'',
        displayLayers.some(layer=>previewLayers.some(preview=>preview.id===layer.id))?'Incluye vista previa':''].filter(Boolean),
      metrics:[{label:'Registros con GPS',value:filtered.length},{label:'Ubicaciones',value:businessPlaces?.markers.length??0},{label:'Emprendedores ubicados',value:importedVisible.size},
        {label:'Puntos de equipos',value:filtered.length-importedVisible.size},
        ...(administrator&&type!=='import'?[{label:'Recursos sin ubicación',value:filteredTeams.filter(r=>!r.point).length}]:[])],
      charts:[{title:'Puntos visibles por municipio',points:Array.from(regions,([name,r])=>[name,r.import+r.leader+r.vehicle+r.member])}],
      tables,
    };
  });
  const modeButton=(id:MapMode,label:string,Icon:typeof Store,active:string)=>(
    <button type="button" aria-pressed={activeMode===id} aria-expanded={drawer===id} onClick={()=>openPanel(id)}
      className={'flex min-h-11 flex-1 flex-col items-center justify-center gap-1 rounded-lg border px-1 text-[11px] font-semibold sm:flex-row sm:gap-2 sm:px-3 sm:text-xs '+(activeMode===id?active:'border-transparent text-slate-300 hover:bg-slate-800')}>
      <Icon size={16} aria-hidden/>{label}
    </button>
  );
  return createPortal(<div className="fixed inset-0 z-[1600] flex h-[100dvh] min-h-0 flex-col bg-slate-950 text-slate-200" aria-label="Espacio de ubicaciones">
    <header className="flex shrink-0 flex-wrap items-center gap-1.5 border-b border-slate-700 bg-slate-950 px-2 py-1.5 sm:gap-2 sm:px-3">
      <button className={button+' min-h-11'} onClick={openList?dismissList:onExit} aria-label={openList?'Volver al mapa':'Volver a la plataforma'}><ArrowLeft size={18}/></button>
      <div className="mr-auto min-w-28 flex-1"><h2 className="text-base font-bold text-white">Ubicaciones</h2><p className="truncate text-[11px] text-slate-400" title={visibleTenant}>{visibleTenant}</p></div>
      <PageReportMenu compact/>
      <div className="w-full sm:w-auto"><MapStyleButtons view={view} onChange={setView}/></div>
      <div role="group" aria-label="Vistas del mapa" className="flex w-full gap-0.5 rounded-xl bg-slate-900 p-1 sm:w-auto sm:gap-1">
        {modeButton('layers','Emprendedores',Store,'border-amber-400 bg-amber-950 text-amber-200')}
        {surveysAvailable&&modeButton('surveys','Encuestas',ClipboardList,'border-rose-400 bg-rose-950 text-rose-200')}
        {drawsAvailable&&modeButton('draws','Sorteos',Gift,'border-violet-400 bg-violet-950 text-violet-200')}
      </div>
      <div className="flex w-full gap-1 sm:w-auto">
        <button aria-expanded={drawer===(businessMode?'filters':mode)} className={button+' min-h-11 flex-1 whitespace-nowrap'} onClick={()=>openPanel('filters')}><SlidersHorizontal size={15} className="mr-1 inline"/>Filtros</button>
        {administrator&&<button aria-pressed={activeMode==='teams'} aria-expanded={drawer==='teams'} className={button+' aria-pressed:border-cyan-400 aria-pressed:text-cyan-200'+' min-h-11 flex-1 whitespace-nowrap'} onClick={()=>openPanel('teams')}><Users size={15} className="mr-1 inline"/>Equipos</button>}
        <button aria-expanded={drawer==='tools'} className={button+' min-h-11 flex-1 whitespace-nowrap'} onClick={()=>openPanel('tools')}><Route size={15} className="mr-1 inline"/>Rutas</button>
      </div>
      {businessMode&&!!previewLayers.length&&<button className={button} onClick={()=>{setPreviewLayers([]);setMapSelection(null);}}>Quitar vista previa</button>}
    </header>
    <main className="relative flex min-h-0 flex-1 flex-col md:flex-row-reverse">
      <div ref={mapPanel} tabIndex={-1} aria-label="Mapa territorial" className="flex min-h-0 min-w-0 flex-1 flex-col focus:outline-none">
        <div className="relative min-h-0 flex-1">
        {view==='google'?<GoogleTerritorialMap fill center={center} fitScope={fitScope} closeUp={focus?.close?focus:undefined} points={mapPoints} markerCounts={counts} route={showRoute?route.geometry:EMPTY_GEOMETRY} geographicLayers={mapLayers} fitCoordinates={fitCoordinates} pickedLocation={surveying?surveyPicked:businessMode?picked:null} onSelectPoint={selectMarker} onPickLocation={pickLocation} onSelectFeature={selectFeature}/>
          :<SatelliteRadarCanvas fill center={center} fitScope={fitScope} closeUp={focus?.close?focus:undefined} points={mapPoints} markerCounts={counts} selectedId={selectedId||surveyPointId||rewards.point?.id} layer={view} route={showRoute?route.geometry:EMPTY_GEOMETRY} geographicLayers={mapLayers} fitLabel="Ajustar ubicaciones" fitCoordinates={fitCoordinates} pickedLocation={surveying?surveyPicked:businessMode?picked:null} onSelectPoint={selectMarker} onPickLocation={pickLocation} onSelectFeature={selectFeature}/>}
        </div>
        <div className="shrink-0 border-t border-slate-700 bg-slate-950 px-3 py-1.5 text-[11px]">
          {surveying && <p className="font-semibold break-words text-rose-200" role="status">
            ● {surveyLayer.paving?'Zona aproximada':'Ubicaciones aproximadas'} · {surveyLayer.pavingAvailable&&surveyLayer.paving?PAVING_MAP_TITLE:surveyLayer.survey?.title||'Encuestas'} · {surveyLayer.error?'No se pudieron cargar todos los envíos':!surveyLayer.enabled?'Datos de prueba':surveyLayer.loading?'Cargando…':
              surveyLayer.paving ? surveyLayer.coverage.count ? <>{surveyLayer.coverage.count} {surveyLayer.coverage.count===1?'visita':'visitas'} con GPS · {places.markers.length} {places.markers.length===1?'marcador':'marcadores'} · {surveyLayer.coverage.zones} {surveyLayer.coverage.zones===1?'zona':'zonas'}</> : 'Sin visitas con GPS' :
              <>{places.total} {places.total === 1 ? 'envío' : 'envíos'} en {places.markers.length} {places.markers.length === 1 ? 'punto' : 'puntos'}{surveyLayer.gps.checking?' · Comparando GPS…':surveyLayer.gps.unverified?' · '+surveyLayer.gps.unverified+' sin verificar':''}</>}
          </p>}
          {mode==='draws' && <p className="font-semibold text-violet-200" role="status">
            {rewards.draw?.results?.status==='confirmed' && <span className="mr-2 text-amber-300">● Ganadores pendientes</span>}
            {rewards.draw?.results?.status==='confirmed' && <span className="mr-2 text-emerald-300">● Entregados</span>}
            ● Sorteos · {rewards.error || (rewards.loading?'Cargando…':rewards.draw?(rewards.roster?.members.length || 0)+(rewards.roster?.members.length===1?' inscrito · ':' inscritos · ')+rewards.points.length+' con GPS en '+rewards.places.markers.length+(rewards.places.markers.length===1?' ubicación':' ubicaciones'):'Sin sorteos recibidos')}
          </p>}
          {businessMode && <p role="status">
            {type==='all'||type==='import'?<span className="font-semibold text-amber-300">● Emprendedores · {importedVisible.size} {importedVisible.size===1?'registro':'registros'}</span>:null}
            {type!=='import'&&<span className="text-slate-300"> ● Equipos · {filtered.length-importedVisible.size} registros</span>}
            {!!businessPlaces?.markers.length&&<span> · {businessPlaces.markers.length} {businessPlaces.markers.length===1?'ubicación GPS':'ubicaciones GPS'}</span>}
          </p>}
        </div>
      </div>
      <aside aria-label="Opciones del mapa" style={{display:drawer?undefined:'none'}} className="z-[1100] flex h-[56%] w-full shrink-0 flex-col overflow-hidden border-t border-slate-700 bg-slate-950 shadow-xl md:h-full md:w-[min(25rem,42%)] md:border-r md:border-t-0">
        <div className="flex items-center justify-between border-b border-slate-700 px-3 py-1"><h3 className="font-bold">{drawer?({filters:'Qué mostrar',layers:'Emprendedores',draws:'Sorteos · '+(rewards.draw?.source==='astrea'?'Astrea':'Sorteapp'),teams:'Equipos por aspirante',tools:'Rutas y ubicaciones',surveys:'Encuestas en el mapa'})[drawer]:''}</h3><button aria-label="Cerrar opciones" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg hover:bg-slate-800" onClick={()=>setDrawer(null)}><X size={18}/></button></div>
        <div ref={layersPanel} className="min-h-0 space-y-4 overflow-auto overscroll-contain p-3">
          {(drawer==='filters'||drawer==='teams')&&<>
            <label className="block text-xs">Buscar<input aria-label="Buscar ubicación" className={'mt-1 '+input} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Nombre, dato de la ficha, placa…"/></label>
            <label className="block text-xs">Mostrar<select aria-label="Recursos del mapa" className={'mt-1 '+input} value={type} onChange={e=>setType(e.target.value)}><option value="all">Emprendimientos y equipos</option><option value="import">Solo emprendimientos / importaciones</option><option value="team">Todos los equipos</option><option value="leader">Solo líderes</option><option value="member">Solo integrantes</option><option value="vehicle">Solo vehículos</option></select></label>
            {administrator&&<div className="space-y-3 rounded-xl border border-slate-700 bg-slate-900 p-3">
              <label className="block text-xs">Aspirante<select aria-label="Aspirante del equipo" className={'mt-1 '+input} value={candidate} onChange={e=>{setCandidate(e.target.value);setLeader('all');}}><option value="all">Todos los aspirantes</option><option value="unassigned">Sin aspirante asignado</option>{candidates.filter(row=>row.tenantId===tenantId).map(row=><option key={row.id} value={row.id}>{row.fullName} · {row.chamber}</option>)}</select></label>
              <label className="block text-xs">Equipo / líder<select aria-label="Equipo del mapa" className={'mt-1 '+input} value={leader} onChange={e=>setLeader(e.target.value)}><option value="all">Todos los equipos</option>{scopedLeaders.filter(row=>candidate==='all'||(candidate==='unassigned'?!row.assignedCandidateId:row.assignedCandidateId===candidate)).map(row=><option key={row.id} value={row.id}>{row.fullName}</option>)}</select></label>
              <label className="block text-xs">Ubicación del equipo<select aria-label="Origen de ubicación" className={'mt-1 '+input} value={source} onChange={e=>setSource(e.target.value)}><option value="all">GPS y ubicaciones registradas</option><option value="gps">Reportes GPS</option><option value="registered">Ubicaciones registradas</option><option value="missing">Sin ubicación (ver lista)</option></select></label>
              <p className="text-[11px] text-slate-400">Estos filtros se aplican a equipos. Los emprendimientos se controlan con «Mostrar» y «Emprendedores».</p>
            </div>}
            <div className="grid grid-cols-2 gap-2"><label className="text-xs">Municipio<select aria-label="Municipio del mapa" className={'mt-1 '+input} value={municipality} onChange={e=>{setMunicipality(e.target.value);setZone('todos');}}><option value="todos">Todos</option>{municipalities.map(item=><option key={item}>{item}</option>)}</select></label><label className="text-xs">Zona / vereda<select aria-label="Zona del mapa" className={'mt-1 '+input} value={zone} onChange={e=>setZone(e.target.value)}><option value="todos">Todas</option>{zones.map(item=><option key={item}>{item}</option>)}</select></label></div>
            {!!shownLayers.length&&<details open className="space-y-3 rounded-xl border border-amber-800/60 p-3"><summary className="text-sm font-semibold text-amber-200">Filtrar negocios importados</summary><p className="text-xs text-slate-400">Se conservan los campos del archivo. Sexo y condición de víctima corresponden únicamente al dato declarado.</p>{([['location','Ubicación del negocio'],['activity','Tipo de negocio / actividad'],['list','Lista original del KML'],['victim','Víctima · dato declarado'],['sex','Sexo · dato declarado']] as [keyof GeographicFilters,string][]).map(([key,label])=><label key={key} className="block text-xs">{label}<select aria-label={label} className={'mt-1 '+input} value={businessFilters[key]} onChange={event=>{setBusinessFilters(previous=>({...previous,[key]:event.target.value}));setType('import');}}><option value="all">Todos los valores</option>{businessOptions[key].map(value=><option key={value} value={value}>{value}</option>)}</select></label>)}<p className="text-xs">{displayLayers.reduce((sum,layer)=>sum+layer.features.length,0)} fichas coincidentes</p><button className={button} disabled={!displayLayers.length} onClick={()=>downloadText('negocios-filtrados.kml',geographicKml(displayLayers),'application/vnd.google-earth.kml+xml')}>Exportar KML filtrado</button></details>}
            <div className="flex gap-2"><button className={button} onClick={clearFilters}>Limpiar filtros</button><button className={button} onClick={()=>{setMapSelection({label:'Resultados del filtro',coordinates:[...filtered,...layerCoordinates(displayLayers)],kind:'layer'});setDrawer(null);}}>Encuadrar resultados</button></div>
            {administrator&&<p className="text-xs text-slate-400">{filteredTeams.filter(row=>row.point).length} recursos ubicados · {filteredTeams.filter(row=>!row.point).length} sin ubicación</p>}
          </>}
          {drawer==='filters'&&<div className="space-y-2"><p className="text-xs text-slate-400">{filtered.length} registros · {displayLayers.reduce((s,l)=>s+l.features.length,0)} fichas importadas</p>{filtered.slice(0,80).map(point=><button key={point.id} className="block w-full rounded-lg bg-slate-900 p-3 text-left text-xs hover:bg-slate-800" onClick={()=>selectPoint(point)}><strong className="block">{point.name}</strong><span className="text-slate-400">{point.subtitle}</span></button>)}{filtered.length>80&&<p className="text-xs text-slate-400">Primeros 80 resultados en esta lista. Use la búsqueda para localizar una ficha; todos los puntos coincidentes están en el mapa.</p>}<details className="compact-disclosure"><summary>Fichas importadas sin coordenadas · {displayLayers.reduce((sum,layer)=>sum+layer.features.filter(feature=>!feature.geometries.length).length,0)}</summary><div className="mt-2 max-h-64 space-y-2 overflow-auto">{displayLayers.flatMap(layer=>layer.features.filter(feature=>!feature.geometries.length).map(feature=><button key={layer.id+'-'+feature.id} className="block w-full rounded-lg bg-slate-900 p-3 text-left text-xs" onClick={()=>selectFeature(layer.id,feature.id)}><strong>{feature.name}</strong><span className="block text-slate-400">{geographicAttributes(feature).activity} · sin coordenadas</span></button>))}</div></details></div>}
          {drawer==='teams'&&administrator&&<>
            {live.loading&&<p role="status" className="text-xs">Cargando reportes GPS…</p>}{live.error&&<p role="alert" className="text-xs text-amber-300">{live.error}<button className={button} onClick={live.retry}>Reintentar</button></p>}
            <p className="text-xs text-slate-400">Cada persona conserva su propia ubicación. Una ubicación registrada o un reporte antiguo no indica presencia actual.</p>
            {filteredTeams.map(row=><div key={row.kind+'-'+row.id} className="rounded-xl border border-slate-700 bg-slate-900 p-3"><p className="text-sm font-semibold">{row.name}</p><p className="mt-1 text-xs text-slate-400">{row.kind==='leader'?'Líder':row.kind==='vehicle'?'Vehículo':'Integrante'} · {candidates.find(c=>c.id===row.candidateId)?.fullName||'Sin aspirante asignado'}</p><p className="mt-2 text-xs text-cyan-200">{row.status}</p>{row.point?.capturedAt&&<p className="mt-1 text-[11px] text-slate-400">Último reporte: {new Date(row.point.capturedAt).toLocaleString('es-CO')}</p>}<div className="mt-2 flex flex-wrap gap-2">
              {row.kind==='leader'&&<button type="button" className={button+' min-h-11 border-cyan-700 text-cyan-200'} onClick={()=>{setMessage('');setEditingLeader(row.id);}}>
                <MapPin size={15} className="mr-1 inline" aria-hidden/>{locatedLeaders.has(row.id)?'Editar ubicación':'Ubicar líder'}
              </button>}
              <button disabled={!row.point} className={button+' min-h-11'} onClick={()=>{if(row.point){selectPoint(row.point);setMapSelection({label:row.name,coordinates:[row.point],kind:'team'});}}}>{row.point?'Ver en mapa':'Sin coordenadas'}</button></div></div>)}
            {!filteredTeams.length&&<p className="text-sm text-slate-400">No hay equipos que coincidan con los filtros.</p>}
          </>}
          {drawer==='surveys'&&surveysAvailable&&!surveyLayer.enabled&&<SurveyMapDemoNotice onUseRealData={onUseRealData?()=>onUseRealData():undefined}/>}
          {drawer==='surveys'&&surveyLayer.enabled&&<SurveyMapPanel tenants={tenants} layer={surveyLayer} onSelect={selectPoint} onMarker={selectMarker} onFit={fitActive}
            onLoad={(id,organization)=>{clearSelection();surveyLayer.setSurveyId(id,organization);setPendingSurvey(id);}}/>}
          {drawer==='draws'&&drawsAvailable&&<RewardMapPanel layer={rewards} tenants={tenants} onFit={fitActive} onSelect={selectPoint}/>}
          {drawer==='layers'&&<div className="space-y-2 text-xs">
            <p className="text-slate-300">{displayLayers.reduce((sum,layer)=>sum+layer.features.length,0)} fichas · {importedVisible.size} ubicaciones en el mapa</p>
            <div className="flex gap-2"><button className={button+' min-h-11'} onClick={fitActive}>Ver en el mapa</button>
            <button className={button+' min-h-11'} onClick={()=>openPanel('filters')}>Buscar y filtrar</button></div>
          </div>}
          <div hidden={drawer!=='layers'}><GeographicImportPanel tenantId={tenantId} layers={geographicLayers} hidden={hiddenLayers} onToggle={id=>setHiddenLayers(previous=>{const next=new Set(previous);next.has(id)?next.delete(id):next.add(id);return next;})} onViewLayer={parts=>{viewLayer(parts);setDrawer(null);}} onPreviewLayer={parts=>{setPreviewLayers(parts);if(parts.length){viewLayer(parts);setMessage('Vista previa local del archivo · todavía no se ha guardado.');setDrawer(null);}}} onRoute={saved=>{viewRoute(saved);setDrawer(null);}} readOnly={readOnly} onUseRealData={onUseRealData} initialImport={initialImport} onImportRestored={onImportRestored} canSave={canEditElectoralData(currentUser.role)}/></div>
          {drawer==='tools'&&<><div className="flex flex-wrap gap-2"><button className={button} aria-pressed={placing} onClick={()=>{setPlacing(!placing);setDrawer(null);}}>Elegir ubicación en mapa</button>{administrator&&<button className={button} onClick={()=>void useGPS()}>Mi ubicación GPS</button>}{administrator&&onOpenTracking&&<button className={button} onClick={()=>onOpenTracking()}>Recorridos y seguimiento</button>}</div>
                <section className={section}>
        <h3 className="flex items-center gap-2 text-sm font-bold text-white"><MapPin size={18} />Ubicación seleccionada</h3>
        <p className="mt-2 text-xs text-slate-400" role="status">{selectedRecord ? `${selectedRecord.name} · ${picked ? 'Punto elegido para guardar' : selected ? 'Ubicación registrada' : 'Pendiente de ubicar'}` : selected ? `${selected.name} · ${selected.municipality} · ${selected.subtitle}` : picked ? 'Punto elegido en el mapa o por GPS' : 'Seleccione un líder, un vehículo o un punto del mapa.'}</p>
        {selectedRecord && !location && <p className="mt-2 text-xs text-slate-400">{readOnly ? 'Este registro de prueba no tiene coordenadas. Puede consultar sus datos; para guardar una ubicación, elija datos reales.' : 'Este registro todavía no tiene coordenadas. Toque su ubicación en el mapa y pulse Guardar ubicación.'}</p>}
        {location && <><p className="mt-2 font-mono text-xs text-amber-300">{location.latitude.toFixed(7)}, {location.longitude.toFixed(7)}</p>
          {selected?.capturedAt && <p className="mt-1 text-xs text-slate-400">Registrada: {new Date(selected.capturedAt).toLocaleString('es-CO')}</p>}
          <div className="mt-3 flex flex-wrap gap-2"><button type="button" className={button} onClick={() => addStop(location, selected?.name || `Punto ${stops.length + 1}`)}>Añadir a ruta</button><a className={button} href={googleLocationUrl(location)} target="_blank" rel="noreferrer">Ver en Google Maps ↗</a></div></>}
        <label className="mt-4 block text-xs text-slate-400">Seleccionar líder o vehículo<select aria-label="Registro a ubicar" className={`mt-1 ${input}`} value={recordId} onChange={event => selectRecord(event.target.value)}><option value="">Seleccione líder o vehículo</option>{records.map(item => <option key={item.key} value={item.key}>{item.type === 'leader' ? 'Líder' : 'Vehículo'}: {item.name}</option>)}</select></label>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" disabled={!location || !selectedRecord || busy || readOnly} className={button} onClick={async () => { if (!location || !selectedRecord) return; setBusy(true); try { await saveTerritorialLocation(selectedRecord.type, selectedRecord.id, tenantId, location, picked ? pickedSource : 'Mapa'); setMessage('Ubicación guardada en Firestore.'); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }}>Guardar ubicación</button>
        </div>
      </section>
      <section ref={plannerPanel} className={`${section} scroll-mt-20`}>
        <h3 className="flex items-center gap-2 text-sm font-bold text-white"><Route size={18} />Planificar ruta por carretera</h3>
        <p className="mt-2 text-xs text-slate-400">El orden de las paradas define el recorrido. Distancia y tiempo son estimaciones, sin tráfico en vivo.</p>
        <div className="mt-3 flex gap-2"><select aria-label="Parada para la ruta" className={input} value={stopChoice} onChange={event => setStopChoice(event.target.value)}><option value="">Seleccione una ubicación registrada</option>{points.map(point => <option key={point.id} value={point.id}>{point.name} · {point.municipality}</option>)}</select><button type="button" className={button} disabled={!stopChoice || stops.length >= 5 || routing} onClick={() => { const point = points.find(item => item.id === stopChoice); if (point) addStop(point, point.name); }}>Añadir parada</button></div>
        <ol className="mt-3 space-y-2">{stops.map((stop, index) => <li key={index} className="flex items-center gap-2 rounded-lg bg-slate-950 p-2 text-xs text-slate-300"><span className="min-w-0 flex-1 break-words">{index + 1}. {stop.name} {index === 0 ? '(origen)' : index === stops.length - 1 ? '(destino)' : ''}</span><button type="button" className={button} aria-label={`Subir parada ${index + 1}`} disabled={index === 0 || routing} onClick={() => { const next = [...stops]; [next[index - 1], next[index]] = [next[index], next[index - 1]]; changeStops(next); }}>↑</button><button type="button" className={button} aria-label={`Quitar parada ${index + 1}`} disabled={routing} onClick={() => changeStops(stops.filter((_, i) => i !== index))}>×</button></li>)}</ol>
        <div className="mt-3 flex flex-wrap gap-2"><button type="button" disabled={stops.length < 2 || routing} className={button} onClick={() => void calculate()}>{routing ? 'Calculando carretera…' : 'Calcular ruta'}</button>{stops.length >= 2 && <a className={button} href={googleDirectionsUrl(stops)} target="_blank" rel="noreferrer">Navegar en Google Maps ↗</a>}<button type="button" className={button} disabled={!stops.length || routing} onClick={() => { changeStops([]); setRouteName(''); }}>Limpiar ruta</button></div>
        {route && <div className="mt-4 space-y-3 rounded-xl border border-cyan-800 bg-cyan-950/30 p-3"><p className="text-sm font-semibold text-cyan-200">{(route.distanceMeters / 1000).toLocaleString('es-CO', { maximumFractionDigits: 1 })} km · {route.provider==='Archivo'?'Trazado importado, sin estimación de tiempo':`${Math.max(1, Math.round(route.durationSeconds / 60))} min aproximados`}</p>
          <label className="block text-xs text-slate-300">Nombre de ruta<input aria-label="Nombre de ruta" maxLength={160} className={`mt-1 ${input}`} value={routeName} onChange={event => setRouteName(event.target.value)} /></label>
          <label className="block text-xs text-slate-300">Asignar a vehículo<select aria-label="Vehículo para la ruta" className={`mt-1 ${input}`} value={routeVehicleId} onChange={event => setRouteVehicleId(event.target.value)}><option value="">Seleccione vehículo</option>{scopedVehicles.map(vehicle => <option key={vehicle.id} value={vehicle.id}>{vehicle.licensePlate} · {vehicle.driverName}</option>)}</select></label>
          <button type="button" className={button} disabled={!routeVehicleId || !routeName.trim() || busy || readOnly} onClick={async () => { setBusy(true); try { await saveVehicleRoute(routeVehicleId, tenantId, { ...route, name: routeName.trim() }); setMessage('Ruta asignada al vehículo y guardada en Firestore.'); } catch (error) { setMessage((error as Error).message); } finally { setBusy(false); } }}>Guardar ruta del vehículo</button>
        </div>}
        <div className="mt-4 space-y-2">{scopedVehicles.filter(vehicle => vehicle.plannedRoute).map(vehicle => <div key={vehicle.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950 p-3 text-xs"><span className="text-slate-300">{vehicle.licensePlate} · {vehicle.plannedRoute!.name}</span><button type="button" disabled={routing} className={button} onClick={() => { const saved = vehicle.plannedRoute!; routeRequest.current?.abort(); setStops(saved.stops); setRoute(saved); setRouteName(saved.name); setRouteVehicleId(vehicle.id); }}>Cargar ruta guardada</button></div>)}</div>
      </section>
          </>}
        </div>
      </aside>
      {openList&&<div className="absolute inset-y-2 right-2 z-[1250] w-[min(408px,calc(100%-16px))]">
        <PointRecordList group={openList} initialId={activeRecord?.id} onSelect={selectPoint} onClose={dismissList}
          key={JSON.stringify([mode,visibleTenantId,openList.members[0].latitude,openList.members[0].longitude])}
          renderNames={surveying?(ids,render)=><MapSurveyNames layer={surveyLayer} ids={ids}>{render}</MapSurveyNames>:undefined}/>
      </div>}
      {!openList&&mode==='draws'&&<RewardMapCard layer={rewards} onBackToList={backToList} onCloseUp={rewards.point?()=>closeUp(rewards.point!):undefined} onSelect={selectPoint}/>}
      {!openList&&selectedFeature&&selectedLayer&&<div className="absolute bottom-3 right-3 top-20 z-[1200] w-[min(420px,calc(100%-24px))]">{pager}<div className={pager?'h-[calc(100%-56px)] mt-1':'h-full'}><GeographicFeatureCard key={selectedLayer.id+'-'+selectedFeature.id} layer={selectedLayer} feature={selectedFeature} onCloseUp={selected?()=>closeUp(selected):undefined} readOnly={readOnly||previewLayers.some(layer=>layer.id===selectedLayer.id)||!canEditElectoralData(currentUser.role)} onClose={()=>{setFeatureRef(null);setSelectedId('');}}/></div></div>}
      {surveyPoint&&surveyLayer.paving&&group&&<article aria-label="Cobertura de la zona" className="absolute bottom-3 right-3 z-[1200] max-h-[95%] overflow-y-auto w-[min(340px,calc(100%-24px))] rounded-xl border border-cyan-700 bg-slate-900 p-3 text-sm shadow-xl">
        <button type="button" className="float-right flex h-11 w-11 items-center justify-center rounded-lg hover:bg-slate-800" aria-label="Cerrar cobertura de la zona" onClick={()=>setSurveyPointId('')}><X size={18}/></button>
        <h3 className="font-semibold text-cyan-200">{group.total} {group.total===1?'visita':'visitas'} en esta zona</h3>
        <p className="mt-1 text-xs">{surveyPoint.subtitle}. Esta encuesta solo comparte totales por zona, sin fichas personales.</p>
        <div className="mt-2 max-h-36 overflow-auto text-xs">
          {group.members.filter(m=>Number(surveyLayer.coverage.labels[m.id])>1).map((m,i)=><p key={m.id} className="border-t border-slate-700 py-1.5">GPS compartido {i+1} · {m.name}</p>)}
          {group.members.some(m=>surveyLayer.coverage.labels[m.id]==='1')&&<p className="border-t border-slate-700 py-1.5">Visitas sin coincidencia confirmada · {group.members.filter(m=>surveyLayer.coverage.labels[m.id]==='1').length}</p>}
        </div>
        <div className="mt-2"><MapCloseUp onClick={()=>closeUp(surveyPoint)}/></div>
      </article>}
      {!openList&&surveyPoint&&!surveyLayer.paving&&!selectedFeature&&<div className="absolute bottom-3 right-3 top-3 z-[1200] w-[min(420px,calc(100%-24px))]"><SurveySubmissionCard key={surveyPoint.id} layer={surveyLayer} point={surveyPoint} onBackToList={backToList} onCloseUp={()=>closeUp(surveyPoint)} onSelect={selectPoint} onClose={()=>{setSurveyPointId('');setSurveyPlacing(false);setSurveyPicked(null);}} placing={surveyPlacing} picked={surveyPicked} onPlacing={active=>{setSurveyPlacing(active);setSurveyPicked(null);if(active)setPlacing(false);}}/></div>}
      {!openList&&selected&&selected.type!=='import'&&!drawer&&<article aria-label="Ficha del equipo" className="absolute bottom-12 right-3 z-[1100] w-[min(360px,calc(100%-24px))] rounded-xl border border-slate-600 bg-slate-900 p-4 shadow-2xl"><button aria-label="Cerrar ficha de equipo" className="float-right p-1" onClick={()=>setSelectedId('')}><X size={18}/></button><h3 className="pr-6 font-bold">{selected.name}</h3>{pager}<p className="mt-1 text-xs text-slate-400">{selected.subtitle} · {selected.municipality}</p><p className="mt-2 text-sm text-cyan-200">{selected.status}</p>{selected.capturedAt&&<p className="mt-1 text-xs">Última actualización: {new Date(selected.capturedAt).toLocaleString('es-CO')}</p>}<div className="mt-3 flex flex-wrap gap-2"><MapCloseUp onClick={()=>closeUp(selected)}/><button className={button} onClick={()=>{addStop(selected,selected.name);setDrawer('tools');}}>Añadir a ruta</button><a className={button} href={googleLocationUrl(selected)} target="_blank" rel="noreferrer">Google Maps</a></div></article>}
      {placing&&<div className="absolute left-1/2 top-3 z-[1050] flex max-w-[70%] -translate-x-1/2 items-center gap-2 rounded-xl bg-amber-950 p-3 text-xs text-amber-100">Toque el mapa para elegir una ubicación.<button className="underline" onClick={()=>setPlacing(false)}>Terminar</button></div>}
      {message&&<div role="status" className="absolute bottom-12 left-3 z-[1300] flex max-w-[calc(100%-24px)] items-center gap-3 rounded-xl border border-cyan-700 bg-slate-950 p-3 text-xs text-cyan-100">{message}<button aria-label="Cerrar mensaje" onClick={()=>setMessage('')}><X size={16}/></button></div>}
      {leaderToLocate&&<LeaderLocationDialog key={tenantId+leaderToLocate.id} tenantId={tenantId} leader={leaderToLocate}
        onClose={result=>{setEditingLeader('');if(result){setSource('all');setMessage(result);refit();}}}/>}
    </main>
  </div>,document.body);
};
