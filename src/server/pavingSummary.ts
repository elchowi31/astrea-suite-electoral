import {printedLayout} from './pavingIdentity.js';
// Encuesta previa de pavimentación de Astrea. La API solo entrega estos agregados.
export type PavingZone = {
  latitude:number; longitude:number; count:number; pointCounts?:number[]; unverified?:boolean;
};
export type PavingSummary = {
  received:number; households:number; shops:number; pilots:number; duplicates:number; discarded:number;
  paperRecords?:number;
  withGps:number; population:number; validHouseholds:number;
  coverage:PavingZone[];
  groups:{label:string; men:number; women:number}[];
  questions:{label:string; base:number; multiple:boolean; options:{label:string; count:number}[]}[];
};

type Answers = Record<string,string>;
type Item = {
  field:string; label:string; values:Record<string,string>; multiple?:boolean;
  relevant?:(r:Answers)=>boolean;
  textCoverage?:boolean;
};

// Opciones y saltos del XLSForm astrea_previa_pavimentacion. Ninguna etiqueta procede de una entrevista.
const ages = ['0 a 5 años', '6 a 11 años', '12 a 18 años', '19 a 26 años', '27 a 59 años', '60 años o más'];
const choices = {
  conoce:{si:'Sí', no:'No', ns:'No recuerda', pnr:'Prefiere no responder'},
  respuesta:{si:'Sí', no:'No', ns:'No sabe', pnr:'Prefiere no responder'},
  tenencia:{propia:'Propia', arriendo:'En arriendo', prestada:'En préstamo o usufructo', otra:'Otra forma de ocupación', ns:'No sabe', pnr:'Prefiere no responder'},
  actividad:{comercio:'Comercio al por menor o al por mayor', comidas:'Preparación y venta de comidas o bebidas', servicios:'Servicios personales o profesionales', taller:'Taller, fabricación o reparación', otra:'Otra actividad', ns:'No sabe', pnr:'Prefiere no responder'},
  medios:{reunion:'Reunión de socialización', jac:'Junta de Acción Comunal', impreso:'Volantes o carteleras', vecinos:'Vecinos o familiares', personal:'Visita del equipo de obra', digital:'Redes sociales o mensajería', radio:'Radio o perifoneo', otro:'Otro medio', ns:'No recuerda el medio', pnr:'Prefiere no responder'},
  problema:{polvo:'Polvo', barro:'Barro', inundacion:'Inundación o agua estancada', peaton:'Dificultad para caminar o cruzar', vehiculo:'Dificultad para entrar o salir en vehículo', emergencia:'Dificultad de acceso de vehículos de emergencia', inseguridad:'Inseguridad', residuos:'Acumulación de residuos', otro:'Otro problema', ninguno:'Ningún problema', ns:'No sabe', pnr:'Prefiere no responder'},
  medidas:{paso:'Paso peatonal continuo', rampa:'Rampa o paso sin escalones', cruce:'Cruce señalizado y protegido', vehiculo:'Acceso vehicular coordinado', carga:'Horario para carga y descarga', otra:'Otra medida de acceso', ns:'Por determinar', pnr:'Prefiere no responder'},
  garaje:{si:'Sí', no:'No', na:'No hay garaje ni parqueadero', ns:'No sabe', pnr:'Prefiere no responder'},
  vehiculo:{moto:'Motocicleta', carro:'Automóvil o camioneta', carga:'Vehículo de carga', bici:'Bicicleta', otro:'Otro tipo de vehículo', ns:'No sabe', pnr:'Prefiere no responder'},
  red:{si:'Sí', no:'No', ns:'No sabe', na:'No hay conexión a esta red', pnr:'Prefiere no responder'},
  agua:{fuga:'Fuga de agua', dano:'Daño visible en la conexión', presion:'Baja presión o falta de suministro', otro:'Otro problema de acueducto', ns:'No puede precisar', pnr:'Prefiere no responder'},
  saneamiento:{rebose:'Rebosamiento', obstruccion:'Obstrucción o drenaje lento', dano:'Daño visible en la conexión', olor:'Malos olores', otro:'Otro problema de alcantarillado', ns:'No puede precisar', pnr:'Prefiere no responder'},
  estado:{bueno:'Parece estar en buen estado', revisar:'Considera que requiere revisión', ns:'No conoce el estado', pnr:'Prefiere no responder'},
  informa:{si:'Sí, puede informar el total y la distribución', no:'Prefiere no informar el conteo', ns:'No conoce la distribución completa'},
  categoria:{municipal:'Entidad municipal', departamental:'Entidad departamental', nacional:'Entidad nacional', varias:'Menciona varias entidades', otra:'Otra organización', indeterminada:'No es posible clasificar la respuesta', pnr:'Prefiere no responder'},
  expectativa:{movilidad:'Mejor movilidad en la vía', peatonal:'Mejor acceso peatonal', valorizacion:'Valorización de los predios', polvo:'Menos polvo', agua:'Menor acumulación de agua', entorno:'Mejor entorno del barrio', comercio:'Mejores condiciones para el comercio', otra:'Otra expectativa', ninguna:'Ninguna en particular', ns:'No sabe', pnr:'Prefiere no responder'},
};
const first = (r:Answers)=>r.id_unidad.endsWith('-H1');
const connected = (v:string)=>['si','no','ns'].includes(v);
const items:Item[] = [
  {field:'visita/tenencia',label:'¿En qué condición ocupa el hogar la vivienda?',
    values:choices.tenencia},
  {field:'visita/negocio',label:'¿Funciona algún negocio o actividad económica en el predio?',
    values:choices.respuesta,relevant:first},
  {field:'visita/actividad',label:'¿Cuál es la actividad económica principal?',
    values:choices.actividad,relevant:r=>first(r)&&r.negocio==='si'},
  {field:'informacion/q01_conoce',label:'1. Antes de esta visita, ¿sabía que se prevé iniciar la pavimentación de su calle?',
    values:choices.conoce},
  {field:'informacion/q02_medios',label:'2. ¿Por qué medios se enteró del proyecto?',
    values:choices.medios,multiple:true,relevant:r=>r.q01_conoce==='si'},
  {field:'accesos/q04_problema',label:'3. ¿Cuál es el principal problema que le ocasiona hoy el estado de esta vía?',
    values:choices.problema},
  {field:'accesos/q05_apoyo',label:'4. Durante la obra, ¿necesitará alguna medida especial para entrar o salir?',
    values:choices.respuesta},
  {field:'accesos/q05_medidas',label:'4a. ¿Qué medidas facilitarían el acceso?',
    values:choices.medidas,multiple:true,relevant:r=>r.q05_apoyo==='si'},
  {field:'accesos/q06_garaje',label:'5. ¿Un cierre temporal afectaría el acceso al garaje o parqueadero del predio?',
    values:choices.garaje,relevant:first},
  {field:'accesos/q06_vehiculo',label:'5a. ¿Qué tipos de vehículos se verían afectados?',
    values:choices.vehiculo,multiple:true,relevant:r=>first(r)&&r.q06_garaje==='si'},
  {field:'redes/q07_acueducto',label:'6a. ¿Ha notado algún problema actual en la conexión de acueducto del predio?',
    values:choices.red,relevant:first},
  {field:'redes/q07_acueducto_detalle',label:'¿Qué problema de acueducto ha notado?',
    values:choices.agua,multiple:true,relevant:r=>first(r)&&r.q07_acueducto==='si'},
  {field:'redes/q07_alcantarillado',label:'6b. ¿Ha notado algún problema actual en la conexión de alcantarillado del predio?',
    values:choices.red,relevant:first},
  {field:'redes/q07_alcantarillado_detalle',label:'¿Qué problema de alcantarillado ha notado?',
    values:choices.saneamiento,multiple:true,relevant:r=>first(r)&&r.q07_alcantarillado==='si'},
  {field:'redes/q08_acueducto',label:'7a. ¿En qué estado cree que está la acometida de acueducto?',
    values:choices.estado,relevant:r=>first(r)&&connected(r.q07_acueducto)},
  {field:'redes/q08_alcantarillado',label:'7b. ¿En qué estado cree que está la acometida de alcantarillado?',
    values:choices.estado,relevant:r=>first(r)&&connected(r.q07_alcantarillado)},
  {field:'poblacion/q09_informa',label:'8. ¿Puede informar cuántas personas viven habitualmente en este hogar y cómo se distribuyen por edad y sexo?',
    values:choices.informa},
  {field:'cierre/q10_conoce_entidad',label:'9. ¿Sabe qué entidad gestionó el proyecto de pavimentación?',
    values:choices.respuesta},
  {field:'cierre/q10_categoria',label:'9a. ¿Cuál entidad recuerda?',
    values:choices.categoria,relevant:r=>r.q10_conoce_entidad==='si'},
  {field:'cierre/q11_profesional',label:'10. ¿Sabe quién fue el profesional que formuló el proyecto de pavimentación de esta calle?',
    values:choices.respuesta},
  {field:'cierre/q11_canal',label:'10a. ¿Sabe dónde presentar una inquietud o reportar un problema relacionado con la obra?',
    values:choices.respuesta},
  {field:'cierre/q12_expectativa',label:'11. ¿Cuál es su principal expectativa frente a la pavimentación?',
    values:choices.expectativa},
];

// La versión impresa conserva las opciones del documento. Para los textos libres
// se consultan únicamente indicadores de presencia calculados por el formulario.
const paperAges=['0-5 años','6-11 años','12-18 años','19-26 años','27-59 años','Mayor de 60 años'];
const yesNo={si:'Sí', no:'No'}, noYes={no:'No',si:'Sí'};
const filled={si:'Con respuesta', no:'Sin respuesta'};
const paperItems:Item[]=[
  {field:'visita/tenencia',label:'Calidad en la que habita el predio',
    values:{propia:'Propietario(a)',arriendo:'Arrendatario(a)',comerciante:'Comerciante',otra:'Otro'}},
  {field:'visita/negocio',label:'¿Funciona algún negocio o actividad económica en esta vivienda?',values:noYes},
  {field:'informacion/q01_conoce',label:'1. ¿Tenía conocimiento de que próximamente iniciará la obra de pavimentación en su calle?',values:yesNo},
  {field:'informacion/q02_medios',label:'2. ¿Por qué medio se enteró del proyecto? (Puede marcar varias opciones)',multiple:true,
    values:{reunion:'Reunión de socialización',jac:'Junta de Acción Comunal (JAC)',impreso:'Volantes / Carteleras',vecinos:'Vecinos',no_enterado:'No estaba enterado(a)'}},
  {field:'accesos/q04_problema',label:'3. ¿Cuál es el principal problema que le genera actualmente el estado de la vía sin pavimentar?',
    values:{polvo:'Polvo / Afectaciones respiratorias',barro:'Barro e inundaciones en época de lluvia',
      vehiculo:'Dificultad para ingreso de vehículos/ambulancias',inseguridad:'Inseguridad o acumulación de basuras',otro:'Otro'}},
  {field:'accesos/q05_apoyo',label:'4. ¿En esta vivienda residen personas con discapacidad, movilidad reducida, adultos mayores o pacientes que requieran atención médica domiciliaria constante?',values:noYes},
  {field:'accesos/q06_garaje',label:'5. ¿Cuenta con garaje o parqueadero en el predio que se vea afectado temporalmente por el cierre de la vía?',values:yesNo},
  {field:'redes/q07_conexiones',label:'6. ¿Presenta actualmente algún problema con sus conexiones de acueducto o alcantarillado (fugas, rebosamientos, acometidas en mal estado)?',values:noYes},
  {field:'cierre/q10_con_dato',label:'8. ¿Sabe usted qué entidad pública gestionó el proyecto de pavimentación de esta calle?',textCoverage:true,values:filled},
  {field:'cierre/q11_con_dato',label:'9. ¿Sabe usted quién fue el profesional encargado de formular y elaborar el proyecto de pavimentación?',textCoverage:true,values:filled},
  {field:'cierre/q12_expectativa',label:'10. ¿Cuál es su principal expectativa frente a esta obra de pavimentación?',
    values:{movilidad:'Mejorar la movilidad y el acceso al barrio',valorizacion:'Valorización de las viviendas',entorno:'Mejorar la salud y el entorno ambiental',otra:'Otro'}},
  {field:'cierre/q13_con_dato',label:'11. ¿Qué inquietud, sugerencia o recomendación tiene antes de que inicien los trabajos?',textCoverage:true,values:filled},
];

// El mapa solo recibe la zona calculada por el formulario. Se excluyen puntos GPS y textos libres.
export const LEGACY_FIELDS:string[] = [
  '_id','_submission_time','_validation_status','inicio/participa','visita/tipo_registro','visita/fecha',
  'visita/tipo_unidad','visita/id_unidad','visita/numero_hogar','visita/precision_metros',
  'visita/autoriza_gps','visita/zona_gps',
  ...items.map(q=>q.field), 'poblacion/grupos_edad_presentes','poblacion/total_hogar_declarado',
  'poblacion/total_masculino','poblacion/total_femenino','poblacion/total_poblacion',
  ...ages.flatMap((_,i)=>['cantidad_m','cantidad_f','poblacion_m','poblacion_f','total_edad']
    .map(name=>'poblacion/'+name+'_'+(i+1))),
];

export const PRINTED_FIELDS=[
  '_id','_submission_time','_validation_status','visita/formato_impreso','visita/fecha',
  'visita/precision_metros','visita/autoriza_gps','visita/zona_gps',...paperItems.map(q=>q.field),
  'poblacion/total_masculino','poblacion/total_femenino','poblacion/total_poblacion',
  ...paperAges.flatMap((_,i)=>['poblacion/cantidad_m_'+(i+1),'poblacion/cantidad_f_'+(i+1)]),
];
export const PAVING_FIELDS=[...new Set([...LEGACY_FIELDS,...PRINTED_FIELDS])];
const paper=(r:Answers)=>r.formato_impreso===printedLayout;

const fieldName = (path:string)=>path.slice(path.lastIndexOf('/')+1);
function readRow(raw:Record<string,unknown>):Answers {
  const row:Answers=Object.create(null);
  const marker=raw['visita/formato_impreso']??raw.formato_impreso;
  // Una exportación de versiones combinadas puede compartir nombres con
  // campos que anteriormente eran cerrados y ahora son de texto libre.
  for(const path of marker===printedLayout?PRINTED_FIELDS:LEGACY_FIELDS){
    const name=fieldName(path);
    let value=Object.hasOwn(raw,path)?raw[path]:raw[name];
    if(marker===printedLayout&&name==='autoriza_gps'&&Array.isArray(value)&&value.length===1&&value[0]==='si')value='si';
    if((name==='autoriza_gps'||name==='zona_gps')&&typeof value!=='string')value='';
    if(name==='_validation_status' && value && typeof value==='object')value=(value as {uid?:string}).uid;
    if(Array.isArray(value)&&value.every(v=>typeof v==='string'))value=value.join(' ');
    row[name]=typeof value==='number'||typeof value==='string'?String(value).trim():'';
  }
  return row;
}

// Solo la autorización expresa y dos números en zona_gps habilitan la cobertura.
// Repetimos el redondeo al centésimo antes de agrupar, incluso si el archivo se editó.
function addZone(row:Answers,zones:Map<string,PavingZone>){
  if(row.autoriza_gps!=='si'||!/^[-]?\d{1,2}(?:\.\d+)?\s+-\d{1,2}(?:\.\d+)?$/.test(row.zona_gps))return;
  const [latitude,longitude]=row.zona_gps.split(/\s+/).map(value=>Math.round(Number(value)*100)/100);
  // Filtro de rangos geográficos, sin consultar servicios externos.
  const mainland=latitude>=-4.25&&latitude<=12.5&&longitude>=-79.1&&longitude<=-66.8;
  const islands=latitude>=12.45&&latitude<=13.5&&longitude>=-81.8&&longitude<=-81.25;
  const malpelo=latitude>=3.95&&latitude<=4&&longitude>=-81.62&&longitude<=-81.57;
  if(!mainland&&!islands&&!malpelo)return;
  const key=latitude+','+longitude;
  let cell=zones.get(key);
  if(!cell){cell={latitude,longitude,count:0};zones.set(key,cell);}
  cell.count++;
  return cell;
}

const integer=(s:string)=>/^(0|[1-9]\d*)$/.test(s)&&Number.isSafeInteger(+s)?+s:-1;
const dateOK=(s:string)=>/^\d{4}-\d\d-\d\d$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s;
function submissionOrder(r:Answers){
  const match=/^(\d{4}-\d\d-\d\d)[T ]([01]\d|2[0-3]):([0-5]\d):([0-5]\d)(?:\.(\d{1,9}))?(Z|[+-]\d\d:?\d\d)?$/.exec(r._submission_time);
  if(!match||!dateOK(match[1])||!/^\d{1,30}$/.test(r._id)||/^0+$/.test(r._id))return '';
  const ms=Date.parse(match[1]+'T'+match[2]+':'+match[3]+':'+match[4]+(match[6]||'Z'));
  if(!Number.isFinite(ms)||ms<0)return '';
  return String(ms).padStart(15,'0')+(match[5]||'').padEnd(9,'0')+r._id.padStart(30,'0');
}

// Una inconsistencia de población invalida solo el conteo de personas.
function addPopulation(r:Answers,out:PavingSummary){
  if(paper(r)){
    const cells=paperAges.map((_,i)=>[r['cantidad_m_'+(i+1)],r['cantidad_f_'+(i+1)]]);
    if(!cells.some(([m,f])=>m||f))return;
    const pairs=cells.map(([m,f])=>[integer(m||'0'),integer(f||'0')]);
    if(pairs.some(([m,f])=>m<0||f<0))return;
    const men=pairs.reduce((n,[m])=>n+m,0),women=pairs.reduce((n,[,f])=>n+f,0);
    const total=men+women;
    if(!Number.isSafeInteger(out.population+total)||
      (r.total_poblacion&&integer(r.total_poblacion)!==total)||
      (r.total_masculino&&integer(r.total_masculino)!==men)||
      (r.total_femenino&&integer(r.total_femenino)!==women))return;
    out.population+=total;
    out.validHouseholds++;
    pairs.forEach(([m,f],i)=>{out.groups[i].men+=m;out.groups[i].women+=f;});
    return;
  }
  const total=integer(r.total_hogar_declarado);
  if(r.q09_informa!=='si'||total<1||!Number.isSafeInteger(out.population+total))return;
  const selected=r.grupos_edad_presentes.split(/\s+/);
  if(new Set(selected).size!==selected.length||selected.some(v=>!/^edad_[1-6]$/.test(v)))return;
  const counts:{men:number;women:number}[]=[];
  let men=0,women=0;
  for(let i=1;i<=ages.length;i++){
    const present=selected.includes('edad_'+i);
    function count(sex:string){
      const raw=r['cantidad_'+sex+'_'+i],computed=r['poblacion_'+sex+'_'+i];
      if(raw&&computed&&integer(raw)!==integer(computed))return -1;
      return integer(raw||computed||(present?'':'0'));
    }
    const m=count('m'),f=count('f'),ageTotal=r['total_edad_'+i];
    if(m<0||f<0||m+f>total||present!==(m+f>0)||(ageTotal&&integer(ageTotal)!==m+f))return;
    counts.push({men:m,women:f});
    men+=m;
    women+=f;
  }
  if(men+women!==total||(r.total_poblacion&&integer(r.total_poblacion)!==total)||
    (r.total_masculino&&integer(r.total_masculino)!==men)||(r.total_femenino&&integer(r.total_femenino)!==women))return;
  out.population+=total;
  out.validHouseholds++;
  counts.forEach((c,i)=>{out.groups[i].men+=c.men;out.groups[i].women+=c.women;});
}

function tally(item:Item,rows:Answers[]):PavingSummary['questions'][number]{
  const counts=new Map(Object.keys(item.values).map(k=>[k,0]));
  let base=0;
  for(const row of rows){
    if(item.relevant&&!item.relevant(row))continue;
    const values=row[fieldName(item.field)].split(/\s+/);
    if(values.some(v=>!counts.has(v))||new Set(values).size!==values.length||
      (values.length>1&&(!item.multiple||values.includes('ns')||values.includes('pnr')||values.includes('no_enterado'))))continue;
    base++;
    for(const v of values)counts.set(v,counts.get(v)!+1);
  }
  return {label:item.label,base,multiple:!!item.multiple,options:[...counts].map(([key,count])=>({label:item.values[key],count}))};
}

export function summarizePaving(rows:Record<string,unknown>[],onLocated?:(zone:PavingZone,id:string)=>void):PavingSummary{
  const out:PavingSummary={received:rows.length,households:0,shops:0,pilots:0,duplicates:0,discarded:0,
    withGps:0,population:0,validHouseholds:0,coverage:[],groups:[],questions:[]};
  const today=new Date(Date.now()-5*3600000).toISOString().slice(0,10); // Colombia
  const latest=new Map<string,{order:string;row:Answers}>();
  for(const raw of rows){
    if(!raw||typeof raw!=='object'){out.discarded++;continue;}
    const row=readRow(raw);
    if(row.tipo_registro==='piloto'){out.pilots++;continue;}
    const id=paper(row)?'envio-'+row._id:row.id_unidad,order=submissionOrder(row);
    if(!order||(!paper(row)&&(row.tipo_registro!=='campo'||!/^T(?!000)\d{3}-P(?!00000)\d{5}-(?:H[1-9]\d*|L)$/.test(id)))){
      out.discarded++;continue;
    }
    const previous=latest.get(id);
    if(previous)out.duplicates++;
    if(!previous||previous.order<order)latest.set(id,{order,row});
  }
  const households:Answers[]=[];
  const zones=new Map<string,PavingZone>();
  const locate=(row:Answers)=>{
    const zone=addZone(row,zones);
    // El formulario actual registra una ubicación con permiso y zona válidos.
    // La precisión por sí sola no es un punto, y algunos equipos no la informan.
    if(zone&&paper(row))out.withGps++;
    // La referencia se usa solo durante la consulta y nunca se incorpora al resumen.
    if(zone)onLocated?.(zone,row._id);
  };
  for(const {row} of latest.values()){
    // No sustituir una entrevista rechazada por la versión anterior de la misma unidad.
    if((!paper(row)&&row.participa!=='si')||row._validation_status==='validation_status_not_approved'||!dateOK(row.fecha)||row.fecha>today){
      out.discarded++;continue;
    }
    if(paper(row)){households.push(row);locate(row);continue;}
    if(row.tipo_unidad==='local'&&row.id_unidad.endsWith('-L')){out.shops++;locate(row);continue;}
    if(row.tipo_unidad!=='hogar'||row.id_unidad.endsWith('-L')||
       (row.numero_hogar&&row.numero_hogar!==row.id_unidad.split('-H')[1])){
      out.discarded++;continue;
    }
    households.push(row);
    locate(row);
  }
  out.coverage=[...zones.values()].sort((a,b)=>a.latitude-b.latitude||a.longitude-b.longitude);
  out.households=households.length;
  const current=households.filter(paper);
  if(current.length)out.paperRecords=current.length;
  if(out.households<5)return out;
  const labels=current.length?paperAges.slice():ages;
  if(current.length&&current.length<households.length)labels[5]='Mayor de 60 años (antes, 60 años o más)';
  out.groups=labels.map(label=>({label,men:0,women:0}));
  for(const row of households){
    if(!paper(row)&&(!row.autoriza_gps||row.autoriza_gps==='si')&&/^\d+(?:\.\d+)?$/.test(row.precision_metros)&&Number.isFinite(+row.precision_metros)&&+row.precision_metros>0)out.withGps++;
    addPopulation(row,out);
  }
  // No combinar respuestas a preguntas con opciones y enunciados diferentes.
  if(current.length){
    if(current.length>=5)out.questions=paperItems.map(item=>tally(item,current));
    return out;
  }
  // La versión anterior solo preguntaba por el canal en el numeral 11.
  const hasProfessional=households.some(row=>row.q11_profesional);
  out.questions=items.filter(item=>item.field!=='cierre/q11_profesional'||hasProfessional).map(item=>tally(item,households));
  return out;
}

/** Opciones fijas del formulario para consultar el cuestionario sin respuestas. */
export const pavingQuestions=paperItems.map(q=>({
  label:q.label,multiple:!!q.multiple,options:q.textCoverage?[]:Object.values(q.values),
  kind:(q.textCoverage?'text':'choice') as 'text'|'choice'|'population',
}));
pavingQuestions.splice(8,0,{label:'7. Población beneficiaria del proyecto',multiple:false,options:paperAges,kind:'population'});
