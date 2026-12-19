import React,{useEffect,useLayoutEffect,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {CheckCircle2,Download,FileText,Share2,X} from 'lucide-react';
import {attachFileDelivery,type FileNotice} from '../lib/fileDelivery';

function DownloadDialog({file,onClose}:{file:File;onClose:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  const link=useRef<HTMLAnchorElement>(null);
  const [message,setMessage]=useState('');
  const [sharing,setSharing]=useState(false);
  let canShare=false;
  try{canShare=!!navigator.share&&!!navigator.canShare?.({files:[file]});}catch{/* El enlace sigue disponible. */}
  useLayoutEffect(()=>{
    const panel=dialog.current!,anchor=link.current!;
    const url=URL.createObjectURL(file);
    anchor.href=url;
    panel.showModal();
    return ()=>{panel.close();URL.revokeObjectURL(url);};
  },[file]);

  async function share(){
    setSharing(true);
    try{
      await navigator.share({files:[file],title:file.name});
      onClose();
    }catch(error){
      setMessage((error as Error)?.name==='AbortError'?'Se canceló la selección.':'No se pudo compartir. Pruebe con Descargar archivo.');
    }finally{setSharing(false);}
  }
  return <dialog className="file-delivery" ref={dialog} aria-labelledby="delivery-title" onCancel={onClose}>
    <header><FileText size={22}/><h2 id="delivery-title">Archivo listo</h2>
      <button type="button" aria-label="Cerrar" onClick={onClose}><X size={20}/></button></header>
    <p className="file-label">{file.name}</p>
    <a ref={link} download={file.name} onClick={()=>setMessage('Revise las descargas del navegador. Si no aparece el archivo, abra Astrea en Chrome o Safari e inténtelo de nuevo.')}>
      <Download size={18}/>Descargar archivo
    </a>
    {canShare&&<button type="button" disabled={sharing} onClick={()=>void share()}><Share2 size={18}/>Compartir o guardar</button>}
    {message&&<p role="status">{message}</p>}
  </dialog>;
}

export function FileDelivery(){
  const [notice,setNotice]=useState<FileNotice|null>(null);
  useLayoutEffect(()=>attachFileDelivery(setNotice),[]);
  useEffect(()=>{
    if(notice?.kind!=='success'&&notice?.kind!=='canceled')return;
    const timer=setTimeout(()=>setNotice(null),6000);
    return ()=>clearTimeout(timer);
  },[notice]);

  if(!notice)return null;
  const close=()=>setNotice(null);
  return createPortal(notice.kind==='ready'?<DownloadDialog file={notice.file} onClose={close}/>:
    <div className={'file-notice '+notice.kind} role={notice.kind==='error'?'alert':'status'}>
      {notice.kind==='success'&&<CheckCircle2 size={20} aria-hidden/>}
      <span>{notice.message}</span>
      {notice.kind!=='progress'&&<button type="button" aria-label="Cerrar aviso" onClick={close}><X size={18}/></button>}
    </div>,document.body);
}
