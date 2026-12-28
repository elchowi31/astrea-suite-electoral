import {unzipSync} from 'fflate';
import {printedLayout} from '../server/pavingIdentity.js';
import {LEGACY_FIELDS,PRINTED_FIELDS,PAVING_FIELDS,summarizePaving,type PavingSummary} from '../server/pavingSummary.js';

type Result={asOf:string;gps:boolean;deployed:boolean;local:true;summary:PavingSummary};
const maxBytes=10*1024*1024;
const required=['_id','_submission_time','participa','tipo_registro','fecha','tipo_unidad','id_unidad'];
const multiple=['autoriza_gps','q02_medios','q05_medidas','q06_vehiculo','q07_acueducto_detalle','q07_alcantarillado_detalle','grupos_edad_presentes'];
const leaf=(path:string)=>path.slice(path.lastIndexOf('/')+1);
const allowed=new Set(PAVING_FIELDS.map(leaf));
const paperColumns=new Set(PRINTED_FIELDS.map(leaf));
const legacyColumns=new Set(LEGACY_FIELDS.map(leaf));
const guide='Exporte los datos de la encuesta previa desde Kobo en XLSX o CSV con nombres y valores XML.';
const design='Este archivo es el diseño del formulario. '+guide;
const incompatible='No se reconoció la exportación de la encuesta previa. '+guide;

function normalizeHeader(value:unknown){
  return String(value??'').trim().toLowerCase().replace(/^\uFEFF/,'').replace(/\s*\/\s*/g,'/');
}

function dateCell(value:string,submission:boolean,date1904:boolean){
  // Kobo exporta fechas ISO o números de serie de Excel sin zona horaria.
  if(/^\d{4,6}([.,]\d+)?$/.test(value)){
    const days=Number(value.replace(',','.'));
    const start=date1904?Date.UTC(1904,0,1):Date.UTC(1899,11,30);
    const stamp=new Date(start+Math.round(days*86400000)).toISOString();
    return submission?stamp:stamp.slice(0,10);
  }
  const local=/^(\d{1,2})\/(\d{1,2})\/(\d{4})(.*)$/.exec(value);
  if(local)value=local[3]+'-'+local[2].padStart(2,'0')+'-'+local[1].padStart(2,'0')+local[4];
  if(!submission)return value.replace(/^([0-9-]{10})[T ].*$/,'$1');
  return value.replace(/^(\d{4}-\d\d-\d\d[T ]\d\d:\d\d)$/,'$1:00');
}

function status(value:string){
  const key=value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[ _-]+/g,' ');
  if(/^(?:validation status )?(?:not approved|rejected|no aprobad[oa]|rechazad[oa])$/.test(key))return 'validation_status_not_approved';
  if(!key||/^(?:validation status )?(?:approved|aprob[aá]d[oa]|on hold|en espera|pending|pendiente|not validated|sin validar|no validad[oa])$/.test(key))return '';
  throw new Error('Hay un estado de validación de Kobo que no se reconoce. '+guide);
}

function extract(table:unknown[][],date1904:boolean){
  const [headers=[],...body]=table;
  const paths=headers.map(normalizeHeader);
  if(paths.includes('type')&&paths.includes('name')&&paths.includes('label'))throw new Error(design);
  const columns=new Map<string,number>();
  const split:{name:string;value:string;index:number}[]=[];
  paths.forEach((path,index)=>{
    const name=leaf(path);
    const parent=leaf(path.slice(0,path.lastIndexOf('/')));
    if(path.includes('/')&&multiple.includes(parent)&&/^[a-z0-9_]+$/.test(name)){
      split.push({name:parent,value:name,index});return;
    }
    if(!allowed.has(name))return;
    if(columns.has(name))throw new Error('Hay columnas XML repetidas. '+guide);
    columns.set(name,index);
  });
  const paper=['_id','_submission_time','fecha','formato_impreso','q01_conoce','q04_problema'].every(name=>columns.has(name));
  const legacy=required.every(name=>columns.has(name))&&['q01_conoce','q05_apoyo','q11_profesional','q11_canal','q12_expectativa'].some(name=>columns.has(name));
  if(!paper&&!legacy)return;
  const rows:Record<string,unknown>[]=[];
  for(const cells of body){
    if(!cells.some(value=>String(value??'').trim()))continue;
    const row:Record<string,string>=Object.create(null);
    const marker=columns.has('formato_impreso')?String(cells[columns.get('formato_impreso')!]??'').trim():'';
    if(marker?(!paper||marker!==printedLayout):!legacy)throw new Error(incompatible);
    const permitted=marker?paperColumns:legacyColumns;
    for(const [name,index] of columns){
      if(!permitted.has(name))continue;
      const value=String(cells[index]??'').trim();
      if(name==='fecha'||name==='_submission_time')row[name]=dateCell(value,name==='_submission_time',date1904);
      else if(name==='_validation_status')row[name]=status(value);
      else if(name==='precision_metros')row[name]=value.replace(',','.');
      else row[name]=value;
    }
    for(const {name,value,index} of split){
      if(permitted.has(name)&&!columns.has(name)&&/^(?:1|true|yes|sí|si)$/i.test(String(cells[index]??'').trim()))row[name]=[row[name],value].filter(Boolean).join(' ');
    }
    if((row.participa&&!['si','no'].includes(row.participa))||(row.tipo_registro&&!['campo','piloto'].includes(row.tipo_registro))||
       (row.tipo_unidad&&!['hogar','local'].includes(row.tipo_unidad)))throw new Error(incompatible);
    rows.push(row);
  }
  if(!rows.length)throw new Error('La exportación no tiene envíos.');
  const gps=columns.has('precision_metros')||columns.has('zona_gps')||paths.some(path=>leaf(path)==='ubicacion_gps');
  return {gps,summary:summarizePaving(rows)};
}

/** El archivo se procesa en memoria en el dispositivo. Solo sale el resumen agregado. */
export async function readPavingFile(file:Pick<File,'name'|'size'|'arrayBuffer'>):Promise<Result>{
  if(!/\.(xlsx|csv)$/i.test(file.name))throw new Error(guide);
  if(!file.size||file.size>maxBytes)throw new Error('Seleccione una exportación de hasta 10 MB que contenga envíos.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  if(bytes.length!==file.size)throw new Error('No se pudo leer el archivo completo.');
  const XLSX=await import('xlsx');
  let book:import('xlsx').WorkBook;
  try{
    if(/\.xlsx$/i.test(file.name)){
      let size=0,workbook=false;
      unzipSync(bytes,{filter:entry=>{
        size+=entry.originalSize;
        if(size>40*1024*1024)throw new Error();
        if(entry.name==='xl/workbook.xml')workbook=true;
        return false;
      }});
      if(!workbook)throw new Error();
      book=XLSX.read(bytes,{type:'array',cellDates:false,cellFormula:false,cellHTML:false,cellText:false});
    }else{
      let csv:string;
      try{csv=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}
      catch{csv=new TextDecoder('windows-1252').decode(bytes);}
      if(csv.includes('\0')||/^\s*</.test(csv))throw new Error();
      book=XLSX.read(csv.trimStart(),{type:'string',raw:true,cellFormula:false,cellHTML:false});
    }
  }catch{throw new Error('No se pudo abrir el archivo. Use CSV o XLSX válido de hasta 40 MB descomprimido.');}
  if(['survey','choices','settings'].every(name=>book.SheetNames.some(sheet=>sheet.toLowerCase()===name)))throw new Error(design);
  let found:ReturnType<typeof extract>;
  for(const name of book.SheetNames){
    const sheet=book.Sheets[name];
    const {s,e}=XLSX.utils.decode_range(sheet['!ref']||'A1');
    if(e.r-s.r>10000||e.c-s.c>=512)throw new Error('Máximo 10.000 envíos y 512 columnas por hoja.');
    const table=XLSX.utils.sheet_to_json<unknown[]>(sheet,{header:1,blankrows:false,raw:true});
    const data=extract(table,!!book.Workbook?.WBProps?.date1904);
    if(!data)continue;
    if(found)throw new Error('El archivo contiene varias hojas con entrevistas. Exporte una sola encuesta.');
    found=data;
  }
  if(!found)throw new Error(incompatible);
  return {...found,asOf:new Date().toISOString(),deployed:false,local:true};
}
