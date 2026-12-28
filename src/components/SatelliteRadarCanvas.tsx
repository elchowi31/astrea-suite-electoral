import React, { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import {WorldImageryLayer} from './WorldImageryLayer';
import {DETAIL_ZOOM,SATELLITE_NATIVE,STREETS_NATIVE,mapFrame,shouldFit,type MapFrame} from '../lib/mapZoom';
import 'leaflet/dist/leaflet.css';
import { Crosshair, Expand, RotateCcw } from 'lucide-react';
import { ASTREA_CENTER, type Coordinate, type TerritoryPoint } from '../lib/territorialMaps';
import type { GeographicLayer } from '../lib/geographicImport';
import { BADGE_SIZE, badgeStyle, markerColor, markerLayout } from '../lib/markerLayout';

export type BaseLayer = 'satellite' | 'streets';
interface SatelliteRadarCanvasProps {
  center?: Coordinate; closeUp?: Coordinate; fitScope?: string; points?: TerritoryPoint[]; selectedId?: string;
  layer?: BaseLayer; route?: Coordinate[]; pickedLocation?: Coordinate | null;
  onSelectPoint?: (point: TerritoryPoint) => void; onPickLocation?: (point: Coordinate) => void;
  compact?: boolean; fill?:boolean; geographicLayers?: GeographicLayer[]; fitCoordinates?: Coordinate[]; fitLabel?:string; markerLabels?: Record<string, string>;
  onSelectFeature?:(layerId:string,featureId:string)=>void;
}
export const SatelliteRadarCanvas: React.FC<SatelliteRadarCanvasProps> = ({ center = ASTREA_CENTER, closeUp, fitScope, points = [], selectedId,
  layer = 'satellite', route = [], pickedLocation, onSelectPoint, onPickLocation, compact = false, fill=false, geographicLayers = [], fitCoordinates, fitLabel, markerLabels = {},onSelectFeature }) => {
  const container = useRef<HTMLDivElement>(null); const map = useRef<L.Map | null>(null);
  const callbacks = useRef({ onSelectPoint, onPickLocation }); callbacks.current = { onSelectPoint, onPickLocation };
  const featureCallback=useRef(onSelectFeature);featureCallback.current=onSelectFeature;
  const currentBounds = useRef<Coordinate[]>([]);
  currentBounds.current = fitCoordinates || [...points, ...route, ...geographicLayers.flatMap(layer => layer.features.flatMap(feature => feature.geometries.flatMap(geometry => geometry.coordinates)))];
  const lastFit = useRef<MapFrame | undefined>(undefined);
  const [zoom, setZoom] = useState(13);
  const [crowded, setCrowded] = useState(false);
  const [tileFailure, setTileFailure] = useState(false); const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    if (!container.current) return;
    // Leaflet 1.x puede terminar una animación después de retirar el mapa al cambiar de vista.
    const instance = L.map(container.current, { center: [center.latitude, center.longitude], zoom: compact ? 14 : 13,
      minZoom: 3, maxZoom: DETAIL_ZOOM, touchZoom: true, bounceAtZoomLimits: false, scrollWheelZoom: !compact, zoomAnimation: false, markerZoomAnimation: false });
    map.current = instance;
    lastFit.current = undefined;
    instance.on('zoomend',()=>setZoom(instance.getZoom()));
    instance.zoomControl.getContainer()?.querySelector('.leaflet-control-zoom-in')?.setAttribute('aria-label','Acercar');
    instance.zoomControl.getContainer()?.querySelector('.leaflet-control-zoom-out')?.setAttribute('aria-label','Alejar');
    instance.on('click', event => callbacks.current.onPickLocation?.({ latitude: event.latlng.lat, longitude: event.latlng.lng }));
    L.control.scale({ imperial: false }).addTo(instance);
    const observer = new ResizeObserver(() => instance.invalidateSize()); observer.observe(container.current);
    return () => { observer.disconnect(); instance.stop(); instance.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const instance = map.current; if (!instance) return;
    setTileFailure(false); let loaded = false;
    const satelliteOptions = {
      maxZoom: DETAIL_ZOOM, maxNativeZoom: SATELLITE_NATIVE, updateWhenIdle:true, keepBuffer:1,
      attribution: 'Imágenes © <a href="https://www.arcgis.com/home/item.html?id=10df2279f9684e4a9f6a7f08febac2a9" target="_blank" rel="noreferrer">Esri</a>, Vantor, Earthstar Geographics y GIS User Community',
    };
    const custom=import.meta.env.VITE_SATELLITE_TILE_URL;
    const tiles:L.GridLayer = layer === 'streets'
      ? L.tileLayer(import.meta.env.VITE_STREET_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
        { maxZoom: DETAIL_ZOOM, maxNativeZoom: STREETS_NATIVE, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors' })
      : custom ? L.tileLayer(custom,{...satelliteOptions,maxNativeZoom:20}) : new WorldImageryLayer(satelliteOptions);
    tiles.on('loading',()=>{loaded=false;});
    tiles.on('tileload', () => { loaded = true; setTileFailure(false); });
    tiles.on('tileerror', () => { if (!loaded) setTileFailure(true); }); tiles.addTo(instance);
    // Los rótulos ampliados por encima de 20 taparían la imagen.
    const labels = layer === 'satellite' ? L.tileLayer('https://services.arcgisonline.com/ArcGIS/rest/services/Reference/World_Boundaries_and_Places/MapServer/tile/{z}/{y}/{x}',
      { maxZoom: 20, maxNativeZoom: 19, pane: 'overlayPane', attribution: 'Rótulos © Esri' }).addTo(instance) : null;
    return () => { instance.removeLayer(tiles); if (labels) instance.removeLayer(labels); };
  }, [layer]);
  useEffect(() => { map.current?.setView([center.latitude, center.longitude], map.current.getZoom()); }, [center.latitude, center.longitude]);

  useEffect(() => {
    const instance = map.current; if (!instance) return;
    const markers = L.layerGroup().addTo(instance);
    const leaders = L.layerGroup().addTo(instance);
    const pins = new Map<string,L.Marker>();
    for (const point of points) {
      const badge = markerLabels[point.id] || '';
      const size = badge ? BADGE_SIZE : 20;
      const marker = document.createElement('span');
      Object.assign(marker.style,badgeStyle(badge,markerColor(point),point.id === selectedId));
      marker.textContent = badge;
      const icon = L.divIcon({ className: '', html: marker, iconSize: [size, size], iconAnchor: [size / 2, size / 2] });
      const label = document.createElement('span'); label.textContent = point.name;
      const pin = L.marker([point.latitude, point.longitude], { icon, title: `Ver ${point.name}`, alt: point.name, keyboard: true })
        .bindTooltip(label).on('click', () => callbacks.current.onSelectPoint?.(point)).addTo(markers);
      if (badge) pins.set(point.id,pin);
      if (onSelectPoint) {
        const element = pin.getElement();
        element?.setAttribute('aria-label', `Ver ${point.name}`);
        element?.addEventListener('keydown', event => {
          if (event.key !== 'Enter' && event.key !== ' ') return;
          event.preventDefault(); event.stopPropagation();
          if (!event.repeat) callbacks.current.onSelectPoint?.(point);
        });
      }
    }
    const arrange = () => {
      leaders.clearLayers();
      const size = instance.getSize();
      const anchors = Array.from(pins,([id,pin])=>{
        const {x,y} = instance.latLngToContainerPoint(pin.getLatLng());
        return {id,x,y};
      });
      const {offsets,crowded,size:diameter} = markerLayout(anchors,size.x,size.y);
      setCrowded(crowded);
      for (const anchor of anchors) {
        const pin = pins.get(anchor.id)!;
        const offset = offsets.get(anchor.id);
        // Mantener el ancla GPS de Leaflet, incluido el destino original del clic.
        const el = pin.getElement();
        if (el) {
          if (el.style.width!==diameter+'px' && el.firstElementChild instanceof HTMLElement) {
            el.style.width=el.style.height=diameter+'px';
            const span = el.firstElementChild;
            Object.assign(span.style,badgeStyle(span.textContent || '',span.style.backgroundColor,anchor.id===selectedId,diameter));
          }
          el.style.marginLeft = ((offset?.x || 0) - diameter/2)+'px';
          el.style.marginTop = ((offset?.y || 0) - diameter/2)+'px';
        }
        if (!offset || Math.hypot(offset.x,offset.y)<diameter/2) continue;
        const end = instance.containerPointToLatLng([anchor.x+offset.x,anchor.y+offset.y]);
        L.polyline([pin.getLatLng(),end],{color:'#fff',weight:2,opacity:0.96,interactive:false}).addTo(leaders);
        L.circleMarker(pin.getLatLng(),{radius:3,color:'#fff',weight:1.5,fillColor:'#0f172a',fillOpacity:1,interactive:false}).addTo(leaders);
      }
    };
    arrange();
    if (pins.size) instance.on('moveend resize',arrange);
    return () => {
      instance.off('moveend resize',arrange);
      instance.removeLayer(leaders);
      instance.removeLayer(markers);
    };
  }, [points, selectedId, markerLabels]);
  useEffect(() => {
    const instance = map.current; if (!instance) return;
    const group = L.layerGroup().addTo(instance);
    for (const layer of geographicLayers) for (const feature of layer.features) for (const geometry of feature.geometries) {
      if (geometry.type === 'Point') continue;
      const coordinates = geometry.coordinates.map(point=>[point.latitude,point.longitude] as L.LatLngTuple);
      const shape = geometry.type === 'Polygon' ? L.polygon([coordinates,...(geometry.holes||[]).map(hole=>hole.coordinates.map(point=>[point.latitude,point.longitude] as L.LatLngTuple))],{color:'#f59e0b',weight:3,fillOpacity:0.12}) : L.polyline(coordinates,{color:'#f59e0b',weight:4});
      const label=document.createElement('span');label.textContent=feature.name;shape.bindTooltip(label).on('click',event=>{L.DomEvent.stopPropagation(event.originalEvent);featureCallback.current?.(layer.id,feature.id);}).addTo(group);
    }
    return () => { instance.removeLayer(group); };
  },[geographicLayers]);
  useEffect(() => {
    const instance = map.current; if (!instance || !pickedLocation) return;
    const marker = L.circleMarker([pickedLocation.latitude, pickedLocation.longitude], { radius: 10, color: '#fff', fillColor: '#f59e0b', fillOpacity: 1, weight: 3 }).addTo(instance);
    return () => { instance.removeLayer(marker); };
  }, [pickedLocation]);
  useEffect(() => {
    const instance = map.current; if (!instance || route.length < 2) return;
    const line = L.polyline(route.map(point => [point.latitude, point.longitude] as L.LatLngTuple), { color: '#22d3ee', weight: 5, opacity: 0.95 }).addTo(instance);
    instance.fitBounds(line.getBounds(), { padding: [35, 35], maxZoom: 15 });
    return () => { instance.removeLayer(line); };
  }, [route]);
  useEffect(() => {
    if (fitCoordinates?.length && map.current) {
      const next=mapFrame(fitCoordinates,fitScope);
      const fit=shouldFit(lastFit.current,next,map.current.getZoom());
      lastFit.current=next;
      if(!fit)return;
      map.current.invalidateSize({animate:false});
      const roomForControls = fill && map.current.getSize().y >= 210;
      map.current.fitBounds(L.latLngBounds(fitCoordinates.map(point => [point.latitude, point.longitude])), {
        animate:false, paddingTopLeft:[35,roomForControls?88:35], paddingBottomRight:[35,roomForControls?55:35],
        maxZoom:fitCoordinates.length > 1 ? 19 : 17,
      });
    }
  }, [fitCoordinates,fitScope,fill]);
  useEffect(()=>{
    if(closeUp)map.current?.setView([closeUp.latitude,closeUp.longitude],DETAIL_ZOOM,{animate:false});
  },[closeUp]);
  const fitPoints = () => {
    const rows = currentBounds.current;
    if (rows.length) map.current?.fitBounds(L.latLngBounds(rows.map(point => [point.latitude, point.longitude])), { padding: [35, 35], maxZoom: fitCoordinates && rows.length > 1 ? 19 : 16 });
    else map.current?.setView([center.latitude, center.longitude], 13);
  };
  return <div className={`relative isolate z-0 overflow-hidden ${fill?'h-full':'rounded-xl border border-slate-700'}`} data-testid="satellite-map">
    <div ref={container} aria-label={layer === 'satellite' ? 'Mapa satelital HD' : 'Mapa de calles'} style={{ height: fill?'100%':compact ? 260 : expanded ? 'min(80vh, 800px)' : 'min(65vh, 560px)', minHeight: fill?0:compact ? 260 : 360 }} />
    <div className="absolute right-3 top-3 z-[1000] flex gap-1 rounded-lg bg-slate-950/90 p-1 text-white shadow-lg">
      <button type="button" aria-label={fitLabel || (fitCoordinates ? 'Ver recorrido completo' : 'Ajustar ubicaciones')} title={fitLabel || (fitCoordinates ? 'Ver recorrido completo' : 'Ajustar ubicaciones')} onClick={fitPoints} className="min-h-12 min-w-12 rounded p-3 hover:bg-slate-700"><Crosshair size={20} /></button>
      <button type="button" aria-label="Centrar mapa" title="Centrar mapa" onClick={() => map.current?.setView([center.latitude, center.longitude], 13)} className="min-h-12 min-w-12 rounded p-3 hover:bg-slate-700"><RotateCcw size={20} /></button>
      {!compact && !fill && <button type="button" aria-label={expanded ? 'Reducir mapa' : 'Ampliar mapa'} title={expanded ? 'Reducir mapa' : 'Ampliar mapa'} onClick={() => setExpanded(value => !value)} className="min-h-12 min-w-12 rounded p-3 hover:bg-slate-700"><Expand size={20} /></button>}
    </div>
    {zoom>=(layer==='streets'?STREETS_NATIVE+1:21) && <div className="pointer-events-none absolute left-3 top-24 z-[1000] rounded-md bg-slate-950/90 px-2 py-1 text-[11px] font-semibold text-white shadow-md">{zoom===DETAIL_ZOOM?'Zoom máximo':'Zoom '+zoom}</div>}
    {crowded && <p role="status" className="pointer-events-none absolute bottom-7 left-1/2 z-[1000] -translate-x-1/2 w-max max-w-[90%] rounded-lg bg-slate-950/90 px-3 py-2 text-center text-xs text-white">Acerca el mapa o consulta la lista de registros</p>}
    {tileFailure && <p role="alert" className="absolute left-14 right-3 top-16 z-[1000] rounded-lg bg-slate-950/95 p-3 text-xs text-amber-200">No se pudieron cargar las imágenes. Cambie a Calles o Google Maps y compruebe la conexión.</p>}
  </div>;
};
