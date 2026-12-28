import React, { useEffect, useState, useRef } from 'react';
import { APIProvider, AdvancedMarker, Map, Pin, useMap } from '@vis.gl/react-google-maps';
import { googleLocationUrl, type Coordinate, type TerritoryPoint } from '../lib/territorialMaps';
import type { GeographicLayer } from '../lib/geographicImport';
import {DETAIL_ZOOM,mapFrame,shouldFit,type MapFrame} from '../lib/mapZoom';
import { badgeStyle, markerColor, markerLayout } from '../lib/markerLayout';

const API_KEY = import.meta.env.VITE_GOOGLE_MAPS_PLATFORM_KEY || '';
interface Props {
  markerLabels?: Record<string, string>;
  center: Coordinate; closeUp?:Coordinate; fitScope?:string; points: TerritoryPoint[]; route: Coordinate[]; pickedLocation: Coordinate | null;
  onSelectPoint: (point: TerritoryPoint) => void; onPickLocation: (point: Coordinate) => void;
  geographicLayers?: GeographicLayer[]; fitCoordinates?:Coordinate[];fill?:boolean;onSelectFeature?:(layerId:string,featureId:string)=>void;
}
const GoogleOverlays: React.FC<Pick<Props, 'center' | 'closeUp' | 'fitScope' | 'route' | 'geographicLayers'|'fitCoordinates'|'onSelectFeature'>> = ({ center, closeUp, fitScope, route, geographicLayers=[], fitCoordinates,onSelectFeature }) => {
  const map = useMap();
  const featureCallback=useRef(onSelectFeature);featureCallback.current=onSelectFeature;
  useEffect(() => { map?.panTo({ lat: center.latitude, lng: center.longitude }); }, [map, center.latitude,center.longitude]);
  useEffect(() => {
    if (!map || route.length < 2) return;
    const line = new google.maps.Polyline({ map, path: route.map(point => ({ lat: point.latitude, lng: point.longitude })), strokeColor: '#00c9dd', strokeWeight: 5 });
    const bounds = new google.maps.LatLngBounds(); route.forEach(point => bounds.extend({ lat: point.latitude, lng: point.longitude })); map.fitBounds(bounds, 35);
    return () => line.setMap(null);
  }, [map, route]);
  useEffect(()=> {
    if(!map)return; const shapes:(google.maps.Polyline|google.maps.Polygon)[]=[];
    for(const layer of geographicLayers) for(const feature of layer.features) for(const geometry of feature.geometries) {
      if(geometry.type==='Point')continue; const path=geometry.coordinates.map(point=>({lat:point.latitude,lng:point.longitude}));
      const shape=geometry.type==='Polygon' ? new google.maps.Polygon({map,paths:[path,...(geometry.holes||[]).map(hole=>hole.coordinates.map(point=>({lat:point.latitude,lng:point.longitude})))],strokeColor:'#f59e0b',strokeWeight:3,fillColor:'#f59e0b',fillOpacity:0.12}) : new google.maps.Polyline({map,path,strokeColor:'#f59e0b',strokeWeight:4}); shapes.push(shape);
    }
    const items=geographicLayers.flatMap(layer=>layer.features.flatMap(feature=>feature.geometries.filter(g=>g.type!=='Point').map(()=>({layerId:layer.id,featureId:feature.id}))));
    shapes.forEach((shape,i)=>shape.addListener('click',()=>featureCallback.current?.(items[i].layerId,items[i].featureId)));
    return ()=>shapes.forEach(shape=>{google.maps.event.clearInstanceListeners(shape);shape.setMap(null);});
  },[map,geographicLayers]);
  const lastFit=useRef<MapFrame | undefined>(undefined);
  useEffect(()=>{
    if(!map||!fitCoordinates?.length)return;
    const next=mapFrame(fitCoordinates,fitScope);
    const fit=shouldFit(lastFit.current,next,map.getZoom()??13);
    lastFit.current=next;
    if(!fit)return;
    const bounds=new google.maps.LatLngBounds();
    fitCoordinates.forEach(point=>bounds.extend({lat:point.latitude,lng:point.longitude}));
    map.fitBounds(bounds,35);
    if(fitCoordinates.length===1)map.setZoom(17);
  },[map,fitCoordinates,fitScope]);
  useEffect(()=>{
    if(!map||!closeUp)return;
    const type=map.mapTypes.get(map.getMapTypeId()||'hybrid');
    // Google limita el acercamiento al nivel disponible para este tipo de mapa.
    map.moveCamera({center:{lat:closeUp.latitude,lng:closeUp.longitude},zoom:type?.maxZoom??DETAIL_ZOOM});
  },[map,closeUp]);
  return null;
};
const GooglePoints: React.FC<Pick<Props,'points'|'markerLabels'|'onSelectPoint'>> = ({points,markerLabels,onSelectPoint}) => {
  const map = useMap();
  const [layout,setLayout] = useState(()=>markerLayout([],0,0));
  useEffect(()=>{
    if (!map) return;
    const labeled = points.filter(p=>markerLabels?.[p.id]);
    if (!labeled.length) { setLayout(markerLayout([],0,0)); return; }
    // La proyección en píxeles del visor también tiene en cuenta inclinación y giro.
    const overlay = new google.maps.OverlayView();
    let lines:google.maps.Polyline[] = [];
    let ready = false;
    const arrange = ()=>{
      const projection = overlay.getProjection();
      if (!projection) return;
      ready = true;
      lines.forEach(line=>line.setMap(null));
      lines = [];
      const anchors = labeled.flatMap(point=>{
        const location = new google.maps.LatLng(point.latitude,point.longitude);
        const pixel = projection.fromLatLngToContainerPixel(location);
        return pixel ? [{id:point.id,x:pixel.x,y:pixel.y,location}] : [];
      });
      const viewport = map.getDiv();
      const next = markerLayout(anchors,viewport.clientWidth,viewport.clientHeight);
      for (const p of anchors) {
        const offset = next.offsets.get(p.id);
        if (!offset || Math.hypot(offset.x,offset.y)<next.size/2) continue;
        const end = projection.fromContainerPixelToLatLng(new google.maps.Point(p.x+offset.x,p.y+offset.y));
        if (end) lines.push(new google.maps.Polyline({
          map,path:[p.location,end],clickable:false,strokeColor:'#fff',strokeWeight:2,
          icons:[{offset:'0%',icon:{path:google.maps.SymbolPath.CIRCLE,scale:3,strokeColor:'#fff',strokeWeight:1.5,fillColor:'#0f172a',fillOpacity:1}}],
        }));
      }
      setLayout(next);
    };
    overlay.onAdd = overlay.onRemove = ()=>{};
    overlay.draw = ()=>{if (!ready) arrange();};
    overlay.setMap(map);
    const listener = map.addListener('idle',arrange);
    return ()=>{
      listener.remove();
      overlay.setMap(null);
      lines.forEach(line=>line.setMap(null));
    };
  },[map,points,markerLabels]);
  return <>
    {points.map(point=>{
      const badge = markerLabels?.[point.id];
      const shift = layout.offsets.get(point.id);
      const anchors = badge ? {
        anchorLeft:((shift?.x || 0)-layout.size/2)+'px',
        anchorTop:((shift?.y || 0)-layout.size/2)+'px',
      } : {};
      return <AdvancedMarker key={point.id} position={{lat:point.latitude,lng:point.longitude}} {...anchors}
        title={`Ver ${point.name}`} onClick={()=>onSelectPoint(point)}>
        {badge ? <span style={badgeStyle(badge,markerColor(point),false,layout.size)}>{badge}</span> :
          <Pin background={markerColor(point)} borderColor="#fff" glyphColor="#fff"/>}
      </AdvancedMarker>;
    })}
    {layout.crowded && <p role="status" className="pointer-events-none absolute bottom-7 left-1/2 z-10 -translate-x-1/2 w-max max-w-[90%] rounded-lg bg-slate-950/90 px-3 py-2 text-center text-xs text-white">Acerca el mapa o consulta la lista de registros</p>}
  </>;
};

export const GoogleTerritorialMap: React.FC<Props> = props => {
  const [failed, setFailed] = useState(!API_KEY);
  useEffect(() => {
    const previous = (window as any).gm_authFailure;
    (window as any).gm_authFailure = () => { setFailed(true); previous?.(); };
    return () => { (window as any).gm_authFailure = previous; };
  }, []);
  if (failed) return <div className="rounded-xl border border-amber-700 bg-slate-950 p-6 text-sm text-slate-300">
    <p>Google Maps no pudo cargar el visor. El mapa satelital y el mapa de calles siguen disponibles.</p>
    <a href={googleLocationUrl(props.center)} target="_blank" rel="noreferrer" className="mt-3 inline-block text-cyan-300 underline">Abrir esta zona en Google Maps</a>
  </div>;
  return <APIProvider apiKey={API_KEY} onError={() => setFailed(true)}>
    <div className="isolate overflow-hidden" style={{ height: props.fill?'100%':'min(65vh, 560px)', minHeight: props.fill?0:360 }} data-testid="google-map">
      <Map defaultCenter={{ lat: props.center.latitude, lng: props.center.longitude }} defaultZoom={13}
        mapTypeId="hybrid" mapId={import.meta.env.VITE_GOOGLE_MAPS_MAP_ID || 'DEMO_MAP_ID'} gestureHandling="greedy" zoomControl={true} cameraControl={false}
        onClick={event => { if (event.detail.latLng) props.onPickLocation({ latitude: event.detail.latLng.lat, longitude: event.detail.latLng.lng }); }}>
        <GooglePoints points={props.points} markerLabels={props.markerLabels} onSelectPoint={props.onSelectPoint}/>
        {props.pickedLocation && <AdvancedMarker position={{ lat: props.pickedLocation.latitude, lng: props.pickedLocation.longitude }} title="Ubicación seleccionada"><Pin background="#f59e0b" /></AdvancedMarker>}
        <GoogleOverlays center={props.center} fitScope={props.fitScope} closeUp={props.closeUp} route={props.route} geographicLayers={props.geographicLayers} fitCoordinates={props.fitCoordinates} onSelectFeature={props.onSelectFeature}/>
      </Map>
    </div>
  </APIProvider>;
};
