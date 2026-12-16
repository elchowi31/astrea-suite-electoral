import React,{useEffect,useRef,useState} from 'react';
import {captureRewardLocation,type RewardDelivery,type RewardLocation} from '../../src/lib/rewardDelivery';

type Address={countryCode:'CO';department:string;municipality:string;line1:string;neighborhood:string;instructions:string};
const emptyAddress:Address={countryCode:'CO',department:'',municipality:'',line1:'',neighborhood:'',instructions:''};
const labels={department:'Departamento',municipality:'Municipio',line1:'Dirección o descripción de la vivienda',neighborhood:'Barrio o vereda',instructions:'Indicaciones de entrega'} as const;

/** Builds the delivery block: a confirmed location from the button, a written address, or both. */
export function buildRewardDelivery(input:{acceptedAt:string;policyVersion:string;address:Address;location?:Omit<RewardLocation,'confirmedForDelivery'>;confirmed:boolean}):RewardDelivery|undefined{
 const {acceptedAt,policyVersion,address,location,confirmed}=input;
 if(!acceptedAt)return undefined;
 const addressComplete=!!(address.line1.trim()&&address.department.trim()&&address.municipality.trim()),useLocation=!!location&&confirmed;
 if(!addressComplete&&!useLocation)return undefined;
 const scopes:('address'|'location')[]=[...(addressComplete?['address' as const]:[]),...(useLocation?['location' as const]:[])];
 return {
  ...(addressComplete?{address:{countryCode:'CO',department:address.department.trim(),municipality:address.municipality.trim(),line1:address.line1.trim(),...(address.neighborhood.trim()?{neighborhood:address.neighborhood.trim()}:{}),...(address.instructions.trim()?{instructions:address.instructions.trim()}:{})}}:{}),
  consent:{accepted:true,purpose:'reward_delivery',policyVersion,acceptedAt,scopes},
  ...(useLocation&&location?{location:{...location,confirmedForDelivery:true}}:{}),
 };
}

/** Place inside the participant registration <form>. Call the webhook from your server only. */
export function RewardDeliveryFields({onChange,policyVersion}:{onChange:(value:RewardDelivery|undefined)=>void;policyVersion:string}){
 const [address,setAddress]=useState<Address>(emptyAddress),[acceptedAt,setAcceptedAt]=useState(''),[showAddress,setShowAddress]=useState(false);
 const [location,setLocation]=useState<Omit<RewardLocation,'confirmedForDelivery'>>(),[confirmed,setConfirmed]=useState(false),[busy,setBusy]=useState(false),[message,setMessage]=useState('');
 const generation=useRef(0),callback=useRef(onChange);callback.current=onChange;
 useEffect(()=>()=>{generation.current++;},[]);
 useEffect(()=>{callback.current(buildRewardDelivery({acceptedAt,policyVersion,address,location,confirmed}));},[address,acceptedAt,location,confirmed,policyVersion]);
 const discardLocation=()=>{generation.current++;setLocation(undefined);setConfirmed(false);setBusy(false);setMessage('');};
 const capture=async()=>{
  const request=++generation.current;setBusy(true);setMessage('');setConfirmed(false);setLocation(undefined);
  try{const next=await captureRewardLocation({consented:!!acceptedAt});if(request===generation.current){setLocation(next);setMessage(`Ubicación obtenida. Precisión aproximada: ${Math.round(next.accuracyMeters)} m.`);}}
  catch(error){if(request===generation.current){setMessage((error as Error).message);setShowAddress(true);}}
  finally{if(request===generation.current)setBusy(false);}
 };
 const addressRequired=!(location&&confirmed);
 return <fieldset className="reward-delivery" style={{minWidth:0,border:'1px solid #64748b',borderRadius:12,padding:16}}>
  <legend>Lugar para entregar el regalo (opcional)</legend>
  <label style={{display:'flex',gap:8,padding:'12px 0'}}><input type="checkbox" checked={!!acceptedAt} onChange={event=>{discardLocation();setAcceptedAt(event.target.checked?new Date().toISOString():'');}}/>Autorizo que SorteApp comparta con Astrea Suite la ubicación o la dirección que indique aquí, junto con mis datos de contacto, para gestionar la entrega de este sorteo gratuito. No autoriza uso electoral ni publicidad. Política: {policyVersion}.</label>
  {acceptedAt&&<>
   <p style={{fontSize:13}}>Si está en el lugar donde quiere recibir el regalo, pulse el botón y permita la ubicación en el navegador. No tiene que escribir la dirección.</p>
   <button type="button" disabled={busy} onClick={capture} style={{minHeight:48,width:'100%',padding:'12px 16px',borderRadius:10,fontWeight:700,cursor:'pointer'}}>{busy?'Obteniendo ubicación…':location?'Volver a tomar mi ubicación':'📍 Usar mi ubicación'}</button>
   <p role="status" aria-live="polite">{message}</p>
   {location&&<><label style={{display:'flex',gap:8,padding:'12px 0'}}><input type="checkbox" checked={confirmed} onChange={event=>setConfirmed(event.target.checked)}/>Confirmo que estoy en el lugar donde quiero recibir el regalo. {location.accuracyMeters>100?'La precisión es baja; agregue indicaciones abajo.':''}</label><button type="button" onClick={discardLocation} style={{minHeight:44}}>Quitar ubicación</button></>}
   <p style={{marginTop:12}}><button type="button" aria-expanded={showAddress} onClick={()=>setShowAddress(value=>!value)} style={{minHeight:44,background:'transparent',border:0,textDecoration:'underline',color:'inherit',cursor:'pointer'}}>{showAddress?'Ocultar dirección escrita':addressRequired?'Prefiero escribir la dirección':'Agregar dirección o indicaciones (opcional)'}</button></p>
   {showAddress&&<div style={{display:'grid',gridTemplateColumns:'repeat(auto-fit,minmax(min(100%,15rem),1fr))',gap:12}}>
    {(['department','municipality','line1','neighborhood','instructions'] as const).map(key=><label key={key} style={{display:'grid',gap:4}}>{labels[key]}{addressRequired&&['department','municipality','line1'].includes(key)?'':' (opcional)'}<input required={addressRequired&&['department','municipality','line1'].includes(key)} maxLength={key==='instructions'?500:key==='line1'?250:key==='neighborhood'?150:100} autoComplete={key==='line1'?'street-address':key==='department'?'address-level1':key==='municipality'?'address-level2':'off'} value={address[key]} onChange={event=>setAddress({...address,[key]:event.target.value})} style={{minWidth:0,minHeight:44,padding:8,borderRadius:8,border:'1px solid #64748b',color:'inherit',background:'transparent'}}/></label>)}
   </div>}
   <p style={{fontSize:12}}>Puede retirar su participación y solicitar eliminar estos datos mediante los canales de la política de privacidad.</p>
  </>}
 </fieldset>;
}
