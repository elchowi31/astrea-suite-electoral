import test from 'node:test';
import assert from 'node:assert/strict';
import {koboConfig,koboRequest,getKoboSubmissions,getKoboForm,deployKoboForm,listKoboForms,KoboError,validAssetUid} from '../src/server/kobo';
import {PAVING_SATISFACTION_TEMPLATE} from '../src/lib/surveyTemplates';
import {KOBO_PAVING_CONTENT,koboSubmission} from './fixtures/koboPavingForm';

const env={KOBO_API_TOKEN:'token-de-prueba',KOBO_TENANT_IDS:'org-a, org-b ,bad/id'};
const config=koboConfig(env)!;
const noSleep=async()=>{};
const reply=(status:number,body:unknown,headers:Record<string,string>={})=>new Response(status===204?null:JSON.stringify(body),{status,headers:{'Content-Type':'application/json',...headers}});

test('the Kobo connection stays off until the server has a token, an allowed server and authorized organizations',()=>{
  assert.equal(koboConfig({}),null);
  assert.equal(koboConfig({KOBO_API_TOKEN:'x'}),null);
  assert.equal(koboConfig({...env,KOBO_SERVER:'https://kobo.example.com'}),null);
  assert.deepEqual([...config.tenants],['org-a','org-b']);
  assert.equal(config.server,'https://kf.kobotoolbox.org');
  assert.equal(koboConfig({...env,KOBO_SERVER:'https://eu.kobotoolbox.org/'})?.server,'https://eu.kobotoolbox.org');
  assert.equal(config.salt.includes('token-de-prueba'),false);
  assert.equal(validAssetUid('aBcDeFgHiJ123'),true);assert.equal(validAssetUid('../x'),false);
});

test('requests send the token only to Kobo, refuse redirects and retry temporary failures',async()=>{
  const seen:{url:string;init?:RequestInit}[]=[];
  let calls=0;
  const fetchImpl=async(url:string,init?:RequestInit)=>{seen.push({url,init});calls++;return calls<3?reply(503,{}):reply(200,{ok:true});};
  assert.deepEqual(await koboRequest(config,'/api/v2/assets/',{},{fetchImpl,sleep:noSleep}),{ok:true});
  assert.equal(calls,3);
  assert.equal(seen[0].url,'https://kf.kobotoolbox.org/api/v2/assets/');
  assert.equal((seen[0].init?.headers as Record<string,string>).Authorization,'Token token-de-prueba');
  assert.equal(seen[0].init?.redirect,'manual');
  await assert.rejects(koboRequest(config,'/api/v2/assets/',{},{fetchImpl:async()=>reply(302,{},{Location:'https://otro.example'}),sleep:noSleep}),/redirigió/);
  await assert.rejects(koboRequest(config,'/api/v2/assets/',{},{fetchImpl:async()=>reply(401,{}),sleep:noSleep}),(e:KoboError)=>e.message.includes('KOBO_API_TOKEN'));
  await assert.rejects(koboRequest(config,'https://evil.example/api',{},{fetchImpl:async()=>reply(200,{}),sleep:noSleep}),/no permitida/);
});

function koboServer(submissions:Record<string,unknown>[]){
  const calls:string[]=[];
  const fetchImpl=async(url:string,init?:RequestInit)=>{
    calls.push(`${init?.method||'GET'} ${url}`);
    const {pathname,searchParams}=new URL(url);
    if(pathname==='/api/v2/assets/'&&init?.method==='POST')return reply(201,{uid:'aNuevoFormulario1'});
    if(pathname.endsWith('/deployment/'))return reply(200,{active:true});
    if(pathname==='/api/v2/assets/')return reply(200,{results:[{uid:'aFormularioPrueba1',name:'Prueba',deployment__submission_count:3,deployment__active:true,date_modified:'2026-12-12'},{uid:'x/../y',name:'malo'}]});
    if(pathname==='/api/v2/assets/aFormularioPrueba1/')return reply(200,{name:'Prueba',content:KOBO_PAVING_CONTENT,deployment__submission_count:submissions.length});
    if(pathname==='/api/v2/assets/aFormularioPrueba1/data/'){
      const start=Number(searchParams.get('start')),limit=Number(searchParams.get('limit'));
      const page=submissions.slice(start,start+limit);
      return reply(200,{count:submissions.length,next:start+limit<submissions.length?'https://kf.kobotoolbox.org/next':null,results:page});
    }
    return reply(404,{});
  };
  return {fetchImpl,calls};
}

test('forms and submissions are read page by page and personal data never leaves the server',async()=>{
  const server=koboServer(Array.from({length:150},(_,i)=>koboSubmission(i+1)));
  assert.deepEqual((await listKoboForms(config,server)).map(f=>[f.uid,f.submissions,f.deployed]),[['aFormularioPrueba1',3,true]]);
  const form=await getKoboForm(config,'aFormularioPrueba1',server);
  assert.equal(form.survey.externalId,'aFormularioPrueba1');
  const first=await getKoboSubmissions(config,'aFormularioPrueba1',0,server);
  assert.equal(first.count,150);assert.equal(first.responses.length,100);assert.equal(first.nextStart,100);
  const second=await getKoboSubmissions(config,'aFormularioPrueba1',100,server);
  assert.equal(second.responses.length,50);assert.equal(second.nextStart,null);
  const payload=JSON.stringify([first,second]);
  for(const secret of ['Calle 1','Persona Ficticia','3000000000','token-de-prueba'])assert.equal(payload.includes(secret),false,secret);
  assert.equal(new Set([...first.responses,...second.responses].map(r=>r.householdKey)).size,1);
  await assert.rejects(getKoboForm(config,'../../etc',server),/inválido/);
});

test('an in-app survey can be created and deployed in Kobo',async()=>{
  const server=koboServer([]);
  const result=await deployKoboForm(config,PAVING_SATISFACTION_TEMPLATE,server);
  assert.deepEqual(result,{uid:'aNuevoFormulario1',url:'https://kf.kobotoolbox.org/#/forms/aNuevoFormulario1/summary'});
  assert.deepEqual(server.calls,['POST https://kf.kobotoolbox.org/api/v2/assets/','POST https://kf.kobotoolbox.org/api/v2/assets/aNuevoFormulario1/deployment/']);
  await assert.rejects(deployKoboForm(config,{...PAVING_SATISFACTION_TEMPLATE,title:''},server),/título/);
});
