// Módulo de encuestas y sondeos internos. Idea y dirección: Wilson José Arias.
import React,{useEffect,useMemo,useState} from 'react';
import {ChartColumn,ClipboardList,Plus,Trash2} from 'lucide-react';
import type {UserProfile} from '../../types';
import {usePageBack} from '../PageNavigation';
import {deleteSurvey,newSurveyId,saveSurvey,subscribeSurveyResponses,subscribeSurveys,SURVEY_STATUS_LABELS,type StoredSurvey,type SurveyStatus} from '../../lib/surveyStore';
import {SURVEY_TEMPLATES} from '../../lib/surveyTemplates';
import type {SurveyDefinition,SurveyResponse} from '../../lib/surveys';
import {SurveyBuilder} from './SurveyBuilder';
import {SurveyForm} from './SurveyForm';
import {SurveyDashboard} from './SurveyDashboard';
import {SurveyImportPanel,SurveySyncPanel} from './SurveyConnections';

const MANAGER_ROLES=['AdminGlobal','AdminTenant','Gobernador','Diputado','Alcalde','Concejal','JefePolitico'];
const OPERATOR_ROLES=[...MANAGER_ROLES,'Supervisor','Operador','LiderVeredal'];
const SOURCE_LABELS:Record<StoredSurvey['source'],string>={app:'Creada en la app',kobo:'KoboToolbox','google-forms':'Google Forms',file:'Archivo'};
type Screen={kind:'list'}|{kind:'new';definition:SurveyDefinition}|{kind:'detail';id:string;tab:'results'|'answer'|'edit'};

export function SurveysView({user,tenantId,tenantName}:{user:UserProfile;tenantId:string;tenantName:string}){
  const canOperate=OPERATOR_ROLES.includes(user.role),canManage=MANAGER_ROLES.includes(user.role);
  const [surveys,setSurveys]=useState<StoredSurvey[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [screen,setScreen]=useState<Screen>({kind:'list'}),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [snapshot,setSnapshot]=useState<{id:string;data?:SurveyResponse[];error?:string}|null>(null);
  useEffect(()=>subscribeSurveys(tenantId,rows=>{setSurveys(rows);setLoading(false);},text=>{setError(text);setLoading(false);}),[tenantId]);
  const current=screen.kind==='detail'?surveys.find(s=>s.id===screen.id)||null:null;
  const surveyId=canOperate?current?.id:undefined;
  const responses=surveyId && snapshot?.id===surveyId?snapshot.data:undefined;
  const responsesError=surveyId && snapshot?.id===surveyId?snapshot.error:undefined;
  useEffect(()=>{
    setSnapshot(null);
    if(!surveyId)return;
    return subscribeSurveyResponses(tenantId,surveyId,data=>setSnapshot({id:surveyId,data}),error=>setSnapshot({id:surveyId,error}));
  },[tenantId,surveyId]);
  const back=()=>{setScreen({kind:'list'});setNotice('');};
  usePageBack('Encuestas y sondeos',back,screen.kind!=='list');
  const visible=useMemo(()=>canOperate?surveys:surveys.filter(s=>s.status==='abierta'),[surveys,canOperate]);

  const run=async(task:()=>Promise<void>)=>{setBusy(true);setError('');try{await task();}catch(e){setError(e instanceof Error?e.message:String(e));}finally{setBusy(false);}};
  const createSurvey=(definition:SurveyDefinition)=>run(async()=>{const saved=await saveSurvey({id:newSurveyId(tenantId),tenantId,title:definition.title,status:'borrador',source:'app',definition,excludedIds:[]});setScreen({kind:'detail',id:saved.id,tab:'results'});setNotice('Encuesta guardada como borrador. Ábrala para que el equipo pueda responder.');});
  const update=(survey:StoredSurvey,patch:Partial<StoredSurvey>,text:string)=>run(async()=>{await saveSurvey({...survey,...patch});setNotice(text);});
  const toggleExcluded=(survey:StoredSurvey,response:SurveyResponse)=>{
    const set=new Set(survey.excludedIds);
    if(set.has(response.id)||set.has(response.externalId||'')){
      set.delete(response.id);
      set.delete(response.externalId||'');
    }else if(set.size>=500){
      setError('Ya hay 500 exclusiones. Retire una marca de prueba para agregar otra.');
      return;
    }else set.add(response.id);
    void update(survey,{excludedIds:[...set]},'Se actualizó la base del tablero.');
  };
  const remove=(survey:StoredSurvey)=>{if(!window.confirm(`¿Eliminar «${survey.title}» y sus ${responses.length} respuestas guardadas en la plataforma? No se borra nada en Kobo ni en Google Forms.`))return;void run(async()=>{await deleteSurvey(survey,responses.map(r=>r.id));back();});};

  if(screen.kind==='new')return <div className="module-view"><div className="module-heading"><h2>Nueva encuesta</h2></div>
    <SurveyBuilder initial={screen.definition} busy={busy} onCancel={back} onSave={definition=>void createSurvey(definition)}/>{error&&<p className="compact-alert" role="alert">{error}</p>}</div>;

  if(screen.kind==='detail'){
    if(!current)return <div className="module-view"><p className="compact-state">{loading?'Cargando…':'La encuesta ya no está disponible.'}</p></div>;
    const tabs:{id:'results'|'answer'|'edit';label:string;show:boolean}[]=[{id:'results',label:'Tablero gerencial',show:canOperate},{id:'answer',label:'Responder',show:current.status==='abierta'},{id:'edit',label:'Editar',show:canOperate}];
    const tab=tabs.find(t=>t.id===screen.tab&&t.show)?.id||tabs.find(t=>t.show)?.id||'answer';
    return <div className="module-view survey-view" key={current.id}>
      <div className="module-heading">
        <div><strong className="survey-org">{tenantName}</strong><h2>{current.title}</h2>
          <p>{SOURCE_LABELS[current.source]} · {SURVEY_STATUS_LABELS[current.status]} · {current.definition.questions.length} campos
            {current.lastSync&&` · Última carga ${new Date(current.lastSync.at).toLocaleDateString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium'})}`}</p>
        </div>
        {canOperate&&<details className="survey-state"><summary>Cambiar estado</summary>
          <div className="module-actions" role="group" aria-label="Estado de la encuesta">{(['borrador','abierta','cerrada'] as SurveyStatus[]).map(status=><button key={status} type="button" className={`compact-button${current.status===status?' is-primary':''}`} aria-pressed={current.status===status} disabled={busy} onClick={()=>current.status!==status&&void update(current,{status},status==='abierta'?'La encuesta quedó abierta para responder desde la app.':`Estado cambiado a «${SURVEY_STATUS_LABELS[status]}».`)}>{SURVEY_STATUS_LABELS[status]}</button>)}</div>
        </details>}
      </div>
      <div className="module-actions" role="group" aria-label="Secciones de la encuesta">{tabs.filter(t=>t.show).map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} className={`compact-button${tab===t.id?' is-primary':''}`} onClick={()=>setScreen({kind:'detail',id:current.id,tab:t.id})}>{t.id==='results'&&<ChartColumn size={16} aria-hidden/>}{t.label}</button>)}</div>
      {notice&&<p className="compact-state is-success" role="status">{notice}</p>}
      {error&&<p className="compact-alert" role="alert">{error}</p>}
      {tab==='results'&&canOperate&&<>
        {responsesError?<p role="alert" className="compact-alert">{responsesError}</p>:
          !responses?<p role="status" className="compact-state">Cargando respuestas…</p>:
          <React.Fragment key={user.uid+'-'+current.id}><SurveyDashboard survey={current} responses={responses} busy={busy}
            canFollowUp={user.role==='AdminGlobal'&&tenantId===current.tenantId}
            onToggleExcluded={response=>toggleExcluded(current,response)}/></React.Fragment>}
        <SurveySyncPanel survey={current} canManage={canManage}/>
      </>}
      {tab==='answer'&&<React.Fragment key={current.id}><SurveyForm survey={current} onDone={setNotice}/></React.Fragment>}
      {tab==='edit'&&<><React.Fragment key={`${current.id}-${current.revision}`}><SurveyBuilder initial={current.definition} busy={busy} onCancel={()=>setScreen({kind:'detail',id:current.id,tab:'results'})} onSave={definition=>void update(current,{definition,title:definition.title},'Cambios guardados.')}/></React.Fragment>
        {canManage&&<div className="module-actions"><button type="button" className="compact-button" disabled={busy||!responses} onClick={()=>remove(current)}><Trash2 size={16}/>Eliminar encuesta</button></div>}</>}
    </div>;
  }

  return <div className="module-view survey-view">
    <strong className="survey-org">{tenantName}</strong>
    <div className="module-heading"><div><h2>Encuestas y sondeos</h2><p className="text-sm text-slate-400">{canOperate?'Cree sondeos internos, recoja respuestas en la app o tráigalas de KoboToolbox y Google Forms, y vea los resultados aquí.':'Responda los sondeos abiertos por su organización.'}</p></div></div>
    {error&&<p className="compact-alert" role="alert">{error}</p>}
    {canOperate&&<div className="module-actions">{SURVEY_TEMPLATES.map(t=><button key={t.id} type="button" className={`compact-button${t.id==='blank'?' is-primary':''}`} onClick={()=>setScreen({kind:'new',definition:structuredClone(t.definition)})}><Plus size={16}/>{t.label}</button>)}</div>}
    {loading?<p className="compact-state">Cargando encuestas…</p>:visible.length===0?<p className="compact-state">{canOperate?'Aún no hay encuestas. Cree una o tráigala de Kobo o Google Forms.':'No hay sondeos abiertos en este momento.'}</p>:
      <ul className="grid gap-2">{visible.map(s=><li key={s.id}><button type="button" className="flex w-full items-start gap-3 rounded-lg border border-slate-700 bg-slate-900/60 p-3 text-left hover:border-cyan-500" onClick={()=>{setNotice('');setScreen({kind:'detail',id:s.id,tab:canOperate?'results':'answer'});}}>
        <ClipboardList size={20} className="mt-0.5 shrink-0 text-cyan-300" aria-hidden/><span className="min-w-0"><strong className="block">{s.title}</strong><span className="text-xs text-slate-400">{SOURCE_LABELS[s.source]} · {SURVEY_STATUS_LABELS[s.status]}{s.lastSync?` · última carga ${new Date(s.lastSync.at).toLocaleDateString('es-CO',{timeZone:'America/Bogota'})}`:''}</span>{canOperate&&<span className="block text-sm text-cyan-300">Ver tablero gerencial</span>}</span></button></li>)}</ul>}
    {canOperate&&<SurveyImportPanel user={user} tenantId={tenantId} canManage={canManage} onCreated={survey=>setScreen({kind:'detail',id:survey.id,tab:'results'})}/>}
  </div>;
}
