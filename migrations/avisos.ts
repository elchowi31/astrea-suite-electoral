// Activación puntual del aviso mínimo. Valida la respuesta del servicio sin enviar entrevistas.
import {koboConfig,koboRequest,KoboError} from '../src/server/kobo.js';
import {findPaving,readPaving} from '../src/server/pavingKobo.js';
import {connectPavingSignal,verifyPavingSignal} from '../src/server/pavingSignal.js';
const env=process.env;
const site='https://astrea-suite-electoral.vercel.app';
const endpoint=site+'/api/kobo/pavimentacion/aviso';
let stage='inicio';
const flag=(...values:unknown[])=>console.info('PAVIMENTO',...values);
async function run(){
  const cfg=koboConfig();
  if(!cfg||cfg.tenants.size!==1||cfg.server!=='https://kf.kobotoolbox.org')throw Error();
  const tenant=[...cfg.tenants][0];
  stage='identidad';
  const a=await findPaving(cfg);
  if(!a.has_deployment||!a.deployment__active||a.deployed_version_id!==a.version_id||
      a.content?.choices?.length!==118||!a.content.survey?.some(r=>(r.name||r.$autoname)==='q11_profesional'))throw Error();
  stage='tablero';
  const data=await readPaving(cfg,tenant);
  flag('formulario',data.deployed,'gps',data.gps,'enlace',!!data.collectUrl,'envios',data.summary.received,'zonas',data.summary.coverage.length);
  if(!data.deployed||data.draft||!data.gps)throw Error();
  if(data.collectUrl){
    try{
      const response=await fetch(data.collectUrl,{redirect:'manual',signal:AbortSignal.timeout(10000)});
      flag('captura-sin-sesion',response.status,'acceso',/login|accounts|sign.in/.test(response.headers.get('location')||'')?'autenticado':'web');
      await response.body?.cancel();
    }catch{flag('captura-no-comprobada');}
  }
  stage='ruta';
  const before=await fetch(endpoint,{redirect:'manual',signal:AbortSignal.timeout(20000),method:'POST',headers:{'Content-Type':'application/json'},body:'{}'});
  flag('aviso-sin-firma',before.status);
  if(before.status!==401)throw Error();
  stage='activar';
  const result=await connectPavingSignal(cfg);
  flag('activo',result.active);
  stage='comprobar';
  const page=await koboRequest(cfg,'/api/v2/assets/'+a.uid+'/hooks/?format=json&limit=100') as {results:any[]};
  const matches=page.results.filter(h=>h.active&&h.endpoint===endpoint&&h.export_type==='json'&&h.subset_fields?.length===2&&
    ['_id','_uuid'].every(k=>h.subset_fields.includes(k)));
  if(matches.length!==1)throw Error();
  const header=matches[0].settings?.custom_headers?.['X-Astrea-Kobo'];
  if(verifyPavingSignal(cfg,header)!==tenant)throw Error();
  flag('avisos-verificados',matches.length);
  stage='prueba';
  // Simular únicamente el aviso. El receptor no crea ni consulta una respuesta y solo actualiza una hora.
  const ping=await fetch(endpoint,{redirect:'manual',signal:AbortSignal.timeout(30000),method:'POST',
    headers:{'Content-Type':'application/json','X-Astrea-Kobo':header},body:JSON.stringify({_uuid:'comprobacion-aviso-astrea'})});
  const ok=ping.ok&&((await ping.json()) as any).success===true;
  flag('aviso-firmado',ping.status,'marca-de-tiempo',ok);
  if(!ok)throw Error();
  stage='confirmar';
  const second=await readPaving(cfg,tenant);
  flag('lectura-final',second.deployed,second.gps,second.summary.received);
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T05:00:00Z')){
  await run().catch(e=>flag('revisar',stage,e instanceof KoboError?e.status:500,e instanceof KoboError?e.message.slice(0,125):''));
}
