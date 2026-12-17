import {createCipheriv,createDecipheriv,randomBytes} from 'node:crypto';
import {BlobPreconditionFailedError,del,get,put,head} from '@vercel/blob';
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

// Las lecturas devuelven un ETag HTTP y la API de escritura puede usar el
// valor sin comillas. Solo reintentar si ambas versiones identifican el mismo objeto.
export async function conditionalWrite(version:string|undefined,write:(tag?:string)=>Promise<unknown>,latest:()=>Promise<string>){
  const clean=(v:string)=>v.replace(/^"([^"]+)"$/,'$1');
  try{await write(version);return true;}
  catch(e){
    if(!(e instanceof BlobPreconditionFailedError)||!version)throw e;
    const tag=await latest();
    if(!tag||clean(tag)!==clean(version))return false;
    const retry=tag!==version?tag:clean(version);
    if(retry===version)return false;
    try{await write(retry);return true;}
    catch(next){if(next instanceof BlobPreconditionFailedError)return false;throw next;}
  }
}

export function privateJournal():JournalStore|undefined{
  const secret=process.env.DRAW_QUEUE_KEY;
  if(!secret)return;
  if(!/^[a-f0-9]{64}$/.test(secret)||!process.env.BLOB_READ_WRITE_TOKEN)throw unavailable();
  const key=Buffer.from(secret,'hex');
  const latest=async()=>(await head(path,{abortSignal:AbortSignal.timeout(9000)})).etag;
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
        return await conditionalWrite(version,tag=>put(path,sealJournal(value,key),{...options(),addRandomSuffix:false,
          allowOverwrite:!!tag,...(tag?{ifMatch:tag}:{}),contentType:'application/octet-stream'}),latest);
      }catch(e){
        if(e instanceof BlobPreconditionFailedError)return false;
        throw unavailable();
      }
    },
    async clear(version){
      try{
        return await conditionalWrite(version,tag=>del(path,{ifMatch:tag,abortSignal:AbortSignal.timeout(9000)}),latest);
      }catch(e){
        if(e instanceof BlobPreconditionFailedError)return false;
        throw unavailable();
      }
    },
  };
}
