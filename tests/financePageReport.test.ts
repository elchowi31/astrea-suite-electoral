import test from 'node:test';
import assert from 'node:assert/strict';
import type {CampaignExpense,DonorContribution} from '../src/types';
import {expenseReport,financialTimeline,leaderBudget} from '../src/lib/financePageReport';

const gasto:CampaignExpense={id:'privado',tenantId:'A',description:'privado',invoiceNumber:'privado',notes:'privado',
  component:'Transporte y Movilización',amount:80000,date:'2026-07-01',status:'Pagado',municipality:'Astrea'};

test('Control de gastos aísla la organización, incluye toda la selección y omite los datos privados',()=>{
  const rows=[...Array(20).fill(gasto),{...gasto,tenantId:'B',amount:350000},{...gasto,amount:NaN}];
  const report=expenseReport('Gastos',rows,'A',['Astrea']);
  assert.equal(report.tables[1].rows.length,20);
  assert.deepEqual(report.tables[0].rows,[[gasto.component,20,1600000]]);
  assert.deepEqual(report.charts![0].points,[[gasto.component,1600000]]);
  assert.deepEqual(report.filters,['Astrea']);
  assert.doesNotMatch(JSON.stringify(report),/privado|350000/);
});

test('El presupuesto sin asignación se distingue del cero explícito',()=>{
  assert.equal(leaderBudget({}),null);
  assert.equal(leaderBudget({budgetAllocated:NaN}),null);
  assert.equal(leaderBudget({budgetAllocated:0}),0);
  assert.equal(leaderBudget({budgetAllocated:150000}),150000);
});

test('Los movimientos sin fecha se totalizan por separado de la fecha real',()=>{
  const aporte={date:'',amount:40000} as DonorContribution;
  const series=financialTimeline([gasto,{...gasto,date:'',amount:50000}],[aporte]);
  assert.deepEqual(series,[{fecha:'2026-07-01',aportes:0,gastos:80000},{fecha:'Sin fecha',aportes:40000,gastos:50000}]);
});
