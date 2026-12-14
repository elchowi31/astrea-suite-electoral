import React,{lazy,Suspense,useEffect,useMemo,useState} from 'react';
import {ChevronDown,ChevronRight,MapPin,Phone,ShieldCheck,Users} from 'lucide-react';
import {followUp} from '../../lib/koboApi';
import {compareSubmissions,validRating,type SurveyResponse} from '../../lib/surveys';
import type {StoredSurvey} from '../../lib/surveyStore';
import type {Prepared,Segments,SurveyAnalysis} from '../../lib/surveyAnalytics';
import {FOLLOW_UP_PAGE_SIZE,responseFacts,type FollowUpCard,type FollowUpRequest,type VisitPoint} from '../../lib/surveyFollowUp';

const SurveyMap=lazy(()=>import('../SatelliteRadarCanvas').then(m=>({default:m.SatelliteRadarCanvas})));
type Entry=SurveyResponse & {externalId:string};
type Props={survey:StoredSurvey;base:Prepared;result:SurveyAnalysis;filters:Segments;supervisor:boolean};
type Mutation=Extract<FollowUpRequest,{action:'grant'|'revoke'}>;
const isEntry=(r:SurveyResponse):r is Entry=>r.source==='kobo'&&!!r.externalId&&/^\d{1,18}$/.test(r.externalId);
const failure=(e:unknown)=>e instanceof Error?e.message:'No se pudo comprobar el seguimiento.';

function Location({point}:{point:VisitPoint}){
  const [layer,setLayer]=useState<'streets'|'satellite'>('streets');
  const bounds=useMemo(()=>[point],[point]);
  return <section className="follow-location">
    <div className="survey-line">
      <h3>Lugar de la encuesta</h3>
      <div className="survey-grades" role="group" aria-label="Tipo de mapa">
        <button type="button" aria-pressed={layer==='streets'} onClick={()=>setLayer('streets')}>Calles</button>
        <button type="button" aria-pressed={layer==='satellite'} onClick={()=>setLayer('satellite')}>Satélite</button>
      </div>
    </div>
    <Suspense fallback={<p role="status">Cargando mapa…</p>}>
      <SurveyMap compact layer={layer} center={point} pickedLocation={point} fitCoordinates={bounds} fitLabel="Centrar en el lugar de la encuesta"/>
    </Suspense>
    <p><b>GPS</b> · {point.latitude.toFixed(6)}, {point.longitude.toFixed(6)}
      {point.accuracy?' · Precisión declarada de '+point.accuracy.toLocaleString('es-CO')+' m':' · Precisión desconocida'}</p>
    <p>El punto corresponde a la captura del formulario. Confirme el lugar de encuentro antes de la visita.</p>
  </section>;
}

function Authorization({card,onSave}:{card:FollowUpCard;onSave:(input:Mutation)=>void}){
  const [phone,setPhone]=useState(false),[visit,setVisit]=useState(false),[confirmed,setConfirmed]=useState(false);
  const [evidence,setEvidence]=useState('');
  return <form className="follow-authorization" onSubmit={e=>{
    e.preventDefault();
    onSave({action:'grant',id:card.id,revision:card.revision,phone,visit,evidence:evidence.trim(),confirmed});
  }}>
    <h3>{card.state==='revoked'?'Autorización retirada · Registrar un nuevo soporte':'Registrar autorización existente'}</h3>
    <p>Verifique el soporte de este envío para consultar la ficha. La persona no necesita repetir la encuesta.</p>
    <label>Referencia del soporte
      <input required className="compact-input" autoComplete="off" minLength={6} maxLength={160}
        placeholder="Código de acta o registro" value={evidence} onChange={e=>setEvidence(e.target.value)}/>
    </label>
    <p>Use de 6 a 160 caracteres. Omita nombres, documentos y teléfonos.</p>
    <fieldset><legend>Canales autorizados</legend>
      <div className="survey-options">
        <label><input type="checkbox" checked={phone} onChange={e=>setPhone(e.target.checked)}/>Teléfono</label>
        <label><input type="checkbox" checked={visit} onChange={e=>setVisit(e.target.checked)}/>Visita y mapa</label>
      </div>
    </fieldset>
    <label className="follow-confirm"><input type="checkbox" required checked={confirmed} onChange={e=>setConfirmed(e.target.checked)}/>
      Verifiqué que la persona autorizó vincular su nombre y sus respuestas para el seguimiento por los canales seleccionados.
    </label>
    <button type="submit" className="compact-button is-primary" disabled={!confirmed||(!phone&&!visit)||evidence.trim().length<6}>
      <ShieldCheck size={16}/>Guardar constancia
    </button>
  </form>;
}

function Detail({card,row,base,onSave,supervisor}:{card:FollowUpCard;row:Entry;base:Prepared;onSave:(input:Mutation)=>void;supervisor:boolean}){
  const [confirm,setConfirm]=useState(false);
  if(card.state!=='active'){
    if(card.problem)return <p className="compact-alert" role="alert">{card.problem}</p>;
    return supervisor?<Authorization card={card} onSave={onSave}/>:<p>No hay una constancia vigente para la ficha de este envío.</p>;
  }
  const facts=responseFacts(base,row);
  return <div className="follow-detail">
    {card.automatic&&<p>Constancia automática · Envío firmado en Kobo. El responsable de la encuesta confirmó el alcance del seguimiento.</p>}
    {card.problem?<p className="compact-alert" role="alert">{card.problem}</p>:<>
      <div className="survey-line">
        <strong>{card.name||'Nombre ausente en Kobo'}</strong>
        {card.phoneAllowed&&(card.phone?<a className="manager-link" href={'tel:'+card.phone.replace(/[^+0-9]/g,'')}><Phone size={16}/>{card.phone}</a>:<p>Sin teléfono registrado</p>)}
      </div>
      {card.visitAllowed?(card.location?<Location point={card.location}/>:<p>Sin punto GPS válido en este envío.</p>):<p>La constancia solo permite contacto telefónico.</p>}
      <h3>Respuestas de la encuesta</h3>
      {base.flagged.has(row.id)&&<p className="compact-alert">Este envío tiene un aviso de consistencia.</p>}
      <dl className="follow-facts">{facts.map(f=><div key={f.name}><dt>{f.label}</dt><dd>{f.answer}</dd></div>)}</dl>
      {!facts.length&&<p>Sin respuestas disponibles para mostrar.</p>}
    </>}
    {supervisor&&(confirm?<div className="survey-line">
      <strong>¿Retirar todos los permisos de este envío?</strong>
      <button type="button" className="compact-button" onClick={()=>setConfirm(false)}>Cancelar</button>
      <button type="button" className="compact-button" onClick={()=>onSave({action:'revoke',id:card.id,revision:card.revision})}>Confirmar retiro</button>
    </div>:<button type="button" className="manager-link" onClick={()=>setConfirm(true)}>Retirar autorización</button>)}
  </div>;
}

function FollowPage({survey,base,result,rows,supervisor}:Props & {rows:Entry[]}){
  const [cards,setCards]=useState<FollowUpCard[]>([]);
  const [detail,setDetail]=useState<FollowUpCard>();
  const [error,setError]=useState('');
  const [busy,setBusy]=useState(true);
  const [refresh,setRefresh]=useState(0);
  const [notice,setNotice]=useState('');
  const ids=rows.map(row=>row.externalId).join(',');
  const {tenantId,id:surveyId}=survey;
  useEffect(()=>{
    let ignore=false;
    setBusy(true);
    setError('');
    followUp(tenantId,surveyId,{action:'list',ids:ids.split(',')}).then(next=>{
      if(!ignore)setCards(next);
    }).catch(e=>{if(!ignore)setError(failure(e))}).finally(()=>{if(!ignore)setBusy(false)});
    return ()=>{ignore=true;};
  },[tenantId,surveyId,ids,refresh]);

  async function select(id:string,input?:Mutation){
    setNotice('');
    setDetail(undefined);
    if(!input&&detail?.id===id)return;
    setBusy(true);
    try{
      if(input){
        const [saved]=await followUp(tenantId,surveyId,input);
        setCards(prev=>prev.map(c=>c.id===id?saved:c));
        setNotice(input.action==='grant'?'Constancia registrada.':'Autorización retirada.');
        if(input.action==='revoke')return;
      }
      const [next]=await followUp(tenantId,surveyId,{action:'detail',id});
      const {name,state,revision,automatic,problem}=next;
      setCards(prev=>prev.map(c=>c.id===id?{id,name,state,revision,automatic,problem}:c));
      setDetail(next);
    }catch(e){
      setCards([]);
      setError(failure(e));
    }finally{setBusy(false)}
  }

  return <>
    {busy&&<p role="status">{cards.length?'Verificando la ficha…':'Consultando las constancias…'}</p>}
    {notice&&<p role="status">{notice}</p>}
    {error&&<div className="survey-line"><p role="alert" className="compact-alert">{error}</p>
      <button type="button" className="compact-button" onClick={()=>setRefresh(n=>n+1)}>Actualizar lista</button></div>}
    <ul className="follow-rows">{cards.map((card,i)=>{
      const row=rows[i];
      const grade=result.overall&&row.answers[result.overall.name];
      const open=detail?.id===card.id;
      const status=card.problem?'Consulta pendiente':card.automatic?'Firma en Kobo':card.state==='active'?'Con autorización':card.state==='revoked'?'Autorización retirada':'Sin constancia';
      return <li key={card.id}>
        <button type="button" className="follow-row" disabled={busy} aria-expanded={open} onClick={()=>void select(card.id)}>
          <span><b>{card.name||'Envío Kobo '+card.id}</b>
            <small>{card.name?'Envío '+card.id+' · ':''}{base.days.get(row.id)||'Sin fecha'} · {status}</small>
          </span>
          {validRating(grade)&&<span className="follow-score">{String(grade)} / 5</span>}
          {open?<ChevronDown size={19}/>:<ChevronRight size={19}/>}
        </button>
        {open&&<Detail supervisor={supervisor} base={base} row={row} card={detail} onSave={input=>void select(card.id,input)}/>}
      </li>;
    })}</ul>
  </>;
}

function Results({rows,...props}:Props & {rows:Entry[]}){
  const [page,setPage]=useState(0);
  const start=page*FOLLOW_UP_PAGE_SIZE;
  const visible=rows.slice(start,start+FOLLOW_UP_PAGE_SIZE);
  return <>
    <p>Seleccione una persona para ver sus respuestas y su ubicación disponible. Los datos de contacto se consultan en Kobo y se omiten del Excel.</p>
    <React.Fragment key={page}><FollowPage {...props} rows={visible}/></React.Fragment>
    {rows.length>FOLLOW_UP_PAGE_SIZE&&<div className="survey-line">
      <button className="compact-button" type="button" disabled={!page} onClick={()=>setPage(page-1)}>Anterior</button>
      <span>{start+1}–{start+visible.length} de {rows.length}</span>
      <button className="compact-button" type="button" disabled={start+visible.length>=rows.length} onClick={()=>setPage(page+1)}>Siguiente</button>
    </div>}
  </>;
}

export function SurveyFollowUp(props:Props){
  const {result,survey,filters}=props;
  const [open,setOpen]=useState(false);
  const rows=useMemo(()=>result.selected.filter(isEntry).sort((a,b)=>compareSubmissions(b,a)),[result]);
  useEffect(()=>{
    if(!open)return;
    const close=()=>setOpen(false);
    const timer=window.setTimeout(close,5*60*1000);
    window.addEventListener('offline',close);
    window.addEventListener('pagehide',close);
    return ()=>{
      window.clearTimeout(timer);
      window.removeEventListener('offline',close);
      window.removeEventListener('pagehide',close);
    };
  },[open]);
  return <section className="manager-panel follow-panel" aria-label="Seguimiento individual">
    <div className="survey-line">
      <h2><Users size={18}/>Seguimiento individual · {rows.length}</h2>
      <button className="compact-button is-primary" type="button" aria-expanded={open} onClick={()=>setOpen(!open)}>
        <MapPin size={16}/>{open?'Cerrar seguimiento':'Ver encuestados y mapa'}
      </button>
    </div>
    {open&&(!rows.length?<p role="status">Sin envíos de Kobo disponibles para estos filtros.</p>:
      <React.Fragment key={JSON.stringify([survey.revision,filters,rows.map(r=>[r.id,r.submittedAt,r.householdKey])])}>
        <Results {...props} rows={rows}/>
      </React.Fragment>)}
  </section>;
}
