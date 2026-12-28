import L from 'leaflet';
import {imageryTile, IMAGERY_FLOOR} from '../lib/mapZoom';

// En una misma pantalla la cobertura de Esri puede cambiar de un cuadro al siguiente.
// Cargar solo los cuadros visibles y recortar el sector equivalente si falta el nivel solicitado.
export class WorldImageryLayer extends L.GridLayer {
  constructor(options:L.GridLayerOptions) {
    super(options);
    this.on('tileunload',({tile}:L.TileEvent)=>{
      const image=tile.querySelector('img');
      if(image){image.onload=image.onerror=null;image.removeAttribute('src');}
    });
  }

  protected createTile(coords:L.Coords,done:L.DoneCallback){
    const tile=document.createElement('div');
    tile.style.overflow='hidden';
    const image=document.createElement('img');
    image.alt='';
    image.draggable=false;
    Object.assign(image.style,{width:'100%',height:'100%',maxWidth:'none',transformOrigin:'0 0',display:'block'});
    tile.appendChild(image);
    let level=coords.z;
    const request=()=>{
      const {url,offsetX,offsetY,scale}=imageryTile(coords,level);
      image.style.transform='translate('+offsetX*100+'%,'+offsetY*100+'%) scale('+scale+')';
      image.src=url;
    };
    image.onload=()=>done(undefined,tile);
    image.onerror=()=>{
      if(level<=IMAGERY_FLOOR || navigator.onLine===false){
        done(new Error('Sin imagen disponible para esta zona'),tile);
        return;
      }
      level--;
      request();
    };
    request();
    return tile;
  }
}
