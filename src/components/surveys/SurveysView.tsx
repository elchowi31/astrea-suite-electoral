// Módulo de encuestas y sondeos internos. Idea y dirección: Wilson José Arias.
import React,{useEffect,useMemo,useState} from 'react';
import {ChartColumn,ClipboardList,MapPinned,Plus,Trash2} from 'lucide-react';
import type {Candidate,Tenant,UserProfile} from '../../types';
import {subscribeToCollection} from '../../lib/firebase';
import {candidateRole,operatesSurveys,supervisesSurveys} from '../../lib/surveyAccess';
import {usePageBack} from '../PageNavigation';
import {usePageReport} from '../PageReports';
import {deleteSurvey,newSurveyId,saveSurvey,subscribeSurveyResponses,subscribeSurveys,SURVEY_STATUS_LABELS,type StoredSurvey,type SurveyStatus} from '../../lib/surveyStore';
import {SURVEY_TEMPLATES} from '../../lib/surveyTemplates';
import type {SurveyDefinition,SurveyResponse} from '../../lib/surveys';
import {koboStatus,type KoboStatus} from '../../lib/koboApi';
import {PAVING_MAP_ID} from '../../lib/surveyMap';
import {PavingDashboard} from './PavingDashboard';
import {SurveyBuilder} from './SurveyBuilder';
import {SurveyForm} from './SurveyForm';
import {SurveyDashboard} from './SurveyDashboard';
import {SurveyImportPanel,SurveySyncPanel} from './SurveyConnections';

const SOURCE_LABELS:Record<StoredSurvey['source'],string>={app:'Creada en la app',kobo:'KoboToolbox','google-forms':'Google Forms',file:'Archivo'};
type Screen={kind:'list'}|{kind:'paving';tenantId:string}|{kind:'new';definition:SurveyDefinition}|{kind:'detail';id:string;tab:'results'|'answer'|'edit'};

export function SurveysView({user,tenantId:activeId,tenantName:activeName,candidates,tenants,onMap}:{user:UserProfile;tenantId:string;tenantName:string;candidates:Candidate[];tenants:Tenant[];onMap?:(tenantId:string,surveyId?:string)=>void}){
  const global=user.role==='AdminGlobal';
  const [filter,setFilter]=useState('');
  const homeId=global?activeId:user.tenantId;
  const orgName=(id:string)=>tenants.find(t=>t.tenantId===id)?.name||(id===activeId?activeName:'Organización sin nombre');
  const canOperate=operatesSurveys(user.role),supervisor=supervisesSurveys(user.role);
  const canManage=supervisor||candidateRole(user.role);
  const [surveys,setSurveys]=useState<StoredSurvey[]>([]),[loading,setLoading]=useState(true),[error,setError]=useState('');
  const [screen,setScreen]=useState<Screen>({kind:'list'}),[busy,setBusy]=useState(false),[notice,setNotice]=useState('');
  const [snapshot,setSnapshot]=useState<{id:string;data?:SurveyResponse[];error?:string}|null>(null);
  useEffect(()=>subscribeSurveys(homeId,user,rows=>{setSurveys(rows);setLoading(false);},text=>{setSurveys([]);setError(text);setLoading(false);}),[homeId,user.uid,user.assignedCandidateId,user.role]);
  const current=screen.kind==='detail'?surveys.find(s=>s.id===screen.id)||null:null;
  const tenantId=global?(current?.tenantId||filter||homeId):homeId;
  const tenantName=orgName(tenantId);
  const [connection,setConnection]=useState<{tenantId:string;status:KoboStatus}|null>(null);
  const kobo=connection?.tenantId===tenantId?connection.status:null;
  useEffect(()=>{
    let live=true;
    setConnection(null);
    if(supervisor&&tenantId&&screen.kind==='list'){
      void koboStatus(tenantId).then(status=>{if(live)setConnection({tenantId,status});});
    }
    return ()=>{live=false;};
  },[supervisor,tenantId,screen.kind]);
  const [externalCandidates,setExternalCandidates]=useState<Candidate[]>([]);
  useEffect(()=>{
    if(global&&current&&tenantId!==activeId)return subscribeToCollection<Candidate>('candidatos',setExternalCandidates,[],tenantId);
    setExternalCandidates([]);
  },[global,current?.id,tenantId,activeId]);
  const choices=(tenantId===activeId?candidates:externalCandidates).filter(c=>c.tenantId===tenantId);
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
  const visible=useMemo(()=>surveys.filter(s=>(!global||!filter||s.tenantId===filter)&&(canOperate||s.status==='abierta')),[surveys,canOperate,global,filter]);
  const showPaving=global&&kobo?.paving===true;
  usePageReport(()=>({
    title:'Encuestas y sondeos',demo:false,organization:global&&!filter?'Todas las organizaciones':tenantName,
    metrics:[{label:'Encuestas',value:visible.length+Number(showPaving)},{label:'Abiertas',value:visible.filter(s=>s.status==='abierta').length}],
    tables:[{title:'Encuestas disponibles',columns:['Organización','Encuesta','Origen','Estado','Campos'],
      rows:[...(showPaving?[[tenantName,'Encuesta previa a la pavimentación · Astrea, Cesar','KoboToolbox','Resultados generales',null]]:[]),...visible.map(s=>[orgName(s.tenantId),s.title,SOURCE_LABELS[s.source],SURVEY_STATUS_LABELS[s.status],s.definition.questions.length])]}],
  }),screen.kind==='list'&&!loading&&!error);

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

  if(screen.kind==='paving'&&global&&screen.tenantId===tenantId)
    return <PavingDashboard tenantId={tenantId} organization={tenantName} onMap={onMap?()=>onMap(tenantId,PAVING_MAP_ID):undefined}/>;

  if(screen.kind==='new')return <div className="module-view"><div className="module-heading"><h2>Nueva encuesta</h2></div>
    <SurveyBuilder initial={screen.definition} busy={busy} onCancel={back} onSave={definition=>void createSurvey(definition)}/>{error&&<p className="compact-alert" role="alert">{error}</p>}</div>;

  if(screen.kind==='detail'){
    if(!current)return <div className="module-view"><p className="compact-state">{loading?'Cargando…':'La encuesta ya no está disponible.'}</p></div>;
    const editable=canOperate&&(supervisor||current.source!=='kobo'&&current.ownerId===user.uid);
    const tabs:{id:'results'|'answer'|'edit';label:string;show:boolean}[]=[{id:'results',label:'Tablero gerencial',show:canOperate},{id:'answer',label:'Responder',show:current.status==='abierta'},{id:'edit',label:'Editar',show:editable}];
    const tab=tabs.find(t=>t.id===screen.tab&&t.show)?.id||tabs.find(t=>t.show)?.id||'answer';
    return <div className="module-view survey-view" key={current.id}>
      <div className="module-heading">
        <div><strong className="survey-org">{tenantName}</strong><h2>{current.title}</h2>
          <p>{SOURCE_LABELS[current.source]} · {SURVEY_STATUS_LABELS[current.status]} · {current.definition.questions.length} campos
            {current.lastSync&&` · Última carga ${new Date(current.lastSync.at).toLocaleDateString('es-CO',{timeZone:'America/Bogota',dateStyle:'medium'})}`}</p>
        </div>
        {editable&&<details className="survey-state"><summary>Cambiar estado</summary>
          <div className="module-actions" role="group" aria-label="Estado de la encuesta">{(['borrador','abierta','cerrada'] as SurveyStatus[]).map(status=><button key={status} type="button" className={`compact-button${current.status===status?' is-primary':''}`} aria-pressed={current.status===status} disabled={busy} onClick={()=>current.status!==status&&void update(current,{status},status==='abierta'?'La encuesta quedó abierta para responder desde la app.':`Estado cambiado a «${SURVEY_STATUS_LABELS[status]}».`)}>{SURVEY_STATUS_LABELS[status]}</button>)}</div>
        </details>}
      </div>
      {supervisor&&choices.length>0&&<details className="survey-state">
        <summary>Asignar candidato · {choices.find(c=>c.id===current.candidateId)?.fullName||'Sin asignación adicional'}</summary>
        <form key={current.revision} className="module-actions" onSubmit={e=>{
          e.preventDefault();
          const candidateId=String(new FormData(e.currentTarget).get('candidateId')||'');
          if(candidateId!==(current.candidateId||''))void update(current,{candidateId},'Asignación de la encuesta actualizada.');
        }}>
          <label>Candidato de esta organización
            <select className="compact-input" name="candidateId" defaultValue={current.candidateId||''}>
              <option value="">Solo titular y administración</option>
              {choices.map(c=><option key={c.id} value={c.id}>{c.fullName} · {c.chamber}</option>)}
            </select>
          </label>
          <button type="submit" className="compact-button" disabled={busy}>Guardar asignación</button>
          <p>El candidato asignado podrá ver las respuestas y las fichas habilitadas de esta encuesta.</p>
        </form>
      </details>}
      <div className="module-actions" role="group" aria-label="Secciones de la encuesta">{tabs.filter(t=>t.show).map(t=><button key={t.id} type="button" aria-pressed={tab===t.id} className={`compact-button${tab===t.id?' is-primary':''}`} onClick={()=>setScreen({kind:'detail',id:current.id,tab:t.id})}>{t.id==='results'&&<ChartColumn size={16} aria-hidden/>}{t.label}</button>)}</div>
      {notice&&<p className="compact-state is-success" role="status">{notice}</p>}
      {error&&<p className="compact-alert" role="alert">{error}</p>}
      {tab==='results'&&canOperate&&<>
        {responsesError?<p role="alert" className="compact-alert">{responsesError}</p>:
          !responses?<p role="status" className="compact-state">Cargando respuestas…</p>:
          <React.Fragment key={user.uid+'-'+current.id}><SurveyDashboard survey={current} organization={tenantName} responses={responses} busy={busy}
            canFollowUp={canManage&&tenantId===current.tenantId} canEdit={editable} supervisor={supervisor}
            onToggleExcluded={response=>toggleExcluded(current,response)}/></React.Fragment>}
        {editable&&<SurveySyncPanel survey={current} canManage={supervisor}/>}
      </>}
      {tab==='answer'&&<React.Fragment key={current.id}><SurveyForm survey={current} onDone={setNotice}/></React.Fragment>}
      {tab==='edit'&&<><React.Fragment key={`${current.id}-${current.revision}`}><SurveyBuilder initial={current.definition} busy={busy} onCancel={()=>setScreen({kind:'detail',id:current.id,tab:'results'})} onSave={definition=>void update(current,{definition,title:definition.title},'Cambios guardados.')}/></React.Fragment>
        {canManage&&<div className="module-actions"><button type="button" className="compact-button" disabled={busy||!responses} onClick={()=>remove(current)}><Trash2 size={16}/>Eliminar encuesta</button></div>}</>}
    </div>;
  }

  return <div className="module-view survey-view">
    {global?<label className="grid gap-1 text-sm text-cyan-200">Organización de las encuestas
      <select className="compact-input" value={filter} onChange={e=>{setFilter(e.target.value);setNotice('');setError('');}}>
        <option value="">Todas las organizaciones ({surveys.length})</option>
        {tenants.map(t=><option key={t.tenantId} value={t.tenantId}>{t.name} ({surveys.filter(s=>s.tenantId===t.tenantId).length})</option>)}
      </select>
    </label>:<strong className="survey-org">{tenantName}</strong>}
    <div className="module-heading"><div><h2>Encuestas y sondeos</h2><p className="text-sm text-slate-400">{canOperate?'Cree sondeos internos, recoja respuestas en la app o tráigalas de KoboToolbox y Google Forms, y vea los resultados aquí.':'Responda los sondeos abiertos por su organización.'}</p></div>
      {canOperate&&onMap&&<button type="button" className="compact-button" onClick={()=>onMap(global?filter:homeId)}><MapPinned size={16} aria-hidden/> Elegir encuesta en el mapa</button>}</div>
    {error&&<p className="compact-alert" role="alert">{error}</p>}
    {showPaving&&<button type="button" onClick={()=>setScreen({kind:'paving',tenantId})}
      className="flex w-full items-start gap-3 rounded-lg border border-cyan-700 bg-slate-900/60 p-3 text-left hover:border-cyan-400">
      <ChartColumn size={20} className="mt-1 shrink-0 text-cyan-300" aria-hidden/>
      <span className="min-w-0"><span className="survey-org">{tenantName}</span>
        <strong className="block">Encuesta previa a la pavimentación · Astrea, Cesar</strong>
        <span className="text-xs text-slate-400">KoboToolbox · Resultados generales</span>
        <span className="block text-sm text-cyan-300">Ver tablero gerencial</span>
      </span>
    </button>}
    {loading?<p className="compact-state">Cargando encuestas…</p>:visible.length===0?showPaving?null:<p className="compact-state">{canOperate?'Aún no hay encuestas. Cree una o tráigala de Kobo o Google Forms.':'No hay sondeos abiertos en este momento.'}</p>:
      <ul className="grid gap-2">{visible.map(s=><li key={s.id}><button type="button" className="flex w-full items-start gap-3 rounded-lg border border-slate-700 bg-slate-900/60 p-3 text-left hover:border-cyan-500" onClick={()=>{setNotice('');setScreen({kind:'detail',id:s.id,tab:canOperate?'results':'answer'});}}>
        <ClipboardList size={20} className="mt-0.5 shrink-0 text-cyan-300" aria-hidden/><span className="min-w-0">
          {global&&<span className="survey-org">{orgName(s.tenantId)}</span>}
          <strong className="block">{s.title}</strong><span className="text-xs text-slate-400">{SOURCE_LABELS[s.source]} · {SURVEY_STATUS_LABELS[s.status]}{s.lastSync?` · última carga ${new Date(s.lastSync.at).toLocaleDateString('es-CO',{timeZone:'America/Bogota'})}`:''}</span>{canOperate&&<span className="block text-sm text-cyan-300">Ver tablero gerencial</span>}</span></button></li>)}</ul>}
    {canOperate&&<React.Fragment key={tenantId}>
      <h3 className="text-sm font-semibold text-slate-200">Crear o importar en {tenantName}</h3>
      <div className="module-actions">{SURVEY_TEMPLATES.map(t=><button key={t.id} type="button" className={`compact-button${t.id==='blank'?' is-primary':''}`} onClick={()=>setScreen({kind:'new',definition:structuredClone(t.definition)})}><Plus size={16}/>{t.label}</button>)}</div>
      <SurveyImportPanel kobo={kobo} user={user} tenantId={tenantId} canManage={supervisor} onCreated={survey=>setScreen({kind:'detail',id:survey.id,tab:'results'})}/>
    </React.Fragment>}
  </div>;
}
