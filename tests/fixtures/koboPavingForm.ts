// Formulario sintético con la misma forma que una encuesta de Kobo por hogar (grupos anidados,
// escala 1 a 5, selección múltiple, campos personales y cálculos). No contiene datos reales.
import type {KoboContent} from '../../src/lib/surveys';

const sat=['1 — Muy insatisfecho','2 — Insatisfecho','3 — Regular','4 — Satisfecho','5 — Muy satisfecho'];
export const KOBO_PAVING_CONTENT:KoboContent={
  settings:{form_title:'Encuesta de satisfacción — Obra vial de prueba',version:'2026121203'},
  survey:[
    {type:'start',name:'inicio'},{type:'end',name:'fin'},
    {type:'calculate',name:'id_encuesta',calculation:'once(uuid())'},
    {type:'begin_group',name:'seccion_identificacion',label:['Identificación']},
    {type:'begin_group',name:'tramo_sector',label:['Tramo y sector']},
    {type:'text',name:'localidad',label:['Localidad / barrio / sector'],required:true},
    {type:'text',name:'direccion',label:['Dirección'],required:true},
    {type:'integer',name:'numero_hogar_vivienda',label:['Número de hogar'],constraint:'. >= 1'},
    {type:'end_group'},
    {type:'select_multiple',select_from_list_name:'perfil',name:'perfil_encuestado',label:['Perfil'],required:true},
    {type:'geopoint',name:'ubicacion_gps',label:['GPS']},
    {type:'end_group'},
    {type:'begin_group',name:'seccion_satisfaccion',label:['Satisfacción']},
    {type:'select_one satisfaccion',name:'q01_calidad',label:['Calidad de la calle'],required:'true'},
    {type:'select_one satisfaccion',name:'q08_general',label:['Satisfacción general'],required:'true'},
    {type:'text',name:'q01_observaciones',label:['Observaciones']},
    {type:'end_group'},
    {type:'begin_group',name:'seccion_poblacion',label:['Población']},
    {type:'calculate',name:'alcance_conteo',calculation:"'hogar'"},
    {type:'integer',name:'total_hogar_declarado',label:['Total de personas'],required:true},
    {type:'select_multiple grupos_edad',name:'grupos_edad_presentes',label:['Grupos presentes'],appearance:'minimal'},
    {type:'begin_group',name:'grupo_edad_1',label:['0 a 5 años'],relevant:"selected(${grupos_edad_presentes}, 'edad_1')"},
    {type:'integer',name:'cantidad_m_1',label:['Hombres'],relevant:"selected(${grupos_edad_presentes}, 'edad_1')"},
    {type:'integer',name:'cantidad_f_1',label:['Mujeres'],relevant:"selected(${grupos_edad_presentes}, 'edad_1')"},
    {type:'end_group'},
    {type:'begin_group',name:'grupo_edad_6',label:['60 años o más']},
    {type:'integer',name:'cantidad_m_6',label:['Hombres'],relevant:"selected(${grupos_edad_presentes}, 'edad_6')"},
    {type:'integer',name:'cantidad_f_6',label:['Mujeres'],relevant:"selected(${grupos_edad_presentes}, 'edad_6')"},
    {type:'end_group'},
    {type:'calculate',name:'total_poblacion',calculation:'${cantidad_m_1}+${cantidad_f_1}+${cantidad_m_6}+${cantidad_f_6}'},
    {type:'end_group'},
    {type:'begin_group',name:'seccion_cierre',label:['Cierre']},
    {type:'text',name:'nombre_encuestado',label:['Nombre']},
    {type:'text',name:'telefono_encuestado',label:['Teléfono']},
    {type:'image',name:'firma_encuestado',label:['Firma'],appearance:'signature'},
    {type:'select_one si_no',name:'q14_continuidad',label:['¿Continuar este tipo de obras?'],required:true},
    {type:'end_group'},
  ],
  choices:[
    ...sat.map((label,i)=>({list_name:'satisfaccion',name:String(i+1),label:[label]})),
    {list_name:'perfil',name:'residente',label:['Residente']},{list_name:'perfil',name:'comerciante',label:['Comerciante']},
    {list_name:'grupos_edad',name:'edad_1',label:['0 a 5 años']},{list_name:'grupos_edad',name:'edad_6',label:['60 años o más']},
    {list_name:'si_no',name:'si',label:['Sí']},{list_name:'si_no',name:'no',label:['No']},
  ],
};

/** Envío sintético con las rutas de grupo que entrega la API de Kobo. */
export function koboSubmission(id:number,overrides:Record<string,unknown>={}){
  return {
    _id:id,_submission_time:'2026-12-01T15:00:00',
    'seccion_identificacion/tramo_sector/localidad':'Barrio Ficticio',
    'seccion_identificacion/tramo_sector/direccion':'Calle 1 # 2-3',
    'seccion_identificacion/tramo_sector/numero_hogar_vivienda':'1',
    'seccion_identificacion/perfil_encuestado':'residente comerciante',
    'seccion_identificacion/ubicacion_gps':'10.0201234 -73.9876543 20 5',
    'seccion_satisfaccion/q01_calidad':'5','seccion_satisfaccion/q08_general':'4',
    'seccion_poblacion/total_hogar_declarado':'3',
    'seccion_poblacion/grupos_edad_presentes':'edad_1 edad_6',
    'seccion_poblacion/grupo_edad_1/cantidad_m_1':'1','seccion_poblacion/grupo_edad_1/cantidad_f_1':'1',
    'seccion_poblacion/grupo_edad_6/cantidad_f_6':'1',
    'seccion_poblacion/total_poblacion':'3',
    'seccion_cierre/nombre_encuestado':'Persona Ficticia','seccion_cierre/telefono_encuestado':'3000000000',
    'seccion_cierre/firma_encuestado':'firma.png','seccion_cierre/q14_continuidad':'si',
    ...overrides,
  };
}
