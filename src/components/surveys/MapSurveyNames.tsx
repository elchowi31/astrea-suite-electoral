import React,{useEffect,useState} from 'react';
import {followUp} from '../../lib/koboApi';
import {loadSurveyNames,surveyNamePage} from '../../lib/mapSurveyNames';
import type {SurveyMapLayer} from './SurveyMapLayer';

type View = {names:Map<string,string>;loading:boolean;failed:boolean};
type Props = {layer:SurveyMapLayer;ids:readonly string[];children:(view:View)=>React.ReactNode};
const canShow=()=>typeof document!=='undefined' && !document.hidden && navigator.onLine!==false;
const lifetime=5*60*1000;

export function MapSurveyNames({layer,ids,children}:Props){
  const page=surveyNamePage(layer,ids);
  // Solo la identidad de la selección, no la referencia del arreglo, reinicia la consulta.
  const scope=page ? JSON.stringify([page.key,layer.surveyId,layer.filters,layer.locationField]) : '';
  const [snapshot,setSnapshot]=useState<{scope:string;until:number;view:View}>();
  useEffect(()=>{
    if(!scope){setSnapshot(undefined);return;}
    let generation=0, started=false, start=0, expire=0;
    const stop=()=>{
      ++generation;
      started=false;
      window.clearTimeout(start);
      window.clearTimeout(expire);
    };
    const hide=()=>{stop();setSnapshot(undefined);};
    const show=()=>{
      if(started||!canShow())return;
      started=true;
      const token=++generation;
      const until=Date.now()+lifetime;
      setSnapshot({scope,until,view:{names:new Map(),loading:true,failed:false}});
      start=window.setTimeout(()=>{
        if(token!==generation||!canShow())return;
        void loadSurveyNames(page,followUp).then(result=>{
          if(token===generation && canShow() && Date.now()<until){
            setSnapshot({scope,until,view:{...result,loading:false}});
          }
        });
      },0);
      expire=window.setTimeout(hide,lifetime);
    };
    const visibility=()=>canShow()?show():hide();
    show();
    window.addEventListener('offline',hide);
    window.addEventListener('online',show);
    window.addEventListener('pagehide',hide);
    window.addEventListener('pageshow',show);
    document.addEventListener('visibilitychange',visibility);
    return ()=>{
      stop();
      window.removeEventListener('offline',hide);
      window.removeEventListener('online',show);
      window.removeEventListener('pagehide',hide);
      window.removeEventListener('pageshow',show);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[scope]);
  const current=snapshot && snapshot.scope===scope && canShow() && Date.now()<snapshot.until;
  return <>{children(current ? snapshot.view : {names:new Map(),loading:false,failed:false})}</>;
}
