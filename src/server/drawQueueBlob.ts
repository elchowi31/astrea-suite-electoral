import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {BlobPreconditionFailedError,del,get,put} from '@vercel/blob';
import {AgentError} from '../lib/requestAgent.js';
import type {DrawJournal,JournalStore} from './drawQueue.js';

const path='inscripciones/pendientes-v1.bin';
const unavailable=()=>new AgentError('No se pudo verificar la cola de inscripciones. Vuelva a intentarlo.',503);

export function sealJournal(data:DrawJournal,key:Buffer){
  const iv=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,iv);
  cipher.setAAD(Buffer.from(path));
  return Buffer.concat([iv,cipher.update(JSON.stringify(data),'utf8'),cipher.final(),cipher.getAuthTag()]);
}
export function openJournal(data:Buffer,key:Buffer):DrawJournal{
  const cipher=createDecipheriv('aes-256-gcm',key,data.subarray(0,12));
  cipher.setAAD(Buffer.from(path));
  cipher.setAuthTag(data.subarray(-16));
  return JSON.parse(Buffer.concat([cipher.update(data.subarray(12,-16)),cipher.final()]).toString('utf8'));
}

export function privateJournal():JournalStore|undefined{
  const secret=process.env.DRAW_QUEUE_KEY;
  if(!secret)return;
  if(!/^[a-f0-9]{64}$/.test(secret)||!process.env.BLOB_READ_WRITE_TOKEN)throw unavailable();
  const key=Buffer.from(secret,'hex');
  const options=()=>({access:'private' as const,abortSignal:AbortSignal.timeout(9000)});
  return {
    async read(){
      try{
        const data=await get(path,{...options(),useCache:false});
        if(!data)return null;
        if(data.statusCode!==200||!data.blob.etag)throw unavailable();
        const raw=Buffer.from(await new Response(data.stream).arrayBuffer());
        return {version:data.blob.etag,value:openJournal(raw,key)};
      }catch{throw unavailable();}
    },
    async save(value,version){
      try{
        await put(path,sealJournal(value,key),{...options(),addRandomSuffix:false,
          allowOverwrite:!!version,...(version?{ifMatch:version}:{}),contentType:'application/octet-stream'});
        return true;
      }catch(e){
        if(e instanceof BlobPreconditionFailedError)return false;
        throw unavailable();
      }
    },
    async clear(version){
      try{
        await del(path,{ifMatch:version,abortSignal:AbortSignal.timeout(9000)});
        return true;
      }catch(e){
        if(e instanceof BlobPreconditionFailedError)return false;
        throw unavailable();
      }
    },
  };
}
