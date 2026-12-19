import {Capacitor, registerPlugin} from '@capacitor/core';
import {detectPlatform} from '../install/installInfo';

export const DOCX_TYPE='application/vnd.openxmlformats-officedocument.wordprocessingml.document';
export const XLSX_TYPE='application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export type FileNotice =
  | {kind:'ready';file:File}
  | {kind:'progress'|'success'|'error'|'canceled';message:string};

export interface AndroidFiles {
  begin(options:{name:string;mime:string;size:number}):Promise<{id:string}>;
  append(options:{id:string;base64:string}):Promise<void>;
  finish(options:{id:string}):Promise<void>;
  cancel(options:{id:string}):Promise<void>;
}
const files=registerPlugin<AndroidFiles>('AstreaFiles');
const blockSize=192*1024;

// No enviar un libro completo como una sola cadena por el puente de la vista web.
function encodeBlock(bytes:Uint8Array){
  let binary='';
  for(let start=0;start<bytes.length;start+=8192){
    binary+=String.fromCharCode(...bytes.subarray(start,start+8192));
  }
  return btoa(binary);
}

export async function writeAndroidFile(plugin:AndroidFiles,name:string,blob:Blob,signal:AbortSignal,progress:(pct:number)=>void){
  const check=()=>{if(signal.aborted)throw new DOMException('Cancelado','AbortError');};
  check();
  const {id}=await plugin.begin({name,mime:blob.type.split(';')[0],size:blob.size});
  try{
    for(let offset=0;offset<blob.size;offset+=blockSize){
      check();
      const bytes=new Uint8Array(await blob.slice(offset,offset+blockSize).arrayBuffer());
      check();
      await plugin.append({id,base64:encodeBlock(bytes)});
      progress(Math.floor(100*(offset+bytes.length)/blob.size));
    }
    check();
    await plugin.finish({id});
  }catch(error){
    await plugin.cancel({id}).catch(()=>{});
    throw error;
  }
}

type Host={controller:AbortController;show:(notice:FileNotice)=>void;busy:boolean};
let host:Host|undefined;
export function attachFileDelivery(show:Host['show']){
  const current={controller:new AbortController(),show,busy:false};
  host=current;
  return ()=>{
    current.controller.abort();
    if(host===current)host=undefined;
  };
}
// Los procesos que leen datos o cargan módulos de forma asíncrona capturan su ámbito antes de esperar.
export const fileScope=()=>host?.controller.signal;

function browserDownload(name:string,blob:Blob){
  const link=document.createElement('a');
  link.download=name;
  const url=URL.createObjectURL(blob);
  link.href=url;
  document.body.appendChild(link);
  try{link.click();}finally{
    link.remove();
    setTimeout(()=>URL.revokeObjectURL(url),60000);
  }
}

export async function saveFile(name:string,blob:Blob,scope=fileScope()):Promise<boolean>{
  const current=host;
  if(!current||scope!==current.controller.signal||scope.aborted||current.busy)return false;
  const show=(notice:FileNotice)=>{if(!scope.aborted)current.show(notice);};
  if(!blob.size){
    show({kind:'error',message:'El archivo está vacío. Revise la selección y vuelva a intentarlo.'});
    return false;
  }
  current.busy=true;
  try{
    if(Capacitor.getPlatform()==='android'){
      if(!Capacitor.isPluginAvailable('AstreaFiles')){
        show({kind:'error',message:'Actualice Astrea Suite para guardar archivos en Android.'});
        return false;
      }
      show({kind:'progress',message:'Elija una carpeta y pulse Guardar.'});
      await writeAndroidFile(files,name,blob,scope,pct=>show({kind:'progress',message:'Guardando archivo… '+pct+' %'}));
      show({kind:'success',message:'Archivo guardado en la carpeta elegida. '+name});
    }else if(detectPlatform(navigator.userAgent)!=='other'||(navigator.maxTouchPoints>1&&/Macintosh/i.test(navigator.userAgent))){
      // El toque sobre el enlace o Compartir ocurre después de terminar el trabajo asíncrono.
      show({kind:'ready',file:new File([blob],name,{type:blob.type})});
    }else{
      browserDownload(name,blob);
    }
    return true;
  }catch(error){
    if((error as {code?:string})?.code==='CANCELED'){
      show({kind:'canceled',message:'Guardado cancelado.'});
    }else{
      show({kind:'error',message:'No se pudo guardar el archivo. Compruebe el espacio disponible y pruebe en Descargas.'});
    }
    return false;
  }finally{
    current.busy=false;
  }
}
