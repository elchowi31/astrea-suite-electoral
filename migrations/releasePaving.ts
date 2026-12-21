import {koboConfig,KoboError} from '../src/server/kobo.js';
import {readPaving} from '../src/server/pavingKobo.js';
import {hasPavingSchema} from '../src/server/pavingIdentity.js';
import {installGps} from './pavingGps.js';

// Una sola entrega de producción, acotada a la rama y la fecha de la solicitud.
// El registro de la entrega solo contiene estados técnicos del formulario, nunca respuestas ni claves.
async function run(){
  const config=koboConfig();
  if(!config||config.tenants.size!==1)return console.info('PAVIMENTO sin-conexion-unica');
  if(process.env.VERCEL_GIT_COMMIT_REF==='main'&&process.env.VERCEL_GIT_REPO_SLUG==='astrea-suite-electoral'&&
     process.env.VERCEL_GIT_REPO_OWNER==='elchowi31'&&Date.now()<Date.parse('2026-12-22T05:00:00Z')){
    try{console.info('PAVIMENTO',await installGps(config,{onCatalog:(n,m)=>console.info('PAVIMENTO catalogo',n,'titulos',m),
      onDesign:a=>{
        const q=a.content?.survey||[],names=new Set(q.map(r=>r.name||r.$autoname));
        const family=hasPavingSchema(a)?'previa':names.has('q08_general')?'satisfaccion':names.has('confirmacion_publicacion')?'corte':
          names.has('q01_conoce')||names.has('id_unidad')?'parcial':'otro';
        console.info('PAVIMENTO esquema',family,q.length,a.deployment__active?'activo':'inactivo',
            q.some(r=>r.type==='geopoint')?'gps':'sin-gps',names.has('predio')?'predio':'sin-predio');
      }}));}
    catch(e){console.info('PAVIMENTO',e instanceof KoboError&&/^[a-z0-9-]+$/.test(e.message)?e.message:e instanceof KoboError&&e.message.includes('no figura')?'ausente':'verificar',e instanceof KoboError?e.status:500);}
  }else console.info('PAVIMENTO solo-lectura');
  try{
    const state=await readPaving(config,[...config.tenants][0]);
    console.info('PAVIMENTO resumen-ok',state.deployed?'activo':'inactivo',state.gps?'gps':'sin-gps');
  }catch(e){console.info('PAVIMENTO resumen-error',e instanceof KoboError?e.status:500);}
}
if(process.env.VERCEL_ENV==='production')await run();
