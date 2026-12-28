// Operación única para ajustar al formato entregado. Solo se actualiza el diseño del proyecto verificado.
import {koboConfig,koboRequest,KoboError} from '../src/server/kobo.js';
import {hasPavingSchema,isPavingName,hasPrintedLayout} from '../src/server/pavingIdentity.js';
import {readPaving} from '../src/server/pavingKobo.js';
import {isDeepStrictEqual as same} from 'node:util';
const desired:any={"survey":[{"type":"begin_group","name":"visita","label":["Datos del predio y del encuestado"],"appearance":"field-list"},{"type":"calculate","name":"formato_impreso","calculation":"'papel11'"},{"type":"text","name":"localidad","label":["Proyecto: Pavimentación de vías en el barrio"]},{"type":"text","name":"encuestador","label":["Encuestador(a)"]},{"type":"date","name":"fecha","label":["Fecha"],"required":"yes","default":"today()"},{"type":"text","name":"numero_encuesta","label":["N.º"]},{"type":"text","name":"nombre_completo","label":["Nombre completo"]},{"type":"text","name":"telefono","label":["Teléfono / Celular"]},{"type":"text","name":"direccion","label":["Dirección / Manzana y Casa"]},{"type":"select_multiple","name":"autoriza_gps","label":["Ubicación GPS (opcional)"],"select_from_list_name":"permiso"},{"type":"geopoint","name":"ubicacion_gps","label":["Capturar ubicación de la encuesta"],"hint":["Toque la mira junto al buscador y permita el acceso a la ubicación. Espere el aviso «Ubicación capturada». Si no aparece, revise el permiso de ubicación del navegador."],"required":"yes","relevant":"selected(${autoriza_gps}, 'si')","constraint":"abs(number(selected-at(., 0))) <= 90 and abs(number(selected-at(., 1))) <= 180 and (round(number(selected-at(., 0)), 2) != 0 or round(number(selected-at(., 1)), 2) != 0)","constraint_message":["La ubicación no es válida. Toque de nuevo la mira para actualizarla."],"required_message":["Falta capturar la ubicación. Toque la mira o desmarque la autorización para continuar sin GPS."]},{"type":"calculate","name":"latitud","calculation":"if(selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '', selected-at(${ubicacion_gps}, 0), '')"},{"type":"calculate","name":"longitud","calculation":"if(selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '', selected-at(${ubicacion_gps}, 1), '')"},{"type":"calculate","name":"precision_metros","calculation":"if(selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '', selected-at(${ubicacion_gps}, 3), '')"},{"type":"calculate","name":"zona_gps","calculation":"if(selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '' and abs(number(${latitud})) <= 90 and abs(number(${longitud})) <= 180 and (round(number(${latitud}), 2) != 0 or round(number(${longitud}), 2) != 0), concat(substring-before(concat(string(round(number(${latitud}), 2)), '.'), '.'), '.', substr(concat(substring-after(string(round(number(${latitud}), 2)), '.'), '00'), 0, 2), ' ', substring-before(concat(string(round(number(${longitud}), 2)), '.'), '.'), '.', substr(concat(substring-after(string(round(number(${longitud}), 2)), '.'), '00'), 0, 2)), '')"},{"type":"note","name":"ubicacion_capturada","label":["Ubicación capturada\nLatitud · ${latitud}\nLongitud · ${longitud}"],"relevant":"selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '' and ${zona_gps} != ''"},{"type":"note","name":"lectura_precision","label":["Precisión estimada · ${precision_metros} m"],"relevant":"selected(${autoriza_gps}, 'si') and ${ubicacion_gps} != '' and ${zona_gps} != '' and number(${precision_metros}) > 0"},{"type":"text","name":"cedula","label":["Cédula (C.C.)"]},{"type":"select_one","name":"tenencia","label":["Calidad en la que habita el predio"],"select_from_list_name":"ocupacion"},{"type":"text","name":"tenencia_otro","label":["Otro"],"relevant":"${tenencia} = 'otra'"},{"type":"select_one","name":"negocio","label":["¿Funciona algún negocio o actividad económica en esta vivienda?"],"select_from_list_name":"no_si"},{"type":"text","name":"negocio_cual","label":["¿Cuál?"],"relevant":"${negocio} = 'si'"},{"type":"end_group"},{"type":"begin_group","name":"informacion","label":["Información y socialización del proyecto"],"appearance":"field-list"},{"type":"select_one","name":"q01_conoce","label":["1. ¿Tenía conocimiento de que próximamente iniciará la obra de pavimentación en su calle?"],"required":"yes","select_from_list_name":"si_no"},{"type":"select_multiple","name":"q02_medios","label":["2. ¿Por qué medio se enteró del proyecto? (Puede marcar varias opciones)"],"constraint":"not(selected(., 'no_enterado')) or count-selected(.) = 1","constraint_message":["Marque «No estaba enterado(a)» por separado."],"select_from_list_name":"medios"},{"type":"end_group"},{"type":"begin_group","name":"accesos","label":["Condiciones actuales y accesibilidad"],"appearance":"field-list"},{"type":"select_one","name":"q04_problema","label":["3. ¿Cuál es el principal problema que le genera actualmente el estado de la vía sin pavimentar?"],"required":"yes","select_from_list_name":"problema"},{"type":"text","name":"q04_otro","label":["Otro"],"relevant":"${q04_problema} = 'otro'"},{"type":"select_one","name":"q05_apoyo","label":["4. ¿En esta vivienda residen personas con discapacidad, movilidad reducida, adultos mayores o pacientes que requieran atención médica domiciliaria constante?"],"select_from_list_name":"no_si"},{"type":"text","name":"q05_especifique","label":["Especifique para coordinar accesos peatonales"],"relevant":"${q05_apoyo} = 'si'"},{"type":"select_one","name":"q06_garaje","label":["5. ¿Cuenta con garaje o parqueadero en el predio que se vea afectado temporalmente por el cierre de la vía?"],"select_from_list_name":"si_no"},{"type":"text","name":"q06_tipo_vehiculo","label":["Tipo de vehículo"],"relevant":"${q06_garaje} = 'si'"},{"type":"end_group"},{"type":"begin_group","name":"redes","label":["Servicios públicos y redes domiciliarias"],"appearance":"field-list"},{"type":"select_one","name":"q07_conexiones","label":["6. ¿Presenta actualmente algún problema con sus conexiones de acueducto o alcantarillado (fugas, rebosamientos, acometidas en mal estado)?"],"select_from_list_name":"no_si"},{"type":"text","name":"q07_descripcion","label":["Describa brevemente"],"relevant":"${q07_conexiones} = 'si'"},{"type":"end_group"},{"type":"begin_group","name":"poblacion","label":["7. POBLACIÓN BENEFICIARIA DEL PROYECTO"],"appearance":"field-list"},{"type":"integer","name":"cantidad_m_1","label":["0-5 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_1","label":["0-5 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_m_2","label":["6-11 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_2","label":["6-11 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_m_3","label":["12-18 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_3","label":["12-18 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_m_4","label":["19-26 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_4","label":["19-26 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_m_5","label":["27-59 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_5","label":["27-59 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_m_6","label":["Mayor de 60 años · Masculino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"integer","name":"cantidad_f_6","label":["Mayor de 60 años · Femenino"],"constraint":". >= 0","constraint_message":["Use cantidades de cero en adelante."]},{"type":"calculate","name":"total_masculino","calculation":"coalesce(${cantidad_m_1}, 0) + coalesce(${cantidad_m_2}, 0) + coalesce(${cantidad_m_3}, 0) + coalesce(${cantidad_m_4}, 0) + coalesce(${cantidad_m_5}, 0) + coalesce(${cantidad_m_6}, 0)"},{"type":"calculate","name":"total_femenino","calculation":"coalesce(${cantidad_f_1}, 0) + coalesce(${cantidad_f_2}, 0) + coalesce(${cantidad_f_3}, 0) + coalesce(${cantidad_f_4}, 0) + coalesce(${cantidad_f_5}, 0) + coalesce(${cantidad_f_6}, 0)"},{"type":"calculate","name":"total_poblacion","calculation":"${total_masculino} + ${total_femenino}"},{"type":"end_group"},{"type":"begin_group","name":"cierre","appearance":"field-list"},{"type":"text","name":"q10_entidad_texto","label":["8. ¿Sabe usted qué entidad pública gestionó el proyecto de pavimentación de esta calle?"],"appearance":"multiline"},{"type":"calculate","name":"q10_con_dato","calculation":"if(string-length(normalize-space(${q10_entidad_texto})) > 0, 'si', 'no')"},{"type":"text","name":"q11_profesional_texto","label":["9. ¿Sabe usted quién fue el profesional encargado de formular y elaborar el proyecto de pavimentación?"],"appearance":"multiline"},{"type":"calculate","name":"q11_con_dato","calculation":"if(string-length(normalize-space(${q11_profesional_texto})) > 0, 'si', 'no')"},{"type":"note","name":"expectativas","label":["Expectativas y observaciones"]},{"type":"select_one","name":"q12_expectativa","label":["10. ¿Cuál es su principal expectativa frente a esta obra de pavimentación?"],"required":"yes","select_from_list_name":"expectativa"},{"type":"text","name":"q12_otra","label":["Otro"],"relevant":"${q12_expectativa} = 'otra'"},{"type":"text","name":"q13_observaciones","label":["11. ¿Qué inquietud, sugerencia o recomendación tiene antes de que inicien los trabajos?"],"appearance":"multiline"},{"type":"calculate","name":"q13_con_dato","calculation":"if(string-length(normalize-space(${q13_observaciones})) > 0, 'si', 'no')"},{"type":"image","name":"firma_encuestado","label":["Firma del encuestado(a)"],"appearance":"signature"},{"type":"end_group"}],"choices":[{"list_name":"permiso","name":"si","label":["Activar la ubicación con autorización de la persona"]},{"list_name":"ocupacion","name":"propia","label":["Propietario(a)"]},{"list_name":"ocupacion","name":"arriendo","label":["Arrendatario(a)"]},{"list_name":"ocupacion","name":"comerciante","label":["Comerciante"]},{"list_name":"ocupacion","name":"otra","label":["Otro"]},{"list_name":"no_si","name":"no","label":["No"]},{"list_name":"no_si","name":"si","label":["Sí"]},{"list_name":"si_no","name":"si","label":["Sí"]},{"list_name":"si_no","name":"no","label":["No"]},{"list_name":"medios","name":"reunion","label":["Reunión de socialización"]},{"list_name":"medios","name":"jac","label":["Junta de Acción Comunal (JAC)"]},{"list_name":"medios","name":"impreso","label":["Volantes / Carteleras"]},{"list_name":"medios","name":"vecinos","label":["Vecinos"]},{"list_name":"medios","name":"no_enterado","label":["No estaba enterado(a)"]},{"list_name":"problema","name":"polvo","label":["Polvo / Afectaciones respiratorias"]},{"list_name":"problema","name":"barro","label":["Barro e inundaciones en época de lluvia"]},{"list_name":"problema","name":"vehiculo","label":["Dificultad para ingreso de vehículos/ambulancias"]},{"list_name":"problema","name":"inseguridad","label":["Inseguridad o acumulación de basuras"]},{"list_name":"problema","name":"otro","label":["Otro"]},{"list_name":"expectativa","name":"movilidad","label":["Mejorar la movilidad y el acceso al barrio"]},{"list_name":"expectativa","name":"valorizacion","label":["Valorización de las viviendas"]},{"list_name":"expectativa","name":"entorno","label":["Mejorar la salud y el entorno ambiental"]},{"list_name":"expectativa","name":"otra","label":["Otro"]}],"settings":{"form_title":"Encuesta previa a la pavimentación · Astrea, Cesar","form_id":"astrea_previa_pavimentacion","version":"2026122803","style":"pages","instance_name":"'Pavimentación · Astrea'"}};

const uid='aFhqN6WcDExvB3o9stnUH9';
const link='https://ee.kobotoolbox.org/x/Wd3cefpC';
const path='/api/v2/assets/'+uid+'/';
const env=process.env;
let step='inicio';
const log=(...x:unknown[])=>console.info('GPSV4',...x);
const guard=(ok:unknown,tag:string)=>{if(!ok){step=tag;throw Error(tag);}};
const name=(r:any)=>r.name||r.$autoname||'';
const value=(v:any):string=>Array.isArray(v)&&v.length===1?value(v[0]):String(v??'').trim();
function update(source:any){
 const content=structuredClone(source);
 const rows=content.survey;
 const r=rows.find((q:any)=>name(q)==='ubicacion_gps');
 const z=rows.find((q:any)=>name(q)==='zona_gps');
 guard(hasPrintedLayout(source)&&rows.length===desired.survey.length-2&&value(r.appearance)==='hide-input'
  &&value(r.label)==='Ubicación del predio'&&value(z.calculation).includes('number(${precision_metros}) > 0')
  &&(!content.translations||content.translations.length<=1),'revisar-origen');
 const settings=Array.isArray(content.settings)?content.settings[0]:content.settings;
 guard(!!settings,'configuracion');
 settings.version=desired.settings.version;
 const wanted=(id:string)=>desired.survey.find((q:any)=>q.name===id);
 delete r.appearance;
 Object.assign(r,wanted('ubicacion_gps'));
 z.calculation=wanted('zona_gps').calculation;
 rows.splice(rows.indexOf(z)+1,0,wanted('ubicacion_capturada'),wanted('lectura_precision'));
 verify(content);
 return content;
}
function verify(content:any){
 guard(hasPrintedLayout(content)&&!content.survey.some((r:any)=>/tramo/i.test(name(r)+' '+value(r.label)+' '+value(r.hint))),'revisar-tramo');
 guard(!content.survey.some((r:any)=>name(r)==='ubicacion_gps'&&value(r.appearance).includes('hide-input')),'entrada-visible');
 for(const part of ['survey','choices']){
   const rows=content[part];
   guard(rows.length===desired[part].length,'filas-'+part+'-'+rows.length);
   desired[part].forEach((item:any,i:number)=>{
     const row=part==='survey'?rows[i]:rows.find((r:any)=>r.list_name===item.list_name&&name(r)===item.name);
     guard(row,'fila-'+part+'-'+i);
     for(const [k,v] of Object.entries(item)){
       if(k==='required'&&['true','1','yes'].includes(value(row[k])))continue;
       const eq=k==='type'?value(v).replace(' ','_')===value(row[k]).replace(' ','_'):value(v)===value(k==='name'?name(row):row[k]);
       guard(eq,'cotejo-'+part+'-'+i+'-'+k);
     }
     if(part==='survey'&&!item.required)guard(!['true','1','yes'].includes(value(row.required)),'obligatoriedad-'+i);
   });
 }
}
async function run(){
 const cfg=koboConfig();
 if(!cfg||cfg.tenants.size!==1||cfg.server!=='https://kf.kobotoolbox.org')throw Error();
 const get=async()=>await koboRequest(cfg,path) as any;
 const patch=async(url:string,body:any)=>koboRequest(cfg,url,{method:'PATCH',body:JSON.stringify(body)},{retry:false});
 const anonymous=cfg.server+'/api/v2/users/AnonymousUser/';
 const grant=cfg.server+'/api/v2/permissions/add_submissions/';
 const perms=(a:any)=>a.permissions.map((p:any)=>p.user+' '+p.permission).sort();
 step='titular';const me=(await koboRequest(cfg,'/me/')) as any;
 const check=(a:any)=>{
  guard(me.username&&a.owner__username===me.username&&a.uid===uid&&isPavingName(a.name)&&hasPavingSchema(a),'identidad');
  guard(a.deployment__active&&a.version_id&&a.deployment__links?.offline_url===link,'enlace');
  guard(Array.isArray(a.permissions)&&!a.data_sharing?.enabled&&same(a.permissions.filter((p:any)=>p.user===anonymous).map((p:any)=>p.permission),[grant]),'privacidad');
  guard(a.content.survey.some((r:any)=>name(r)==='ubicacion_gps'&&r.type==='geopoint'&&String(r.relevant).includes('autoriza_gps')),'gps');
 };
 step='consulta';let a=await get();check(a);
 const initial=perms(a),count=Number(a.deployment__submission_count);
 log('origen',a.version_id===a.deployed_version_id,'vigente',hasPrintedLayout(a.content),'envios',count);
 if(!a.content.survey.some((r:any)=>name(r)==='ubicacion_capturada')){
   guard(a.deployed_version_id===a.version_id,'borrador-previo');
   const edited=update(a.content);
   const before=await get();check(before);
   guard(before.version_id===a.version_id&&before.deployed_version_id===a.version_id&&same(a.content,before.content),'cambio-concurrente');
   step='actualizar';
   await patch(path,{content:edited});
   step='consultar-borrador';a=await get();check(a);
   guard(a.version_id!==before.version_id&&a.deployed_version_id===before.deployed_version_id,'version');
   log('guardado');
 }
 verify(a.content);guard(same(perms(a),initial),'permisos-diferentes');
 if(a.version_id!==a.deployed_version_id){
   const next=await get();check(next);
   guard(a.version_id===next.version_id&&next.deployed_version_id===a.deployed_version_id&&same(next.content,a.content),'cambio-borrador');
   step='publicacion';
   await patch(path+'deployment/',{version_id:a.version_id,active:true});
 }
 step='verificar';const final=await get();check(final);
 guard(same(perms(final),initial),'verificar-permisos');
 guard(final.version_id===final.deployed_version_id&&final.version_id===a.version_id&&Number(final.deployment__submission_count)>=count,'cambio-final');
 verify(final.content);log('publicado','preguntas',11,'envios',final.deployment__submission_count,'permisos-intactos');
 step='tablero';const [tenant]=[...cfg.tenants]; const report=await readPaving(cfg,tenant);
 guard(report.collectUrl===link&&report.deployed&&!report.draft&&report.gps,'tablero-version');
 log('tablero-conectado',report.summary.received,'validos',report.summary.households,'mapeados',report.summary.coverage.reduce((sum,z)=>sum+z.count,0),'gps',report.summary.withGps);
 log('enlace-en-linea',Object.values(final.deployment__links).includes('https://ee.kobotoolbox.org/Wd3cefpC'));
 if(report.summary.received>0){
   // Diagnóstico de cantidades. Proyectar solo el identificador necesario para obtener el total. No imprimir filas.
   const countOnly=async(query:Record<string,unknown>)=>{
    const res=await koboRequest(cfg,path+'data/?format=json&limit=1&fields='+encodeURIComponent('["_id"]')+'&query='+encodeURIComponent(JSON.stringify(query)),{},{retry:false}) as any;
    return Number.isSafeInteger(res?.count)?res.count:null;
   };
   try{
    const permission={'visita/autoriza_gps':'si','visita/formato_impreso':'papel11'};
    const allowed=await countOnly(permission);
    const filled=await countOnly({...permission,'visita/ubicacion_gps':{$exists:true,$nin:['',null]}});
    log('autorizadas',allowed,'con-campo-gps',filled);
   }catch{log('consulta-adicional-no-disponible');}
 }

 step='aviso';const hooks=await koboRequest(cfg,path+'hooks/?format=json&limit=100') as any;
 log('aviso-activo',hooks.results?.some((r:any)=>r.active&&r.endpoint==='https://astrea-suite-electoral.vercel.app/api/kobo/pavimentacion/aviso'&&same(r.subset_fields.slice().sort(),['_id','_uuid'])));
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T03:00:00Z')){
 await run().catch(e=>{log('revisar',step,e instanceof KoboError?e.message.slice(0,100):'verificacion');process.exitCode=1;});
}
