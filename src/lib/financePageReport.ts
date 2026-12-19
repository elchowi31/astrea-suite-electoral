import type {CampaignExpense,DonorContribution,Leader} from '../types';
import {validFinancialAmount} from './financialSummary';
import type {PageReport} from './pageReportModel';
import {summarizeServiceCosts} from './serviceCosts';

/** The chart and exported series use the same groups, including records without a date. */
export function financialTimeline(expenses:CampaignExpense[],contributions:DonorContribution[]) {
  const groups=new Map<string,{fecha:string;aportes:number;gastos:number}>();
  const add=(entry:CampaignExpense|DonorContribution,kind:'aportes'|'gastos')=>{
    if(!validFinancialAmount(entry.amount))return;
    const fecha=entry.date?.trim()||'Sin fecha';
    const row=groups.get(fecha)??{fecha,aportes:0,gastos:0};
    row[kind]+=entry.amount;
    groups.set(fecha,row);
  };
  contributions.forEach(c=>add(c,'aportes'));
  expenses.forEach(e=>add(e,'gastos'));
  return [...groups.values()].sort((a,b)=>a.fecha.localeCompare(b.fecha));
}

export function leaderBudget(leader:Partial<Pick<Leader,'budgetAllocated'>>){
  return Number.isFinite(leader.budgetAllocated)?leader.budgetAllocated!:null;
}

/** Reuse the view's selected rows. Keep invoices, names, identifiers and free text out of exports. */
export function expenseReport(title:string,selected:CampaignExpense[],tenantId:string,filters:string[]):PageReport {
  return serviceExpenseReport(title,summarizeServiceCosts(selected,tenantId),filters);
}

export function serviceExpenseReport(title:string,costs:ReturnType<typeof summarizeServiceCosts>,filters:string[]):PageReport {
  return {
    title,filters,
    metrics:[{label:'Gastos válidos',value:costs.records.length},{label:'Gasto registrado (COP)',value:costs.total},
      {label:'Pagado (COP)',value:costs.paid},{label:'Aprobado por pagar (COP)',value:costs.approved},{label:'Pendiente (COP)',value:costs.pending}],
    note:costs.invalidCount?'Se excluyeron '+costs.invalidCount+' gastos con importe inválido.':undefined,
    charts:[{title:'Gasto por rubro (COP)',points:costs.categories.map(r=>[r.name,r.amount])}],
    tables:[
      {title:'Por rubro',columns:['Rubro','Registros','Importe (COP)'],rows:costs.categories.map(r=>[r.name,r.count,r.amount])},
      {title:'Gastos del segmento',columns:['Fecha','Fase','Municipio','Rubro','Estado','Importe (COP)'],
        rows:costs.records.map(r=>[r.date||null,r.phase||null,r.municipality||null,r.rubro||r.component,r.status||null,r.amount])},
    ],
  };
}
