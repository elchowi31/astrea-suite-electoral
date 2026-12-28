import {useEffect,useRef,useState} from 'react';
import {pavingReport,watchPavingSignal} from '../../lib/koboApi';

export type PavingReport=Awaited<ReturnType<typeof pavingReport>>;
type State={tenantId:string;report:PavingReport|null;loading:boolean;error:string};
const initial=(tenantId:string):State=>({tenantId,report:null,loading:!!tenantId,error:''});
const interval=15000;

// El aviso solo trae un cambio de hora. La lectura de resultados vuelve a validar el acceso.
// Se consulta también con la vista abierta por si se retrasa el aviso o se corrige una visita.
export function usePavingLive(tenantId:string,active:boolean,compareGps=false){
  const key=active?tenantId:'';
  const [state,set]=useState<State>(()=>initial(key));
  const refresh=useRef<(version?:string)=>void>(()=>{});
  useEffect(()=>{
    set(initial(key));
    if(!key)return;
    let live=true,busy=false,pending=false,failures=0,timer=0,notified=false;
    const schedule=(ms:number)=>{
      window.clearTimeout(timer);
      if(live&&!document.hidden)timer=window.setTimeout(()=>read(),ms);
    };
    async function read(version?:string,manual=false){
      if(!live||(!manual&&document.hidden))return;
      if(busy){pending=true;return;}
      window.clearTimeout(timer);
      busy=true;notified=false;
      if(manual)set(prev=>({...prev,loading:true,error:''}));
      try{
        const report=await pavingReport(key,version,compareGps);
        if(!report?.summary||!Number.isFinite(Date.parse(report.asOf)))throw new Error('Kobo no devolvió un resumen válido.');
        if(live)set(previous=>{
          // Conservar el encuadre cuando el marcador de tiempo cambia sin modificar la cobertura.
          const before=previous.tenantId===key?previous.report?.summary.coverage:null;
          const same=before&&JSON.stringify(before)===JSON.stringify(report.summary.coverage);
          return {tenantId:key,report:same?{...report,summary:{...report.summary,coverage:before}}:report,loading:false,error:''};
        });
        failures=0;
      }catch(err){
        if(live)set({tenantId:key,report:null,loading:false,error:err instanceof Error&&err.message?err.message:'No fue posible consultar la encuesta en Kobo.'});
        failures++;
      }finally{
        busy=false;
        if(live)schedule(pending?300:Math.min(60000,interval*2**Math.min(failures,2)));
        pending=false;
      }
    }
    const check=()=>{if(!document.hidden)void read();else window.clearTimeout(timer);};
    refresh.current=version=>{void read(version,true);};
    const stop=watchPavingSignal(key,()=>{
      if(!live||document.hidden||notified)return;
      if(busy){pending=true;return;}
      notified=true;schedule(350);
    });
    queueMicrotask(()=>{if(live)check();});
    window.addEventListener('online',check);
    document.addEventListener('visibilitychange',check);
    return ()=>{
      live=false;refresh.current=()=>{};stop();window.clearTimeout(timer);
      window.removeEventListener('online',check);
      document.removeEventListener('visibilitychange',check);
    };
  },[key,compareGps]);
  return {...(state.tenantId===key?state:initial(key)),refresh:(version?:string)=>refresh.current(version)};
}
