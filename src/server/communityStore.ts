import {decodeFields,encodeFields} from './requestAgent.js';
import {AgentError} from '../lib/requestAgent.js';
import {dailyWriteLimit} from '../lib/whatsappQuota.js';

export class DrawQuotaError extends AgentError {
  constructor(){super('No se pudo guardar. La base agotó su cuota de escrituras. Intente más tarde.',503);}
}
export type Snapshot={data:Record<string,any>;version:string};
export type Change={path:string;value:Record<string,unknown>;version?:string};
export type DrawStorage={
  get:(path:string)=>Promise<Snapshot|null>;
  pool:(path:string,includePhone?:boolean)=>Promise<Snapshot['data'][]>;
  commit:(writes:Change[])=>Promise<boolean>;
};
export function communityStore(project:string,database:string,token:string,request=fetch):DrawStorage {
  const root='projects/'+project+'/databases/'+database+'/documents';
  const base='https://firestore.googleapis.com/v1/'+root;
  const headers={Authorization:'Bearer '+token,'Content-Type':'application/json'};
  async function read(path:string){
    const res=await request(base+'/'+path,{headers,signal:AbortSignal.timeout(10000)});
    if(res.status===404)return null;
    if(!res.ok)throw new AgentError('No se pudo leer el sorteo. Intente nuevamente.',503);
    return res.json();
  }
  return {
    async get(path){
      const doc=await read(path);
      return doc?{data:decodeFields(doc.fields),version:doc.updateTime}:null;
    },
    async pool(path,includePhone=false){
      const entries:Snapshot['data'][]=[];
      const params=new URLSearchParams({pageSize:'500'});
      if(includePhone)params.append('mask.fieldPaths','participant.phone');
      for(const field of ['id','tenantId','drawId','source','status','kind','paid','entryPrice','consent','registeredAt','receivedAt','ticketNumber'])
        params.append('mask.fieldPaths',field);
      do{
        const page=await read(path+'?'+params);
        for(const doc of page?.documents||[]){
          const data=decodeFields(doc.fields);
          if(doc.name===root+'/'+path+'/'+data.id)entries.push(data);
        }
        if(!page?.nextPageToken)break;
        params.set('pageToken',page.nextPageToken);
      }while(true);
      return entries;
    },
    async commit(changes){
      const writes=changes.map(({path,value,version})=>({
        update:{name:root+'/'+path,fields:encodeFields(value)},
        currentDocument:version?{updateTime:version}:{exists:false},
      }));
      const res=await request(base+':commit',{method:'POST',headers,signal:AbortSignal.timeout(13000),body:JSON.stringify({writes})});
      if(res.ok)return true;
      const failure=await res.json().catch(()=>null);
      if([409,412].includes(res.status)||['FAILED_PRECONDITION','ABORTED','ALREADY_EXISTS'].includes(failure?.error?.status))return false;
      if(res.status===429&&dailyWriteLimit(failure?.error?.message))throw new DrawQuotaError();
      throw new AgentError('No se confirmó el guardado. Intente de nuevo.',503);
    },
  };
}
