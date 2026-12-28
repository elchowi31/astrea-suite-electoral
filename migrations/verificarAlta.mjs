// Migración única del alta por correo. No publica ningún cambio distinto del ensayado en el emulador.
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {ExternalAccountClient} from 'google-auth-library';

const env=process.env;
const hash=s=>createHash('sha256').update(s.replace(/\r\n/g,'\n').trimEnd()+'\n').digest('hex');
const before='7609624dfeb3c8df72aa1c15ad1275682f11bc9cd3afd9921f70042fe7a8bf3c';
const after='1f84150ed90e05dee9a00bc4109b3e5a45ea0b249f2eca3d3e1dda22a1a23f20';
const log=(...args)=>console.info('ALTA-CORREO',...args);
let stage='configuración';
async function update(){
 const {projectId,firestoreDatabaseId:database,messagingSenderId}=JSON.parse(await readFile('firebase-applet-config.json','utf8'));
 const content=await readFile('firestore.rules','utf8');
 const {GOOGLE_SERVICE_ACCOUNT_EMAIL:service,GOOGLE_WORKLOAD_IDENTITY_POOL_ID:pool,GOOGLE_WORKLOAD_IDENTITY_PROVIDER_ID:provider,GOOGLE_CLOUD_PROJECT_NUMBER:number,VERCEL_OIDC_TOKEN:oidc}=env;
 if(!oidc||!provider||!pool||number!==messagingSenderId||!service?.endsWith('@'+projectId+'.iam.gserviceaccount.com')
     ||!/^[-\w]+$/.test(database)||hash(content)!==after)return log('configuración no aplicable');
 stage='identidad';
 const auth=ExternalAccountClient.fromJSON({
   type:'external_account',audience:'//iam.googleapis.com/projects/'+number+'/locations/global/workloadIdentityPools/'+pool+'/providers/'+provider,
   subject_token_type:'urn:ietf:params:oauth:token-type:jwt',token_url:'https://sts.googleapis.com/v1/token',
   service_account_impersonation_url:'https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/'+service+':generateAccessToken',
   scopes:['https://www.googleapis.com/auth/firebase'],subject_token_supplier:{getSubjectToken:async()=>oidc},
 });
 const {token}=await auth.getAccessToken();
 if(!token)return log('sin identidad');
 const project='projects/'+projectId;
 const name=project+'/releases/cloud.firestore/'+database;
 const api=async(path,method='GET',body)=>{
   if(!path.startsWith(project+'/'))throw Error();
   const response=await fetch('https://firebaserules.googleapis.com/v1/'+path,{method,redirect:'error',signal:AbortSignal.timeout(12000),
      headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:body?JSON.stringify(body):undefined});
   if(!response.ok){log(stage,response.status);throw Error();}
   return response.json();
 };
 stage='leer versión';
 const release=await api(name);
 if(release.name!==name||!release.rulesetName.startsWith(project+'/rulesets/'))return log('versión ajena');
 stage='cotejar reglas';
 const current=(await api(release.rulesetName)).source?.files;
 if(current?.length!==1||!current[0].content)return log('formato distinto');
 const source=hash(current[0].content);
 if(source===after)return log('ya aplicada');
 if(source!==before)return log('otra versión activa, sin cambios');
 stage='crear versión';
 const next=await api(project+'/rulesets','POST',{source:{files:[{name:current[0].name,content}]},attachment_point:'firestore.googleapis.com/projects/'+number+'/databases/'+database});
 if(!next.name?.startsWith(project+'/rulesets/')||(await api(name)).rulesetName!==release.rulesetName)return log('edición simultánea, sin cambios');
 stage='publicar regla';
 await api(name,'PATCH',{release:{name,rulesetName:next.name}});
 stage='comprobar publicación';
 log((await api(name)).rulesetName===next.name?'aplicada y verificada':'comprobar versión');
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T05:00:00Z')){
 await update().catch(()=>log('pendiente',stage));
}
