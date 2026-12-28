import type {Coordinate} from './territorialMaps';

// El zoom de pantalla y el último nivel publicado por cada proveedor son independientes.
export const DETAIL_ZOOM = 24;
export const SATELLITE_NATIVE = 23;
export const STREETS_NATIVE = 19;
export const IMAGERY_FLOOR = 17;

/** La imagen de un nivel anterior contiene 2×2 cuadros por cada nivel de diferencia. */
export function imageryTile({x,y,z}:{x:number;y:number;z:number},level:number) {
  const scale=2**(z-level);
  const column=Math.floor(x/scale),row=Math.floor(y/scale);
  return {
    url:'https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/'+level+'/'+row+'/'+column+'?blankTile=false',
    scale, offsetX:column*scale-x, offsetY:row*scale-y,
  };
}

export type MapFrame={scope:string;bounds:string};
export function mapFrame(points:Coordinate[],scope=''):MapFrame {
  let south=90,north=-90,west=180,east=-180;
  for(const point of points){
    south=Math.min(south,point.latitude); north=Math.max(north,point.latitude);
    west=Math.min(west,point.longitude); east=Math.max(east,point.longitude);
  }
  return {scope,bounds:[south,west,north,east].join(',')};
}

/** Al revisar una ubicación en detalle los datos se actualizan sin alejar la cámara. */
export function shouldFit(previous:MapFrame|undefined,next:MapFrame,zoom:number){
  if(!previous || previous.scope!==next.scope)return true;
  return previous.bounds!==next.bounds && (!next.scope || zoom<18);
}
