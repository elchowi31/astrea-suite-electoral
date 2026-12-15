import React,{useEffect,useState} from 'react';

export function WhatsappQr({value,chat=false}:{value:string;chat?:boolean}){
 const [image,setImage]=useState(''),[error,setError]=useState('');
 const width=chat?192:280;
 useEffect(()=>{
  let active=true;setImage('');setError('');
  void import('qrcode').then(module=>module.toDataURL(value,{width,margin:4,errorCorrectionLevel:'M',color:{dark:'#000000',light:'#ffffff'}}))
   .then(url=>{if(active)setImage(url);})
   .catch(()=>{if(active)setError(chat?'Escriba la frase corta en el otro celular.':'No se pudo dibujar el QR. Puede solicitar un código numérico.');});
  return()=>{active=false;};
 },[value,width,chat]);
 return image?<img src={image} width={width} height={width} alt={chat?'QR para abrir el chat con el mensaje de prueba':'QR para vincular el receptor de WhatsApp'} className={chat?'mx-auto max-w-full rounded-lg':'whatsapp-qr'}/>:<p role={error?'alert':'status'}>{error||'Preparando la imagen del QR…'}</p>;
}
