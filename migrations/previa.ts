import {koboConfig,koboRequest,KoboError,validAssetUid} from '../src/server/kobo.js';
import {hasPavingSchema,isPavingName} from '../src/server/pavingIdentity.js';
const env=process.env;
async function run(){
  const cfg=koboConfig();
  if(!cfg||cfg.tenants.size!==1||cfg.server!=='https://kf.kobotoolbox.org')return console.info('PAVIMENTO revisar-conexion');
  const query=async(path:string)=>await koboRequest(cfg,'/api/v2/'+path) as any;
  const catalog=await query('assets/?asset_type=survey&limit=100&ordering=-date_modified&offset=0');
  if(catalog.next||catalog.results?.length!==catalog.count||catalog.count>15)throw Error();
  console.info('PAVIMENTO total',catalog.count);
  for(const item of catalog.results){
    if(!validAssetUid(item.uid))throw Error();
    const a=await query('assets/'+item.uid+'/'),q=a.content?.survey||[],keys=new Set(q.map((r:any)=>r.name||r.$autoname));
    const family=hasPavingSchema(a)?'previa':isPavingName(a.name)||keys.has('q01_conoce')?'parecida':keys.has('q08_general')?'satisfaccion':'otra';
    console.info('PAVIMENTO clase',family,'preguntas',q.length,'activo',!!a.deployment__active,'borrador',a.version_id!==a.deployed_version_id,'gps',keys.has('ubicacion_gps'),'zona',keys.has('zona_gps'));
  }
  try{const me=await query('me/');console.info('PAVIMENTO cuenta-v2',!!me.username);}
  catch(e){console.info('PAVIMENTO cuenta-v2',e instanceof KoboError?e.status:500);}
}
if(env.VERCEL_ENV==='production'&&env.VERCEL_GIT_COMMIT_REF==='main'&&env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&Date.now()<Date.parse('2026-12-29T05:00:00Z')){
  await run().catch(e=>console.info('PAVIMENTO revisar',e instanceof KoboError?e.status:500));
}
