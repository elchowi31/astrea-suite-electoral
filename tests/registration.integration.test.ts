import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes, randomUUID} from 'node:crypto';
import {confirmPasswordReset, createUserWithEmailAndPassword, signInWithEmailAndPassword, signOut, verifyPasswordResetCode} from 'firebase/auth';
import {doc, getDocFromServer, waitForPendingWrites} from 'firebase/firestore';
import type {UserProfile} from '../src/types';

// Únicamente cuentas efímeras del emulador. Nunca se envían mensajes reales.
const enabled = process.env.ASTREA_FIREBASE_TEST_EMULATORS === 'true';
const emailForTest = () => 'registro-' + randomUUID() + '@example.invalid';
const passwordForTest = () => randomBytes(24).toString('base64url') + 'aA9!';
const profile = (email:string):Omit<UserProfile,'uid'|'createdAt'> => ({
  displayName:'Cuenta de ejemplo', email, role:'Operador', tenantId:'otra-organizacion',
  party:'Equipo de ejemplo', electoralLevel:'Alcaldía', department:'Cesar', municipality:'Astrea',
});
type TestMail = {requestType:string;email:string;oobCode:string;oobLink:string};
async function resetMail(email:string){
  const response = await fetch('http://127.0.0.1:9098/emulator/v1/projects/demo-astrea/oobCodes',{redirect:'error'});
  assert.equal(response.ok,true);
  const {oobCodes} = await response.json() as {oobCodes:TestMail[]};
  const mail = oobCodes.find(record=>record.email===email && record.requestType==='PASSWORD_RESET');
  assert(mail?.oobCode && mail.oobLink,'El emulador debe recibir un enlace de asignación de contraseña');
  return mail;
}

test('Registro personal con correo confirmado y contraseña elegida por su titular', {skip:!enabled}, async t=>{
  assert.equal(process.env.GCLOUD_PROJECT,'demo-astrea');
  const {app,auth,db} = await import('../src/lib/firebase');
  assert.equal(app.options.projectId,'demo-astrea');
  assert.equal(auth.emulatorConfig?.host,'127.0.0.1');
  assert.equal(auth.emulatorConfig?.port,9098);
  const {beginPersonalRegistration,confirmRegistrationCode,createPersonalOrganization} = await import('../src/lib/userProvisioning');
  const {loginWithEmailPassword} = await import('../src/lib/firebaseAuth');
  await t.test('Una cuenta de Auth sin confirmar no recibe perfil ni organización',async()=>{
    const email=emailForTest(), password=passwordForTest();
    const {user}=await createUserWithEmailAndPassword(auth,email,password);
    assert.equal(user.emailVerified,false);
    await signOut(auth);
    await assert.rejects(createPersonalOrganization(profile(email),password));
    await signOut(auth);
    await signInWithEmailAndPassword(auth,email,password);
    assert.equal((await getDocFromServer(doc(db,'usuarios',user.uid))).exists(),false);
    await signOut(auth);
  });
  for(const mode of ['enlace pegado','código pegado','enlace abierto en otro navegador']){
    await t.test(mode,async()=>{
      const email=emailForTest(), password=passwordForTest();
      assert.equal(await beginPersonalRegistration(email),'sent');
      assert.equal(auth.currentUser?.uid,undefined);
      const {oobCode,oobLink}=await resetMail(email);
      assert.equal(await verifyPasswordResetCode(auth,oobCode),email);
      // Una dirección distinta no puede consumir el enlace ajeno.
      await assert.rejects(confirmRegistrationCode(emailForTest(),oobCode,password));
      assert.equal(await verifyPasswordResetCode(auth,oobCode),email);
      if(mode==='enlace abierto en otro navegador'){
        await confirmPasswordReset(auth,oobCode,password);
      }else{
        await confirmRegistrationCode(email,mode==='enlace pegado'?oobLink:oobCode,password);
      }
      await assert.rejects(verifyPasswordResetCode(auth,oobCode));
      const account=await createPersonalOrganization(profile(email),password);
      const user=auth.currentUser;
      assert(user);
      assert.equal(user.emailVerified,true);
      assert.equal((await user.getIdTokenResult(true)).claims.email_verified,true);
      assert.equal(account.uid,user.uid);
      assert.equal(account.tenantId,'org-'+user.uid);
      assert.equal(account.role,'AdminTenant');
      const saved=(await getDocFromServer(doc(db,'usuarios',user.uid))).data();
      const team=(await getDocFromServer(doc(db,'organizaciones',account.tenantId))).data();
      assert.equal(saved?.email,email);
      assert.equal(saved?.tenantId,account.tenantId);
      assert.equal(saved?.active,true);
      assert.equal(saved?.accessVersion,2);
      assert.equal(saved?.role,'AdminTenant');
      assert.equal(team?.ownerUid,user.uid);
      assert.equal(team?.tenantId,account.tenantId);
      assert(!JSON.stringify([saved,team]).includes(password),'No conservar la contraseña en Firestore');
      await signOut(auth);
      const login=await loginWithEmailPassword(email,password);
      assert.equal(login.success,true);
      assert.equal(login.user?.uid,account.uid);
      assert.equal(login.user?.tenantId,account.tenantId);
      await waitForPendingWrites(db);
      await signOut(auth);
    });
  }
});
