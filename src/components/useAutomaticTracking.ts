import {useEffect,useRef,useState} from 'react';
import type {UserProfile} from '../types';
import {auth} from '../lib/firebase';
import {canShareTrip,gpsPermission,prepareNativeTracking,readSeed,requestGps,updateSeed} from '../lib/deviceSeed';
import {localDataEnabled,queueAutomaticRoute,queueLocation,type QueuedLocation} from '../lib/deviceStorage';
import {automaticRoute,emptyMovement,observeMovement} from '../lib/movementTracking';
import {watchFixes,type Fix,type FixWatcher} from '../lib/nativeTracking';
import type {AssignedRoute} from '../lib/routeTracking';

interface Props {
  user: UserProfile; tenantId: string; deviceId: string; native: boolean; manualActive: boolean;
  flush(): Promise<void>;
  live(route: AssignedRoute, fix: Fix, sample: QueuedLocation, motion: 'moving'|'stationary', observedAt: number): Promise<boolean>;
  register(extra: {activeRouteId?: string;gps?:'granted'}): void;
}

/** El primer GPS fiable inicia la presencia. Solo el movimiento confirmado alimenta el trazado. */
export function useAutomaticTracking(props:Props) {
  const {user,tenantId,deviceId,native,manualActive}=props;
  const uid=user.uid;
  const eligible=user.active===true&&user.accessVersion===2&&user.tenantId===tenantId;
  const owns=()=>canShareTrip(readSeed(),uid,tenantId,deviceId);
  const current=useRef(props);current.current=props;
  const signedIn=()=>auth.currentUser?.uid===uid&&current.current.user.uid===uid&&current.current.tenantId===tenantId&&current.current.deviceId===deviceId;
  const [requested,setRequested]=useState(owns);
  const enabled=requested&&eligible&&owns();
  const [attempt,setAttempt]=useState(0);
  const [ready,setReady]=useState(false),[moving,setMoving]=useState(false);
  const [route,setRoute]=useState<AssignedRoute>();
  const [lastFixAt,setLastFixAt]=useState(''),[confirmedAt,setConfirmedAt]=useState('');
  const [accuracy,setAccuracy]=useState<number>(),[message,setMessage]=useState('');
  const watcher=useRef<FixWatcher|undefined>(undefined),movement=useRef(emptyMovement()),active=useRef<AssignedRoute|undefined>(undefined);
  const generation=useRef(0),lastLive=useRef(0),lastSave=useRef(0);
  const save=()=>updateSeed({automaticSession:{userId:uid,tenantId,movement:movement.current,route:active.current}});
  const sample=(item:AssignedRoute,fix:Fix):QueuedLocation=>({id:tenantId+'--gps-'+crypto.randomUUID(),tenantId,userId:uid,routeId:item.id,
    latitude:fix.latitude,longitude:fix.longitude,accuracy:fix.accuracy,capturedAt:new Date(fix.timestamp).toISOString(),capturedAtMillis:Math.round(fix.timestamp)});
  const stopWatcher=()=>{
    generation.current++;
    watcher.current?.stop();watcher.current=undefined;
    setReady(false);setMoving(false);
  };
  const pause=async()=>{
    stopWatcher();
    const item=active.current;
    active.current=undefined;lastLive.current=0;lastSave.current=0;movement.current=emptyMovement();
    setRequested(false);setLastFixAt('');setConfirmedAt('');setAccuracy(undefined);
    if(owns())updateSeed({automaticPaused:true,trackingOwner:undefined,automaticSession:undefined});
    setMessage('Seguimiento detenido.');setRoute(undefined);
    if(!signedIn())return;
    current.current.register({activeRouteId:''});
    if(item){
      const end=Math.max(Date.now(),item.startedAtMillis||0);
      await queueAutomaticRoute(item,end);
      if(!signedIn())return;
      setRoute({...item,status:'Finalizado',finishedAtMillis:end,finishedAt:new Date(end).toISOString()});
    }
    void current.current.flush();
  };
  useEffect(()=>{
    setRequested(owns());
    setLastFixAt('');setConfirmedAt('');setAccuracy(undefined);setMessage('');
    setReady(false);setMoving(false);setRoute(undefined);
    active.current=undefined;movement.current=emptyMovement();lastLive.current=0;lastSave.current=0;
    return ()=>{generation.current++;};
  },[uid,tenantId,deviceId]);
  useEffect(()=>{
    if(!enabled||manualActive||!localDataEnabled()||!signedIn())return;
    const token=++generation.current;
    const allowed=()=>generation.current===token&&signedIn()&&owns()&&localDataEnabled();
    const session=readSeed()?.automaticSession;
    const previous=session?.route;
    if(previous&&previous.userId===uid&&previous.tenantId===tenantId&&previous.deviceId===deviceId&&previous.status==='En curso'
      &&previous.kind==='automatic'&&previous.id.startsWith(tenantId+'--vivo-')){
      active.current=previous;setRoute(previous);
      movement.current=session.movement||emptyMovement();
    }
    let busy=false;
    const receive=async(fix:Fix)=>{
      if(busy||!allowed())return;
      busy=true;
      try{
        const result=observeMovement(movement.current,fix);
        if(!result.accepted){
          if(!active.current&&fix.accuracy>35)setMessage('Señal GPS débil. Espere una lectura con precisión de 35 m o mejor.');
          return;
        }
        setReady(true);
        const first=!active.current;
        if(first){
          const item=automaticRoute(tenantId,uid,user.displayName,deviceId,tenantId+'--vivo-'+crypto.randomUUID(),fix);
          item.name='En vivo · '+new Date(fix.timestamp).toLocaleString('es-CO');
          item.instructions='Sesión voluntaria. El trazado conserva solo desplazamientos confirmados.';
          item.route.name='Recorrido compartido';
          await queueAutomaticRoute(item);
          if(!allowed()){
            await queueAutomaticRoute(item,Math.max(fix.timestamp,Date.now()));
            return;
          }
          active.current=item;setRoute(item);
          current.current.register({activeRouteId:item.id,gps:'granted'});
        }
        const item=active.current!;
        const fixes=result.started??(result.sample?[result.sample]:[]);
        movement.current=result.state;
        const inMotion=result.state.moving&&fix.timestamp-result.state.lastMovementAt<30_000;
        setMoving(inMotion);
        if(first||fixes.length||result.stoppedAt||fix.timestamp-lastSave.current>=10_000){
          save();lastSave.current=fix.timestamp;
        }
        for(const point of fixes){
          if(!allowed())return;
          await queueLocation(sample(item,point));
        }
        if(!allowed())return;
        if(first||fixes.length||result.stoppedAt||fix.timestamp-lastLive.current>=60_000){
          const position=sample(item,fix);
          setLastFixAt(position.capturedAt);setAccuracy(Math.round(fix.accuracy));
          setMessage('GPS recibido. Sincronizando con el mapa…');
          await current.current.flush();
          if(!allowed())return;
          const sent=await current.current.live(item,fix,position,inMotion?'moving':'stationary',fix.timestamp);
          if(!allowed())return;
          if(sent){
            lastLive.current=fix.timestamp;
            setConfirmedAt(position.capturedAt);
            setMessage(inMotion?'Compartiendo el recorrido en vivo.':'Ubicación compartida en reposo.');
          }else{
            // El próximo GPS fresco reintentará el envío. Nunca etiquetar un dato antiguo como vivo.
            lastLive.current=fix.timestamp-50_000;
            setMessage('Envío pendiente. Compruebe la conexión y los permisos de su cuenta.');
          }
        }
      }catch(error){
        if(allowed()){stopWatcher();setMessage('GPS detenido. '+(error as Error).message);}
      }finally{busy=false;}
    };
    void (async()=>{
      const permission=await gpsPermission();
      if(!allowed())return;
      if(permission==='denied'){await pause();return;}
      if(permission!=='granted')throw new Error('Permita la ubicación precisa en los ajustes de Astrea.');
      if(!allowed())return;
      setMessage('Buscando una lectura GPS fiable…');
      const handle=await watchFixes(fix=>{if(allowed())void receive(fix);},error=>{
        if(!allowed())return;
        if(error.kind==='denied'){
          void pause().catch(()=>setMessage('GPS detenido. Hay datos pendientes de sincronización.'));
          setMessage('Permiso de ubicación retirado. Se detuvo el seguimiento.');
        }else setMessage('Active la ubicación del teléfono y espere señal GPS.');
      },{title:'Astrea · recorrido activo',message:'Compartiendo ubicación. Abra Mi dispositivo para detener el seguimiento.'});
      if(!allowed()){handle.stop();return;}
      watcher.current=handle;setReady(true);
    })().catch(error=>{if(allowed()){setReady(false);setMessage((error as Error).message);}});
    const checkPermission=()=>{
      if(document.visibilityState==='visible'&&allowed())void gpsPermission().then(permission=>{
        if(permission==='denied'&&allowed())return pause();
      }).catch(()=>{if(allowed())setMessage('Revise el permiso de ubicación del dispositivo.');});
    };
    document.addEventListener('visibilitychange',checkPermission);
    return ()=>{document.removeEventListener('visibilitychange',checkPermission);generation.current++;watcher.current?.stop();watcher.current=undefined;};
  },[native,enabled,attempt,manualActive,uid,tenantId,deviceId]);

  const enable=async()=>{
    if(!signedIn()||!eligible)throw new Error('Verifique que su perfil esté activo en la organización de origen.');
    if(manualActive)throw new Error('Termine el recorrido asignado antes de iniciar otro.');
    if(!localDataEnabled())throw new Error('Pulse «Activar conservación de datos» en Mi dispositivo para guardar los recorridos pendientes.');
    const token=generation.current;
    const result=native?await prepareNativeTracking():await requestGps();
    if(!signedIn()||token!==generation.current||current.current.manualActive)return;
    if(result.state!=='granted')throw new Error('Permita la ubicación precisa en los ajustes de Astrea.');
    const resume=owns();
    updateSeed({trackingConsentAt:new Date().toISOString(),trackingConsentVersion:1,trackingSetupCompleted:true,
      trackingOwner:{version:1,userId:uid,tenantId,deviceId},automaticTracking:true,automaticPaused:false,
      ...(!resume?{automaticSession:undefined}:{})});
    if(!owns())throw new Error('No se pudo guardar su autorización en el dispositivo.');
    setRequested(true);setAttempt(n=>n+1);
  };
  return {enabled,ready:enabled&&ready,moving:enabled&&moving,route:route?.userId===uid&&route.tenantId===tenantId&&route.deviceId===deviceId?route:undefined,lastFixAt,accuracy,confirmedAt,message,pause,enable};
}
