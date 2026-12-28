import test from 'node:test';
import assert from 'node:assert/strict';
import { badgeStyle, markerColor, markerDimensions, markerText } from '../src/lib/markerLayout';
import { groupMapMarkers, pointsAtSameLocation, type TerritoryPoint } from '../src/lib/territorialMaps';

const point=(id:string, longitude=-73.9785):TerritoryPoint=>({
  id,recordId:id,type:'member',name:id,subtitle:'',municipality:'Astrea',status:'',
  latitude:9.4981,longitude,
});

test('el centro del círculo coincide con el punto con y sin rótulo, incluso al seleccionarlo',()=>{
  for (const label of ['', '1', '2', '112']) {
    const {size,radius}=markerDimensions(label);
    assert.equal(size,label ? 32 : 20);
    for (const active of [false,true]) {
      const style=badgeStyle(label,'#9333ea',active);
      assert.equal(style.width,2*radius+'px');
      assert.equal(style.height,2*radius+'px');
      assert.equal(style.boxSizing,'border-box');
      assert.equal(style.borderRadius,'50%');
    }
  }
});

test('en la misma casa dos coordenadas cercanas conservan su posición y su propio conteo',()=>{
  const rows=[point('a'),point('b',-73.9785001),point('c',-73.976)];
  const original=structuredClone(rows);
  const {markers,labels}=groupMapMarkers(rows,'','inscritos');
  assert.deepEqual(markers,original);
  assert.deepEqual(labels,{a:'1',b:'1',c:'1'});
  assert.deepEqual(markers.map(p=>markerText(labels[p.id])),['','','']);
  assert.deepEqual(rows,original);
});

test('un conteo de dos solo corresponde al GPS repetido y permite recorrer sus fichas',()=>{
  const rows=[point('a'),point('b'),point('c',-73.9785001)];
  const {markers,labels}=groupMapMarkers(rows,'b','inscritos');
  assert.deepEqual(labels,{b:'2',c:'1'});
  assert.deepEqual(markers.map(p=>markerText(labels[p.id])),['2','']);
  assert.equal(markers[0].longitude,rows[1].longitude);
  assert.equal(markers[0].latitude,rows[1].latitude);
  assert.deepEqual(pointsAtSameLocation(rows,markers[0]),rows.slice(0,2));
  assert.equal(markerColor(markers[0]),'#9333ea');
});

test('si varios GPS se muestran en una misma zona aproximada, se conserva cada identidad',()=>{
  const rows=Array.from({length:112},(_,i)=>({...point('p'+i),gpsKey:'gps'+i}));
  const {markers,labels}=groupMapMarkers(rows,'','envíos');
  assert.deepEqual(markers,rows);
  assert.equal(Object.keys(labels).length,112);
  assert.ok(markers.every(p=>labels[p.id]==='1' && markerText(labels[p.id])===''));
});

test('al filtrar un GPS el punto cambia entre uno y varios sin alterar el conteo',()=>{
  const entries=Array.from({length:112},(_,i)=>point('m'+i));
  for(const n of [1,2,3,10,112,2,1]){
    const {markers,labels}=groupMapMarkers(entries.slice(0,n),'','envíos');
    assert.equal(markers.length,1);
    const value=labels[markers[0].id];
    const badge=markerText(value);
    assert.equal(value,String(n));
    assert.equal(badge,n===1?'':String(n));
    assert.ok(badge!==undefined);
    assert.equal(markerDimensions(badge).size,n===1?20:32);
  }
});

test('los rótulos de rutas y los marcadores sin conteo conservan su presentación',()=>{
  assert.equal(markerText(),undefined);
  for(const manual of ['A','B','•','1']) assert.equal(markerText(undefined,manual),manual);
});
