import React,{useState} from 'react';
import {usePageReport,type PageReport} from './PageReports';
import {RewardExecutiveCharts,type RewardHistoryEntry} from './RewardExecutiveCharts';
import type {calculateRewards} from '../lib/rewards';
export const rewardPercent=(value:number,total:number)=>total>0?value/total*100:0;
export const rewardNumber=(value:number)=>value.toLocaleString('es-CO',{maximumFractionDigits:2});
export function RewardBar({value,label,tone='emerald'}:{value:number;label:string;tone?:'emerald'|'cyan'|'violet'}){
 return <div role="img" aria-label={label} className="reward-bar"><div className={'reward-bar-fill '+tone} style={{width:Math.max(0,Math.min(100,value))+'%'}}/></div>;
}
export function RewardManagementReport({result:all,official,history=[],revision=0,dirty=false,planName,ready=true}:{key?:React.Key;planName?:string;ready?:boolean;result:ReturnType<typeof calculateRewards>;official:boolean;history?:RewardHistoryEntry[];revision?:number;dirty?:boolean}){
 const [farmId,setFarmId]=useState('all'),rows=farmId==='all'?all.rows:all.rows.filter(row=>row.id===farmId),result={...all,rows,production:rows.reduce((sum,row)=>sum+row.production,0)};
 const teams=result.rows.flatMap(farm=>farm.teams.map(team=>({...team,target:farm.targetHours}))),hours=teams.reduce((sum,team)=>sum+team.hours,0),reached=teams.filter(team=>team.hours>=team.target).length,fruits=teams.reduce((sum,team)=>sum+(official?team.earnedFruits:team.expectedFruits),0);
 usePageReport(():PageReport|null=>!ready||!rows.length?null:{
   title:'Recompensas · Trabajo y frutos',demo:false,
   filters:[planName||'Plan actual',farmId==='all'?'Todas las granjas':rows[0].name,dirty?'Cambios sin guardar':'Versión '+revision],
   metrics:[{label:'Granjas',value:rows.length},{label:'Horas registradas',value:hours},{label:'Metas alcanzadas',value:reached,detail:'De '+teams.length+' metas'},
     {label:official?'Frutos confirmados':'Frutos provisionales',value:fruits,detail:'De '+result.production+' disponibles'}],
   charts:[{title:'Horas registradas por granja',points:rows.map(r=>[r.name,r.assignedHours])}],
   tables:[
     {title:'Resumen por granja',columns:['Granja','Meta por equipo (h)','Equipos','Metas alcanzadas','Horas registradas'],
       rows:rows.map(r=>[r.name,r.targetHours,r.teams.length,r.teams.filter(t=>t.hours>=r.targetHours).length,r.assignedHours])},
     {title:'Distribución por equipo',columns:['Granja','Equipo','Horas manuales','Avance (%)','Fruto',official?'Confirmados':'Provisionales'],
       rows:rows.flatMap(f=>f.teams.map(t=>[f.name,t.number,t.manualHours,t.manualHours===null?null:rewardPercent(t.hours,f.targetHours),f.fruit,official?t.earnedFruits:t.expectedFruits]))},
   ],
   note:official?'Reparto confirmado.':'Reparto provisional pendiente de confirmación.',
 });
 return <section className="summary-first reward-report" aria-label="Resumen de recompensas"><div className="reward-report-heading"><h2>Reporte gerencial de trabajo y frutos</h2><label>Granja del reporte<select aria-label="Granja del reporte" className="compact-input" value={farmId} onChange={event=>setFarmId(event.target.value)}><option value="all">Todas las granjas</option>{all.rows.map(row=><option key={row.id} value={row.id}>{row.name}</option>)}</select></label></div><dl className="overview-stats"><div><dt>Granjas</dt><dd>{result.rows.length}</dd></div><div><dt>Horas registradas</dt><dd>{rewardNumber(hours)} h</dd></div><div><dt>Metas individuales alcanzadas</dt><dd>{reached} / {teams.length}</dd></div><div><dt>Frutos {official?'confirmados':'provisionales'}</dt><dd>{fruits} / {result.production}</dd></div></dl><RewardExecutiveCharts result={result} history={history} revision={revision} dirty={dirty} farmId={farmId}/><details className="compact-disclosure"><summary>Resumen por granja</summary><table className="compact-report-table"><thead><tr><th>Granja</th><th>Meta por equipo</th><th>Equipos que alcanzan la meta</th><th>Horas registradas</th></tr></thead><tbody>{result.rows.map(farm=><tr key={farm.id}><th scope="row">{farm.name}</th><td>{rewardNumber(farm.targetHours)} h</td><td>{farm.teams.filter(team=>team.hours>=farm.targetHours).length} / {farm.teams.length}</td><td>{rewardNumber(farm.assignedHours)} h</td></tr>)}</tbody></table></details></section>;
}
