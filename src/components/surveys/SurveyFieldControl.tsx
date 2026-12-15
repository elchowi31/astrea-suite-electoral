// Control de campo: mapa y alertas para saber si cada encuesta se tomó en el sitio del estudio.
// Idea y dirección: Wilson José Arias.
import React,{lazy,Suspense,useMemo,useState} from 'react';
import {AlertTriangle,MapPin,Plus,Settings2,Trash2,UserCheck} from 'lucide-react';
import type {StoredCapture,StoredSurvey} from '../../lib/surveyStore';
import type {SurveyResponse} from '../../lib/surveys';
import {
  DEFAULT_FIELD_CONTROL,FIELD_FLAG_LABELS,collectorLabel,MAX_FIELD_ZONES,auditFieldWork,fieldControlOf,validateFieldControl,zoneOutline,
  type AuditedRow,type FieldControl,type FieldZone,
} from '../../lib/surveyFieldControl';
import {currentDeviceLocation,type Coordinate,type TerritoryPoint} from '../../lib/territorialMaps';
import type {GeographicLayer} from '../../lib/geographicImport';

const FieldMap=lazy(()=>import('../SatelliteRadarCanvas').then(m=>({default:m.SatelliteRadarCanvas})));
const when=(value?:string)=>{
  const date=new Date(value||'');
  return +date?date.toLocaleString('es-CO',{dateStyle:'medium',timeStyle:'short',timeZone:'America/Bogota'}):'Sin hora';
};
const meters=(value:number)=>Math.round(value).toLocaleString('es-CO')+' m';

type Props={
  survey:StoredSurvey;responses:SurveyResponse[];captures:StoredCapture[]|null;capturesError?:string;
  canEdit:boolean;busy:boolean;onSave:(control:FieldControl,message:string)=>void;
};

function detail(row:AuditedRow){
  const parts:string[]=[];
  if(row.capture?.accuracy)parts.push('precisión '+meters(row.capture.accuracy));
  if(row.zoneDistance)parts.push(meters(row.zoneDistance)+' fuera de '+row.zone);
  if(row.samePoint)parts.push(row.samePoint+' encuestas en el mismo punto');
  if(row.minutes!==undefined)parts.push(Math.round(row.minutes*10)/10+' min de duración');
  if(row.flags.includes('fecha_distinta')&&row.declaredDate)parts.push('anotó '+row.declaredDate);
  return parts.join(' · ');
}

function Settings({survey,control,busy,onSave,picking,setPicking,zones,setZones}:{
  survey:StoredSurvey;control:FieldControl;busy:boolean;onSave:Props['onSave'];
  picking:number|null;setPicking:(index:number|null)=>void;zones:FieldZone[];setZones:(zones:FieldZone[])=>void;
}){
  const [draft,setDraft]=useState<FieldControl>(control);
  const [errors,setErrors]=useState<string[]>([]),[locating,setLocating]=useState<number|null>(null);
  const zoneQuestions=survey.definition.questions.filter(q=>['single','dropdown','text'].includes(q.type)&&!q.personal);
  const dateQuestions=survey.definition.questions.filter(q=>q.type==='date');
  const number=(key:'maxAccuracyMeters'|'samePointMeters'|'samePointMin'|'minMinutes'|'maxSpeedKmh'|'workFrom'|'workTo',label:string,min:number,max:number,step=1)=>
    <label>{label}<input className="compact-input" type="number" min={min} max={max} step={step} value={draft[key]}
      onChange={e=>setDraft({...draft,[key]:Number(e.target.value)})}/></label>;
  const setZone=(index:number,patch:Partial<FieldZone>)=>setZones(zones.map((zone,i)=>i===index?{...zone,...patch}:zone));
  const fromOptions=()=>{
    const q=survey.definition.questions.find(item=>item.name===draft.zoneQuestion);
    const names=new Set(zones.map(z=>z.name.trim().toLowerCase()));
    const added=(q?.options||[]).filter(o=>!names.has(o.label.trim().toLowerCase())).slice(0,MAX_FIELD_ZONES-zones.length)
      .map(o=>({name:o.label,latitude:NaN,longitude:NaN,radiusMeters:500}));
    setZones([...zones,...added]);
  };
  const here=async(index:number)=>{
    setLocating(index);
    try{const point=await currentDeviceLocation();setZone(index,{latitude:Number(point.latitude.toFixed(5)),longitude:Number(point.longitude.toFixed(5))});}
    catch(e){setErrors([e instanceof Error?e.message:'No se pudo obtener la ubicación.']);}
    finally{setLocating(null);}
  };
  const save=(next:FieldControl,message:string)=>{
    const problems=next.enabled?validateFieldControl(next,survey.definition):[];
    setErrors(problems);
    if(!problems.length){setPicking(null);onSave(next,message);}
  };
  return <details className="manager-panel survey-field-settings">
    <summary><Settings2 size={16}/>Ajustar el control de campo</summary>
    <form onSubmit={e=>{e.preventDefault();save({...draft,zones,enabled:true},'Control de campo actualizado.');}}>
      <label className="follow-confirm"><input type="checkbox" checked={draft.requireGps} onChange={e=>setDraft({...draft,requireGps:e.target.checked})}/>
        En la app, no permitir enviar la encuesta sin ubicación GPS del teléfono</label>
      <div className="survey-field-grid">
        {number('maxAccuracyMeters','Precisión máxima del GPS (m)',5,500)}
        {number('samePointMeters','Distancia para «mismo punto» (m)',5,200)}
        {number('samePointMin','Encuestas en un mismo punto para alertar',2,50)}
        {number('minMinutes','Minutos mínimos por encuesta',0,120,0.5)}
        {number('maxSpeedKmh','Velocidad máxima entre encuestas (km/h)',10,300)}
        {number('workFrom','Horario de campo: desde la hora (0-23)',0,23)}
        {number('workTo','Horario de campo: hasta la hora (1-24)',1,24)}
        <label>Pregunta con la fecha de la encuesta
          <select className="compact-input" value={draft.dateQuestion===undefined?'*':draft.dateQuestion} onChange={e=>setDraft({...draft,dateQuestion:e.target.value==='*'?undefined:e.target.value})}>
            <option value="*">{dateQuestions.length===1?`Detectar sola (${dateQuestions[0].label})`:'Detectar sola'}</option>
            {dateQuestions.map(q=><option key={q.name} value={q.name}>{q.label}</option>)}
            <option value="">No comparar la fecha</option>
          </select>
        </label>
      </div>
      <p>El horario y el día se toman del reloj del teléfono al abrir el formulario, en hora de Colombia. Una encuesta iniciada fuera del horario, o con una fecha anotada distinta de ese día, queda marcada.</p>
      <fieldset><legend>Zonas del estudio</legend>
        <p>Cada zona es un círculo con centro y radio. Si elige la pregunta de localidad, cada encuesta se compara con la zona que tiene el mismo nombre que la respuesta; si no coincide ninguna, con la zona más cercana.</p>
        <label>Pregunta de localidad o barrio
          <select className="compact-input" value={draft.zoneQuestion||''} onChange={e=>setDraft({...draft,zoneQuestion:e.target.value||undefined})}>
            <option value="">Comparar con todas las zonas</option>
            {zoneQuestions.map(q=><option key={q.name} value={q.name}>{q.label}</option>)}
          </select>
        </label>
        <ul className="survey-field-zones">{zones.map((zone,index)=><li key={index}>
          <label>Nombre<input className="compact-input" value={zone.name} maxLength={120} onChange={e=>setZone(index,{name:e.target.value})}/></label>
          <label>Latitud<input className="compact-input" type="number" step="any" value={Number.isFinite(zone.latitude)?zone.latitude:''} onChange={e=>setZone(index,{latitude:e.target.value===''?NaN:Number(e.target.value)})}/></label>
          <label>Longitud<input className="compact-input" type="number" step="any" value={Number.isFinite(zone.longitude)?zone.longitude:''} onChange={e=>setZone(index,{longitude:e.target.value===''?NaN:Number(e.target.value)})}/></label>
          <label>Radio (m)<input className="compact-input" type="number" min={50} max={50000} value={zone.radiusMeters} onChange={e=>setZone(index,{radiusMeters:Number(e.target.value)})}/></label>
          <div className="module-actions">
            <button type="button" className={`compact-button${picking===index?' is-primary':''}`} aria-pressed={picking===index} onClick={()=>setPicking(picking===index?null:index)}>
              <MapPin size={16}/>{picking===index?'Toque el mapa':'Ubicar en el mapa'}</button>
            <button type="button" className="compact-button" disabled={locating!==null} onClick={()=>void here(index)}>{locating===index?'Ubicando…':'Usar mi ubicación'}</button>
            <button type="button" className="compact-button" onClick={()=>{setZones(zones.filter((_,i)=>i!==index));setPicking(null);}}>
              <Trash2 size={16}/><span className="sr-only">Quitar zona {zone.name||index+1}</span></button>
          </div>
        </li>)}</ul>
        <div className="module-actions">
          <button type="button" className="compact-button" disabled={zones.length>=MAX_FIELD_ZONES}
            onClick={()=>setZones([...zones,{name:'',latitude:NaN,longitude:NaN,radiusMeters:500}])}><Plus size={16}/>Agregar zona</button>
          {draft.zoneQuestion&&survey.definition.questions.find(q=>q.name===draft.zoneQuestion)?.options?.length?
            <button type="button" className="compact-button" onClick={fromOptions}>Crear una zona por cada localidad</button>:null}
        </div>
      </fieldset>
      {errors.length>0&&<div role="alert" className="compact-alert"><ul>{errors.slice(0,6).map(e=><li key={e}>{e}</li>)}</ul></div>}
      <div className="module-actions">
        <button type="submit" className="compact-button is-primary" disabled={busy}>Guardar control de campo</button>
        <button type="button" className="compact-button" disabled={busy} onClick={()=>save({...control,enabled:false},'Control de campo apagado. Los puntos ya guardados se conservan y no se guardan nuevos.')}>Apagar control de campo</button>
      </div>
    </form>
  </details>;
}

export function SurveyFieldControl({survey,responses,captures,capturesError,canEdit,busy,onSave}:Props){
  const control=fieldControlOf(survey.definition);
  const [zones,setZones]=useState<FieldZone[]>(control?.zones||[]);
  const [picking,setPicking]=useState<number|null>(null);
  const [layer,setLayer]=useState<'streets'|'satellite'>('satellite');
  const [show,setShow]=useState<'flagged'|'all'>('flagged');
  const excluded=useMemo(()=>new Set(survey.excludedIds),[survey.excludedIds]);
  const audit=useMemo(()=>{
    if(!control||!captures)return null;
    const byId=new Map(captures.map(c=>[c.id,c]));
    const rows=responses.filter(r=>!excluded.has(r.id)&&!excluded.has(r.externalId||''))
      .map(r=>({id:r.id,submittedAt:r.submittedAt,answers:r.answers,capture:byId.get(r.id),source:r.source}));
    const sources=new Map(rows.map(r=>[r.id,r.source]));
    return auditFieldWork(rows,control,survey.definition,row=>sources.get(row.id)||'kobo');
  },[control,captures,responses,excluded,survey.definition]);
  const points=useMemo<TerritoryPoint[]>(()=>(audit?.rows||[]).filter(r=>r.capture?.latitude!==undefined&&(show==='all'||r.flags.length)).map(r=>({
    id:r.id,recordId:r.id,type:'import',name:`${when(r.capture?.startedAt||r.submittedAt)} · ${r.collectorKey?collectorLabel(r.collectorKey):'sin encuestador'}`,
    subtitle:r.flags.map(f=>FIELD_FLAG_LABELS[f]).join(', '),municipality:'',status:r.flags.length?'alerta':'ok',
    latitude:r.capture!.latitude!,longitude:r.capture!.longitude!,color:r.flags.length?'#dc2626':'#16a34a',
  })),[audit,show]);
  const zoneLayers=useMemo<GeographicLayer[]>(()=>{
    const valid=zones.filter(z=>Number.isFinite(z.latitude)&&Number.isFinite(z.longitude)&&z.radiusMeters>0);
    return valid.length?[{id:'zonas-estudio',name:'Zonas del estudio',features:valid.map((zone,i)=>({id:'zona-'+i,name:zone.name||'Zona '+(i+1),
      geometries:[{type:'Polygon',coordinates:zoneOutline(zone)}]}))} as unknown as GeographicLayer]:[];
  },[zones]);
  const fit=useMemo<Coordinate[]|undefined>(()=>{
    const all=[...points,...zones.filter(z=>Number.isFinite(z.latitude)&&Number.isFinite(z.longitude))];
    return all.length?all.map(p=>({latitude:p.latitude,longitude:p.longitude})):undefined;
  },[points,zones]);

  if(!control)return <section className="manager-panel survey-field">
    <h3><MapPin size={16} className="inline"/> Control de campo</h3>
    <p>Active el control de campo para registrar el punto GPS, las horas y el encuestador de cada envío, ver las encuestas en un mapa y recibir alertas cuando parezcan llenadas fuera del sitio del estudio.</p>
    {canEdit?<button type="button" className="compact-button is-primary" disabled={busy}
      onClick={()=>onSave({...DEFAULT_FIELD_CONTROL},survey.source==='kobo'?'Control de campo activado. Sincronice con Kobo para traer los puntos de los envíos.':'Control de campo activado. Desde ahora la app exige el GPS al responder.')}>
      Activar control de campo</button>:<p>Pida a quien administra la encuesta que lo active.</p>}
  </section>;

  const flagged=(audit?.rows||[]).filter(r=>r.flags.length).sort((a,b)=>(b.capture?.startedAt||b.submittedAt).localeCompare(a.capture?.startedAt||a.submittedAt));
  return <section className="manager-panel survey-field" aria-label="Control de campo">
    <div className="survey-line">
      <h3><MapPin size={16} className="inline"/> Control de campo</h3>
      <div className="survey-grades" role="group" aria-label="Tipo de mapa">
        <button type="button" aria-pressed={layer==='satellite'} onClick={()=>setLayer('satellite')}>Satélite</button>
        <button type="button" aria-pressed={layer==='streets'} onClick={()=>setLayer('streets')}>Calles</button>
      </div>
    </div>
    {capturesError?<p role="alert" className="compact-alert">{capturesError}</p>:!audit?<p role="status">Cargando ubicaciones…</p>:<>
      <div className="survey-field-kpis">
        <p><strong>{audit.withGps}</strong> de {audit.rows.length} con GPS</p>
        <p className={audit.flagged?'text-amber-300':''}><strong>{audit.flagged}</strong> con alerta</p>
        <p><strong>{audit.collectors.length}</strong> encuestadores identificados</p>
      </div>
      {!captures?.length&&audit.rows.length>0&&<p className="manager-notice">{survey.source==='kobo'
        ?'Aún no hay puntos guardados. Use «Sincronizar con Kobo» para traer la ubicación, las horas y el usuario de cada envío.'
        :'Los envíos anteriores a la activación no tienen punto de captura.'}</p>}
      {audit.anonymous>0&&<p className="compact-alert"><AlertTriangle size={16} className="inline"/> {audit.anonymous} envíos no dicen quién los tomó, así que no se pueden comparar por encuestador.
        {survey.source==='kobo'?' En Kobo, active «Exigir autenticación para enviar» en la configuración del proyecto y entregue a cada encuestador su propio usuario.':''}</p>}
      <div className="survey-line">
        <p>{picking!==null?'Toque el mapa para ubicar el centro de la zona.':'Rojo: con alerta · Verde: sin alerta. Las zonas del estudio se dibujan en amarillo.'}</p>
        <div className="survey-grades" role="group" aria-label="Puntos del mapa">
          <button type="button" aria-pressed={show==='flagged'} onClick={()=>setShow('flagged')}>Solo alertas</button>
          <button type="button" aria-pressed={show==='all'} onClick={()=>setShow('all')}>Todas</button>
        </div>
      </div>
      <Suspense fallback={<p role="status">Cargando mapa…</p>}>
        <FieldMap layer={layer} points={points} geographicLayers={zoneLayers} fitCoordinates={fit} fitLabel="Ver todas las encuestas"
          onPickLocation={picking===null?undefined:point=>{
            setZones(zones.map((z,i)=>i===picking?{...z,latitude:Number(point.latitude.toFixed(5)),longitude:Number(point.longitude.toFixed(5))}:z));
            setPicking(null);
          }}/>
      </Suspense>
      {audit.collectors.length>0&&<div className="survey-table-wrap"><table className="survey-table">
        <caption><UserCheck size={16} className="inline"/> Por encuestador</caption>
        <thead><tr><th scope="col">Encuestador</th><th scope="col">Encuestas</th><th scope="col">Con GPS</th><th scope="col">Con alerta</th></tr></thead>
        <tbody>{audit.collectors.map(c=><tr key={c.key}><th scope="row">{c.label}</th><td data-label="Encuestas">{c.total}</td>
          <td data-label="Con GPS">{c.withGps}</td><td data-label="Con alerta">{c.flagged} ({Math.round(c.flagged/c.total*100)} %)</td></tr>)}</tbody>
      </table></div>}
      {flagged.length>0&&<details className="survey-records" open={flagged.length<=10}>
        <summary>Encuestas para revisar ({flagged.length})</summary>
        <ul>{flagged.slice(0,100).map(row=><li className="survey-line" key={row.id}>
          <div><strong>{when(row.capture?.startedAt||row.submittedAt)} · {row.collectorKey?collectorLabel(row.collectorKey):'Sin encuestador'}</strong>
            <p className="text-amber-300">{row.flags.map(f=>FIELD_FLAG_LABELS[f]).join(' · ')}</p>
            {detail(row)&&<p>{detail(row)}</p>}</div>
        </li>)}</ul>
        {flagged.length>100&&<p>Se muestran las 100 más recientes.</p>}
      </details>}
    </>}
    <p className="survey-scope">Los puntos se guardan con unos 11 m de aproximación, solo desde que se activa el control, y únicamente los ven la administración y los perfiles directivos de esta encuesta. Las alertas indican qué revisar; no prueban por sí solas un fraude.</p>
    {canEdit&&<React.Fragment key={survey.revision}><Settings survey={survey} control={control} busy={busy} onSave={onSave}
      picking={picking} setPicking={setPicking} zones={zones} setZones={setZones}/></React.Fragment>}
  </section>;
}
