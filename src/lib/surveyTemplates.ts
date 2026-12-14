// Plantillas listas para usar. La de pavimentación replica la estructura del formulario de
// satisfacción por hogar usado en Kobo, sin datos de identificación personal (nombre, documento,
// teléfono ni firma), que se recogen en el formulario de campo y no se copian a la plataforma.
import {ratingOptions,type SurveyDefinition,type SurveyQuestion} from './surveys';

const AGE_BANDS=[['edad_1','0 a 5 años'],['edad_2','6 a 11 años'],['edad_3','12 a 18 años'],['edad_4','19 a 26 años'],['edad_5','27 a 59 años'],['edad_6','60 años o más']] as const;
const ASPECTS=[['q01_calidad','Calidad de la calle'],['q02_aguas_lluvias','Manejo de aguas lluvias'],['q03_acceso','Acceso a viviendas y locales'],['q04_informacion','Información previa'],['q05_limpieza','Orden y limpieza'],['q06_seguridad','Seguridad vial'],['q07_trato','Trato del personal'],['q08_general','Satisfacción general']] as const;

const populationQuestions:SurveyQuestion[]=AGE_BANDS.flatMap(([value,label],index)=>(['m','f'] as const).map(sex=>({
  name:`cantidad_${sex}_${index+1}`,label:sex==='m'?'Hombres':'Mujeres',type:'integer' as const,required:true,min:0,
  section:'seccion_poblacion',group:label,showIf:{question:'grupos_edad_presentes',equals:value},
})));

export const PAVING_SATISFACTION_TEMPLATE:SurveyDefinition={
  title:'Satisfacción con obra de pavimentación',
  description:'Encuesta por hogar sobre la obra de pavimentación: satisfacción por aspecto, impacto y población del hogar por edad y sexo.',
  source:'app',
  sections:[
    {id:'seccion_identificacion',title:'Identificación del hogar'},
    {id:'seccion_satisfaccion',title:'Satisfacción con la obra'},
    {id:'seccion_impacto',title:'Impacto'},
    {id:'seccion_poblacion',title:'Población del hogar'},
    {id:'seccion_percepciones',title:'Percepciones'},
    {id:'seccion_cierre',title:'Cierre'},
  ],
  questions:[
    {name:'fecha_aplicacion',label:'Fecha de aplicación',type:'date',required:true,section:'seccion_identificacion'},
    {name:'tramo_vial',label:'Tramo vial',type:'text',required:false,section:'seccion_identificacion'},
    {name:'localidad',label:'Localidad / barrio / sector',type:'text',required:true,section:'seccion_identificacion'},
    {name:'direccion',label:'Dirección',type:'text',required:true,personal:true,help:'Solo se usa para no contar dos veces el mismo hogar; no se guarda.',section:'seccion_identificacion'},
    {name:'numero_hogar_vivienda',label:'Número del hogar en la vivienda',type:'integer',required:true,min:1,section:'seccion_identificacion'},
    {name:'perfil_encuestado',label:'Perfil de la persona encuestada',type:'multiple',required:true,section:'seccion_identificacion',options:[{value:'residente',label:'Residente'},{value:'comerciante',label:'Comerciante'},{value:'peaton_conductor',label:'Peatón / Conductor'}]},
    {name:'ubicacion_gps',label:'Ubicación aproximada',type:'geopoint',required:false,section:'seccion_identificacion',help:'Se guarda redondeada (unos 100 metros).'},
    ...ASPECTS.map(([name,label])=>({name,label,type:'rating' as const,required:true,section:'seccion_satisfaccion',options:ratingOptions()})),
    {name:'q09_impacto',label:'¿La obra mejoró su calidad de vida, movilidad o actividad comercial en el sector?',type:'single',required:true,section:'seccion_impacto',options:[{value:'si_mucho',label:'Sí, mucho'},{value:'si_poco',label:'Sí, un poco'},{value:'sin_cambio',label:'No hubo cambio'},{value:'empeoro',label:'Empeoró'}]},
    {name:'q09_detalle',label:'Detalle del impacto',type:'paragraph',required:false,section:'seccion_impacto'},
    {name:'total_hogar_declarado',label:'Total de personas en el hogar',type:'integer',required:true,min:1,section:'seccion_poblacion'},
    {name:'grupos_edad_presentes',label:'Grupos de edad presentes en el hogar',type:'multiple',required:true,section:'seccion_poblacion',options:AGE_BANDS.map(([value,label])=>({value,label}))},
    ...populationQuestions,
    {name:'q11_gusta',label:'¿Qué es lo que más le gusta de la obra?',type:'paragraph',required:false,section:'seccion_percepciones'},
    {name:'q12_entidad',label:'¿Qué le diría a la entidad contratante?',type:'paragraph',required:false,section:'seccion_percepciones'},
    {name:'q13_profesional',label:'¿Qué le diría al equipo profesional de la obra?',type:'paragraph',required:false,section:'seccion_percepciones'},
    {name:'q14_continuidad',label:'¿Le gustaría que se continúe con este tipo de obras?',type:'single',required:true,section:'seccion_percepciones',options:[{value:'si',label:'Sí'},{value:'no',label:'No'}]},
    {name:'q14_motivo',label:'¿Por qué?',type:'paragraph',required:false,section:'seccion_percepciones'},
    {name:'observaciones_generales',label:'Observaciones generales',type:'paragraph',required:false,section:'seccion_cierre'},
  ],
  dedupeKeys:['localidad','direccion','numero_hogar_vivienda'],
  checks:[{label:'La suma por edades coincide con el total del hogar',equals:'total_hogar_declarado',sumOf:populationQuestions.map(q=>q.name)}],
};

export const BLANK_SURVEY:SurveyDefinition={title:'',description:'',source:'app',sections:[],questions:[{name:'pregunta_1',label:'',type:'single',required:true,options:[{value:'si',label:'Sí'},{value:'no',label:'No'}]}]};

export const SURVEY_TEMPLATES=[
  {id:'blank',label:'Encuesta en blanco',definition:BLANK_SURVEY},
  {id:'pavimentacion',label:'Satisfacción con obra de pavimentación (por hogar)',definition:PAVING_SATISFACTION_TEMPLATE},
];
