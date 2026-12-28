import {useEffect,useMemo,useState} from 'react';
import {compareSurveyGps} from '../../lib/koboApi';
import {correctedFields} from '../../lib/surveyCorrections';
import {gpsMeta,type SurveyDefinition,type SurveyResponse} from '../../lib/surveys';
import type {TerritoryPoint} from '../../lib/territorialMaps';

type Result={survey:{id:string;source:string;title:string;definition:SurveyDefinition};rows:SurveyResponse[];located:{field:string;points:TerritoryPoint[]}};
type Request={surveyId:string;field:string;ids:string[]};
type Snapshot={scope:string;keys:Map<string,string>;failed:boolean};
const valid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{64}$/.test(s);
const ref=(surveyId:string,field:string,id:string)=>JSON.stringify([surveyId,field,id]);

// Las posiciones visibles son aproximadas. No usarlas como prueba de coincidencia.
// La verificación solo vive en esta vista y se repite al cambiar los envíos o recuperar la conexión.
export function useSurveyGps(tenantId:string,userId:string,results:Result[],active:boolean){
  const [snapshot,setSnapshot]=useState<Snapshot|null>(null);
  const [retry,setRetry]=useState(0);
  const plan=useMemo(()=>{
    const jobs:Request[]=[],local=new Map<string,string>(),remote=new Map<string,string>();
    if(active)for(const {survey,rows,located:{field,points}} of results){
      const byId=new Map(rows.map(row=>[row.id,row]));
      const ids=new Set<string>();
      for(const point of points){
        const row=byId.get(point.recordId);
        if(!row)continue;
        const code=row.answers[gpsMeta(field)],id=row.externalId;
        if(row.source!=='kobo'||correctedFields(row.answers).includes(field)){
          if(valid(code))local.set(point.id,'local:'+code);
        }else if(survey.source==='kobo'&&id&&/^[1-9]\d{0,17}$/.test(id)){
          ids.add(id);remote.set(point.id,ref(survey.id,field,id));
        }
      }
      const ordered=[...ids].sort();
      for(let i=0;i<ordered.length;i+=150)jobs.push({surveyId:survey.id,field,ids:ordered.slice(i,i+150)});
    }
    return {jobs,local,remote};
  },[active,results]);
  const scope=plan.jobs.length?JSON.stringify([tenantId,userId,plan.jobs,retry]):'';
  useEffect(()=>{
    if(!scope){setSnapshot(null);return;}
    let cancelled=false;
    const reconnect=()=>setRetry(x=>x+1);
    window.addEventListener('online',reconnect);
    const jobs=JSON.parse(scope)[2] as Request[];
    async function run(){
      const keys=new Map<string,string>();
      let failed=false;
      for(const {surveyId,field,ids} of jobs){
        if(cancelled)return;
        try{
          const {matches}=await compareSurveyGps(tenantId,surveyId,field,ids);
          const requested=new Set(ids);
          for(const {id,key} of matches){
            if(requested.has(id)&&valid(key))keys.set(ref(surveyId,field,id),'kobo:'+key);
          }
        }catch{failed=true;}
      }
      if(!cancelled)setSnapshot({scope,keys,failed});
    }
    const timer=window.setTimeout(()=>void run(),80);
    return ()=>{cancelled=true;window.clearTimeout(timer);window.removeEventListener('online',reconnect);};
  },[scope,tenantId]);
  const current=scope&&snapshot?.scope===scope?snapshot:null;
  const identified=useMemo(()=>{
    let unverified=0;
    const sources=results.map(({survey,rows,located})=>({...survey,responses:rows,points:located.points.map(point=>{
      const remote=plan.remote.get(point.id);
      const key=remote?current?.keys.get(remote):plan.local.get(point.id);
      if(!key)unverified++;
      return {...point,gpsKey:key||'individual:'+point.id};
    })}));
    return {sources,unverified};
  },[results,plan,current]);
  return {...identified,checking:!!scope&&!current,failed:!!current?.failed,retry:()=>setRetry(x=>x+1)};
}
