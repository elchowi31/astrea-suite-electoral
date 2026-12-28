import test from 'node:test';
import assert from 'node:assert/strict';
import {DETAIL_ZOOM,SATELLITE_NATIVE,STREETS_NATIVE,IMAGERY_FLOOR,imageryTile,mapFrame,shouldFit} from '../src/lib/mapZoom';

test('El zoom permite ampliar sin pedir niveles de imagen inexistentes',()=>{
  assert.equal(DETAIL_ZOOM,24);
  assert.deepEqual([SATELLITE_NATIVE,STREETS_NATIVE],[23,19]);
  assert(DETAIL_ZOOM>SATELLITE_NATIVE);
});
test('El respaldo de cada imagen conserva fila, columna y posición dentro del área superior',()=>{
  for(let level=23;level>=IMAGERY_FLOOR;level--){
    const x=3111186,y=2926581;
    const {url,offsetX,offsetY,scale}=imageryTile({x,y,z:23},level);
    assert.equal(scale,2**(23-level));
    assert.equal(offsetX+x,Math.floor(x/scale)*scale);
    assert.equal(offsetY+y,Math.floor(y/scale)*scale);
    assert(url.endsWith('/'+level+'/'+Math.floor(y/scale)+'/'+Math.floor(x/scale)+'?blankTile=false'));
  }
});
test('Cerrar la ficha o renovar el GPS no deshace un acercamiento manual',()=>{
  const a={latitude:9.4,longitude:-74.1},b={latitude:9.5,longitude:-74.2};
  const current=mapFrame([a,b],'sorteo');
  assert(shouldFit(undefined,current,22));
  assert(!shouldFit(current,mapFrame([b,a,a],'sorteo'),14));
  assert(!shouldFit(current,mapFrame([a],'sorteo'),24));
  assert(shouldFit(current,mapFrame([a],'sorteo'),13));
  assert(shouldFit(current,mapFrame([a,b],'otro filtro'),24));
});
