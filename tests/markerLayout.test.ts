import test from 'node:test';
import assert from 'node:assert/strict';
import { BADGE_SIZE, markerLayout } from '../src/lib/markerLayout';

type Position = {id:string;x:number;y:number};
const cluster = (count:number,x=167,y=240)=>Array.from({length:count},(_,i)=>({id:'id-'+i,x,y}));
const distinct = (points:Position[],width=335,height=480)=>{
  const result = markerLayout(points,width,height);
  assert.equal(result.crowded,false);
  const placed = points.map(p=>{
    const d = result.offsets.get(p.id) || {x:0,y:0};
    const x=p.x+d.x, y=p.y+d.y;
    assert(x>=result.size/2 && x<=width-result.size/2);
    assert(y>=result.size/2 && y<=height-result.size/2);
    return {x,y};
  });
  for (const [i,p] of placed.entries()) for (const q of placed.slice(0,i)) {
    assert(Math.hypot(p.x-q.x,p.y-q.y)>result.size);
  }
  return result;
};

test('tres inscripciones con tres GPS se ven por separado incluso cuando dos caen en el mismo píxel',()=>{
  const points=[{id:'aislado',x:104,y:210},{id:'primero',x:168,y:210},{id:'segundo',x:168,y:210}];
  const original=structuredClone(points);
  const result=distinct(points);
  assert.equal(result.offsets.size,2);
  assert(!result.offsets.has('aislado'));
  assert(result.offsets.get('primero')!.x<0);
  assert(result.offsets.get('segundo')!.x>0);
  assert.deepEqual(points,original);
  assert.deepEqual(distinct([...points].reverse()),result);
});

test('al acercar el mapa desaparecen los desplazamientos y se conserva el GPS',()=>{
  const points=[{id:'a',x:30,y:50},{id:'b',x:30.1,y:49.99},{id:'c',x:31,y:48}];
  assert.equal(distinct(points).offsets.size,3);
  const zoomed=points.map((p,i)=>({...p,x:30+90*i}));
  assert.equal(distinct(zoomed).offsets.size,0);
  assert.equal(markerLayout([...zoomed,{id:'fuera',x:-1,y:42}],335,480).offsets.size,0);
});

test('los 14 marcadores con la misma ubicación visible caben en móvil sin perder sus claves',()=>{
  for (const [x,y] of [[167,240],[35,88],[300,420],[35,35]]) {
    const result=distinct(cluster(14,x,y));
    assert.equal(result.offsets.size,14);
    assert.equal(result.size,BADGE_SIZE);
  }
});

test('si 112 marcadores tienen el mismo centro se usan etiquetas compactas y se avisa al agotar el espacio',()=>{
  const points=cluster(112);
  const compact=distinct(points);
  assert.equal(compact.offsets.size,112);
  assert(compact.size<BADGE_SIZE);
  const short=markerLayout(cluster(112,80,60),160,120);
  assert(short.crowded);
  assert.equal(short.offsets.size+short.hidden,112);
  for (const d of short.offsets.values()) assert(Math.hypot(d.x,d.y)<=170);
});
