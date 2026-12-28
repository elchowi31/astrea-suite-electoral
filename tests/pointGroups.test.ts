import assert from 'node:assert/strict';
import test from 'node:test';
import {markerText} from '../src/lib/markerLayout';
import {displayGroups, gpsBreakdown} from '../src/lib/pointGroups';
import {pavingCoverage, surveyPointId} from '../src/lib/surveyMap';
import {pointsAtSameLocation, type TerritoryPoint} from '../src/lib/territorialMaps';

function submission(id:string, gpsKey:string, longitude=-73.978):TerritoryPoint {
  return {
    id:surveyPointId('encuesta',id),recordId:id,type:'survey',gpsKey,
    latitude:9.498,longitude,name:'Encuesta',subtitle:'',municipality:'Astrea',status:'',
  };
}

test('los 112 envíos de 27 zonas se pueden reconstruir sumando números y puntos individuales',()=>{
  // Datos ficticios. Cada envío tiene un GPS distinto o pendiente de verificar.
  const sizes=[1,6,6,4,1,1,1,1,11,1,6,4,1,2,6,14,9,7,3,7,4,1,6,3,4,1,1];
  const rows=sizes.flatMap((size,i)=>Array.from({length:size},(_,j)=>{
    const id=i+'-'+j;
    return submission(id,(i===1&&j<2?'individual:':'gps-')+id,(-73978+i)/1000);
  }));
  const before=structuredClone(rows);
  const {markers,labels,byId,total,singles}=displayGroups(rows);
  assert.equal(total,112);
  assert.equal(markers.length,27);
  assert.equal(new Set(markers.map(p=>p.longitude)).size,27);
  assert.equal(Object.keys(labels).length,27);
  assert.deepEqual(markers.map(p=>Number(labels[p.id])),sizes);
  assert.equal(singles,sizes.filter(n=>n===1).length);
  assert.equal(markers.reduce((sum,p)=>sum+Number(markerText(labels[p.id])),singles),112);
  assert.equal(markers.reduce((sum,p)=>sum+Number(markerText(labels[p.id])||1),0),112);
  const listed=markers.flatMap(marker=>{
    const group=byId.get(marker.id);
    assert.ok(group);
    assert.equal(group.total,Number(labels[marker.id]));
    assert.equal(group.members.length,group.total);
    assert.ok(group.members.every(item=>item.longitude===marker.longitude && byId.get(item.id)===group));
    return group.members;
  });
  assert.equal(listed.filter(p=>p.gpsKey?.startsWith('individual:')).length,2);
  assert.equal(markers.reduce((sum,p)=>sum+gpsBreakdown(byId.get(p.id)!.members).pending,0),2);
  assert.deepEqual(listed.map(p=>p.id).sort(),rows.map(p=>p.id).sort());
  assert.equal(byId.size,112);
  assert.deepEqual(rows,before);
});

test('la zona reúne las fichas y conserva por separado las coincidencias exactas y pendientes',()=>{
  const rows=[submission('a','igual'),submission('b','igual'),submission('c','otro'),
    submission('d','individual:d'),submission('e','individual:e')];
  const selected=rows[2];
  const {markers,labels,byId}=displayGroups(rows,selected.id);
  assert.equal(markers.length,1);
  assert.equal(markers[0].id,selected.id);
  assert.deepEqual(labels,{[selected.id]:'5'});
  assert.equal(displayGroups(rows).markers[0].id,rows[0].id);
  const group=byId.get(selected.id);
  assert.ok(group);
  const gps=gpsBreakdown(group.members);
  assert.equal(gps.distinct,2);
  assert.equal(gps.pending,2);
  assert.equal(gps.byId.size,3);
  assert.deepEqual(gps.byId.get(rows[0].id),{number:1,count:2});
  assert.deepEqual(gps.byId.get(rows[1].id),gps.byId.get(rows[0].id));
  assert.deepEqual(gps.byId.get(rows[2].id),{number:2,count:1});
  assert.equal(gps.byId.has(rows[3].id),false);
  assert.equal(gps.byId.has(rows[4].id),false);
  assert.deepEqual(pointsAtSameLocation(group.members,rows[0]).map(p=>p.recordId),['a','b']);
  for(const p of rows.slice(2))assert.deepEqual(pointsAtSameLocation(group.members,p),[p]);
});

test('25 posiciones visibles y 112 envíos con 2 pendientes conservan el total al verificar el GPS',()=>{
  // Distribución sintética en tres sectores de 6, 12 y 7 posiciones. La captura no contiene los conteos por zona.
  const sizes=[1,6,6,4,1,1, 1,1,11,1,6,4,1,2,6,14,9,7, 3,7,4,1,6,3,4];
  const rows=sizes.flatMap((size,i)=>Array.from({length:size},(_,j)=>({
    ...submission(i+'-'+j,'gps-'+i+'-'+j,(-73978+i%5)/1000),
    latitude:(9498+Math.floor(i/5))/1000,
  })));
  const pending=['p','q'].map(id=>submission(id,'individual:'+id,rows[1].longitude));
  const before=displayGroups([...rows,...pending]);
  assert.equal(before.markers.length,25);
  assert.equal(before.byId.size,112);
  assert.equal(before.singles,8);
  const numbers=before.markers.map(m=>markerText(before.labels[m.id])).filter(Boolean);
  assert.equal(numbers.length,17);
  assert.equal(numbers.reduce((sum,n)=>sum+Number(n),0),104);
  assert.equal(before.total,112);
  const group=before.byId.get(pending[0].id)!;
  assert.equal(group.total,8);
  const gps=gpsBreakdown(group.members);
  assert.equal(gps.distinct,6);
  assert.equal(gps.pending,2);
  const after=displayGroups([...rows,...pending.map(p=>({...p,gpsKey:rows[1].gpsKey}))]);
  assert.deepEqual(after.labels,before.labels);
  const verified=gpsBreakdown(after.byId.get(pending[0].id)!.members);
  assert.equal(verified.pending,0);
  assert.equal(verified.distinct,6);
  assert.equal(verified.byId.get(pending[0].id)?.count,3);
  assert.equal(verified.byId.get(pending[1].id)?.number,verified.byId.get(rows[1].id)?.number);
});

test('la cercanía por sí sola no une los GPS ni en latitud ni en longitud',()=>{
  const a={...submission('a','x'),type:'delivery' as const,gpsKey:undefined};
  const b={...a,id:'b',recordId:'b'};
  const c={...a,id:'c',recordId:'c',longitude:a.longitude+1e-7};
  const d={...a,id:'d',recordId:'d',latitude:a.latitude+1e-7};
  const {markers,labels,byId,total}=displayGroups([a,b,c,d],b.id);
  assert.equal(total,4);
  assert.deepEqual(markers.map(p=>[p.id,labels[p.id]]),[['b','2'],['c','1'],['d','1']]);
  assert.deepEqual(byId.get(b.id)?.members,[a,b]);
  assert.deepEqual(byId.get(c.id)?.members,[c]);
  assert.deepEqual(byId.get(d.id)?.members,[d]);
});

test('filtrar o cambiar de encuesta no conserva fichas de una selección anterior',()=>{
  const a=submission('7','gps-a');
  const b={...submission('7','gps-b'),id:surveyPointId('otra','7')};
  const all=displayGroups([a,b],a.id);
  const filtered=displayGroups([b],a.id);
  assert.equal(filtered.total,1);
  assert.equal(filtered.byId.has(a.id),false);
  assert.deepEqual(filtered.byId.get(b.id)?.members,[b]);
  assert.equal(markerText(filtered.labels[b.id]),'');
  assert.deepEqual(all.byId.get(a.id)?.members,[a,b]);
  assert.equal(all.labels[a.id],'2');
  const none=displayGroups([],a.id);
  assert.equal(none.total,0);
  assert.equal(none.byId.size,0);
  assert.deepEqual(none.markers,[]);
  assert.deepEqual(none.labels,{});
});

test('pavimentación suma visitas por zona a partir de los conteos agregados sin inventar encuestados',()=>{
  const coverage=pavingCoverage([
    {latitude:9.501,longitude:-73.979,count:6,pointCounts:[3,2,1]},
    {latitude:9.502,longitude:-73.981,count:2,unverified:true},
    {latitude:9.52,longitude:-73.98,count:4,pointCounts:[4]},
  ]);
  const {markers,labels,byId,total,singles}=displayGroups(coverage.markers,'',coverage.labels);
  assert.equal(total,12);
  assert.equal(total,coverage.count);
  assert.equal(singles,0);
  assert.equal(markers.length,2);
  assert.deepEqual(markers.map(p=>labels[p.id]),['8','4']);
  for(const p of markers){
    const group=byId.get(p.id);
    assert.ok(group);
    assert.equal(group.total,Number(labels[p.id]));
    assert.equal(group.total,group.members.reduce((sum,m)=>sum+Number(coverage.labels[m.id]),0));
    assert.ok(group.members.every(m=>m.recordId===''));
  }
  assert.equal(byId.get(markers[0].id)?.members.length,5);
  assert.equal(byId.get(markers[1].id)?.members.length,1);
});
