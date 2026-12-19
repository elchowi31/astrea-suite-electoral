import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {attachFileDelivery,fileScope,saveFile,writeAndroidFile,DOCX_TYPE,XLSX_TYPE,type AndroidFiles} from '../src/lib/fileDelivery';

function mockFiles(){
  const events:string[]=[];
  const chunks:Buffer[]=[];
  const plugin:AndroidFiles={
    async begin({name,mime,size}){events.push([name,mime,size].join('|'));return {id:'elegido'};},
    async append({id,base64}){assert.equal(id,'elegido');chunks.push(Buffer.from(base64,'base64'));},
    async finish({id}){events.push('finish '+id);},
    async cancel({id}){events.push('cancel '+id);},
  };
  return {plugin,events,chunks};
}

test('Android recibe los bytes completos de cada descarga y el nombre, MIME y tamaño correctos',async()=>{
  for(const [file,type] of [['base.xlsx',XLSX_TYPE],['informe.docx',DOCX_TYPE],['gastos.csv','text/csv;charset=utf-8']]){
    const data=Uint8Array.from({length:2*192*1024+5},(_,i)=>i%256);
    const {plugin,events,chunks}=mockFiles();
    const progress:number[]=[];
    await writeAndroidFile(plugin,file,new Blob([data],{type}),new AbortController().signal,n=>progress.push(n));
    assert.deepEqual(events,[[file,type.split(';')[0],data.length].join('|'),'finish elegido']);
    assert.deepEqual(chunks.map(b=>b.length),[192*1024,192*1024,5]);
    assert.deepEqual(Buffer.concat(chunks),Buffer.from(data));
    assert.equal(progress.at(-1),100);
  }
});

test('La cancelación del selector no escribe y los fallos de escritura o cierre descartan la transferencia',async()=>{
  for(const step of ['begin','append','finish'] as const){
    const {plugin,events,chunks}=mockFiles();
    plugin[step]=async()=>{throw Object.assign(new Error('simulado'),{code:step==='begin'?'CANCELED':'WRITE_FAILED'});};
    await assert.rejects(writeAndroidFile(plugin,'base.xlsx',new Blob(['datos'],{type:XLSX_TYPE}),
      new AbortController().signal,()=>{}),/simulado/);
    if(step==='begin'){assert.deepEqual(events,[]);assert.deepEqual(chunks,[]);}
    else assert.equal(events.at(-1),'cancel elegido');
  }
});

test('Cambiar de ámbito al volver del selector impide entregar el archivo anterior',async()=>{
  const {plugin,events,chunks}=mockFiles();
  const detach=attachFileDelivery(()=>{});
  const signal=fileScope()!;
  const blob=new Blob(['archivo'],{type:DOCX_TYPE});
  const writing=writeAndroidFile(plugin,'equipo.docx',blob,signal,()=>{});
  detach();
  const close=attachFileDelivery(()=>assert.fail('El nuevo usuario no debe recibir el aviso'));
  try{
    await assert.rejects(writing,{name:'AbortError'});
    assert.equal(chunks.length,0);
    assert.equal(events.at(-1),'cancel elegido');
    assert.equal(await saveFile('equipo.docx',blob,signal),false);
  }finally{close();}
});

test('La preparación de Capacitor conserva el plugin y su registro en Android',()=>{
  const read=(root:string,file:string)=>readFileSync(root+'/java/co/proyectosconenergia/astrea/'+file+'.java','utf8').replace(/\r\n/g,'\n');
  for(const file of ['MainActivity','AstreaFilesPlugin']){
    const source=read('resources/android',file);
    assert.equal(read('android/app/src/main',file),source);
    if(file==='MainActivity')assert.match(source,/registerPlugin\(AstreaFilesPlugin\.class\)/);
    else{
      assert.match(source,/ACTION_CREATE_DOCUMENT/);
      assert.ok(source.includes(DOCX_TYPE)&&source.includes(XLSX_TYPE));
    }
  }
});
