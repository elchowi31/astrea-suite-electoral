import {test} from 'node:test';
import assert from 'node:assert/strict';
import {leaderTeamRole,leadersByCoordinator,sortLeaderTeam,validateLeaderTeam} from '../src/lib/leaderTeam';
import {buildDemoBundle} from '../src/data/demoSeed';
import {prepareDemoPresentation} from '../src/data/demoPresentation';
import {patchDemoBundle,realRecordFromDemo,demoRows} from '../src/lib/demoWorkspace';
import type {Leader,UserProfile} from '../src/types';

const base={tenantId:'team',zoneOrDistrict:'',department:'Cesar',municipality:'Astrea',veredaOrBarrio:'',commune:'',voteTarget:10,votesCommitted:0,activistsCount:0,phone:'',email:'',status:'Activo' as const,budgetAllocated:0};
const coord:Leader={...base,id:'c1',fullName:'Zoila Coordinadora',teamRole:'Coordinador'};
const legacy:Leader={...base,id:'l0',fullName:'Ana Antigua'};
const leader:Leader={...base,id:'l1',fullName:'Beto Líder',teamRole:'Líder',coordinatorId:'c1'};

test('Las fichas sin rol se tratan como líderes y los coordinadores se listan primero',()=>{
  assert.equal(leaderTeamRole(legacy),'Líder');
  assert.deepEqual(sortLeaderTeam([legacy,leader,coord]).map(row=>row.id),['c1','l1','l0']);
  assert.deepEqual(leadersByCoordinator([legacy,leader,coord]).get('c1')?.map(row=>row.id),['l1']);
});

test('La jerarquía solo admite líderes a cargo de un coordinador existente',()=>{
  const rows=[coord,leader,legacy];
  assert.equal(validateLeaderTeam(leader,rows),null);
  assert.match(validateLeaderTeam({...coord,coordinatorId:'c1'},rows)!,/no tiene coordinador/);
  assert.match(validateLeaderTeam({...leader,id:'c9',coordinatorId:'c9'},rows)!,/propio coordinador/);
  assert.match(validateLeaderTeam({...leader,coordinatorId:'l0'},rows)!,/«Coordinador»/);
});

const profile:UserProfile={uid:'user',tenantId:'team',role:'AdminTenant',email:'test@example.invalid',displayName:'Prueba',active:true,createdAt:'2026-10-13',department:'Cesar',municipality:'Astrea'};
test('Los datos de prueba muestran un coordinador por municipio y se editan con la misma validación',()=>{
  const raw=buildDemoBundle('team',profile),shown=prepareDemoPresentation(raw);
  const coordinators=shown.leaders.filter(row=>row.teamRole==='Coordinador');
  assert.equal(coordinators.length,new Set(shown.leaders.map(row=>row.municipality)).size);
  const member=shown.leaders.find(row=>row.teamRole==='Líder')!;
  assert.equal(shown.leaders.find(row=>row.id===member.coordinatorId)?.teamRole,'Coordinador');
  const other=shown.leaders.find(row=>row.teamRole==='Líder'&&row.id!==member.id)!;
  assert.throws(()=>patchDemoBundle(raw,'lideres',member.id,{coordinatorId:other.id},member),/«Coordinador»/);
  const owner=coordinators.find(row=>row.id===member.coordinatorId)!;
  assert.throws(()=>patchDemoBundle(raw,'lideres',owner.id,{teamRole:'Líder'},owner),/líderes a cargo/);
  const promoted=coordinators.find(row=>row.municipality!==member.municipality)!;
  const next=patchDemoBundle(raw,'lideres',member.id,{coordinatorId:promoted.id},member);
  assert.equal(demoRows(next,'lideres').find(row=>row.id===member.id)?.coordinatorId,promoted.id);
  const now=new Date().toISOString();
  assert.throws(()=>realRecordFromDemo('lideres',{...owner,coordinatorId:'x'},{fullName:'Coordinadora real',assignedCandidateId:null,phone:null,email:null},'real','user',false,now),/no tiene coordinador/);
  assert.equal(realRecordFromDemo('lideres',owner,{fullName:'Coordinadora real',assignedCandidateId:null,phone:null,email:null},'real','user',false,now).teamRole,'Coordinador');
});
