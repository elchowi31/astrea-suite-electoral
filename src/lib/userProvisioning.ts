import { deleteApp, initializeApp } from 'firebase/app';
import { connectAuthEmulator, createUserWithEmailAndPassword, deleteUser, getAuth, signOut, initializeAuth, inMemoryPersistence, sendPasswordResetEmail, verifyPasswordResetCode, confirmPasswordReset, signInWithEmailAndPassword, type Auth } from 'firebase/auth';
import { doc, writeBatch, getDocFromServer, getFirestore, connectFirestoreEmulator } from 'firebase/firestore';
import { app, auth, db, firestoreTarget } from './firebase';
import { omitUndefined } from './serialization';
import { getRoleHierarchyLevel } from './permissions';
import type { Tenant, UserProfile, UserRole } from '../types';
import {requireOnlineMutation} from './offlineMutations';

export const TEAM_ROLES: UserRole[] = ['AdminTenant', 'Gobernador', 'Diputado', 'Alcalde', 'Concejal', 'JefePolitico', 'Supervisor', 'Operador', 'LiderVeredal', 'Consulta', 'Invitado'];
export function canManageUsers(user: UserProfile | null | undefined): boolean {
  return !!user && ['AdminGlobal', 'AdminTenant', 'Gobernador', 'Diputado', 'Alcalde', 'Concejal', 'JefePolitico'].includes(user.role);
}
export function assignableRoles(user: UserProfile): UserRole[] {
  return TEAM_ROLES.filter(role => getRoleHierarchyLevel(role) <= getRoleHierarchyLevel(user.role));
}
export function accountError(error: unknown): string {
  const code = (error as { code?: string })?.code;
  const messages: Record<string, string> = {
    'auth/email-already-in-use': 'Ese correo ya tiene una cuenta. Ingrese o recupere la contraseña.',
    'auth/invalid-email': 'Revise el correo electrónico.',
    'auth/invalid-action-code': 'El código ya se utilizó o no es válido. Si ya creó la contraseña, elija «Ya tengo mi contraseña».',
    'auth/expired-action-code': 'El código venció. Solicite otro correo.',
    'auth/too-many-requests': 'Se hicieron varios intentos. Espere antes de volver a solicitar un código.',
    'auth/invalid-credential': 'Revise el correo y la contraseña creada con el enlace.',
    'auth/invalid-login-credentials': 'Revise el correo y la contraseña creada con el enlace.',
    'auth/wrong-password': 'La contraseña no coincide con la que creó en el enlace.',
    'auth/user-not-found': 'Solicite el código para este correo antes de continuar.',
    'auth/weak-password': 'Use una contraseña de al menos 8 caracteres.',
    'auth/operation-not-allowed': 'Active el acceso por correo y contraseña en Firebase Authentication.',
    'auth/network-request-failed': 'No hay conexión. Conserve el formulario e intente nuevamente.',
    'permission-denied': 'Firestore no permitió guardar. Revise los permisos de la cuenta y publique las reglas de la base configurada.',
  };
  return (code && messages[code]) || (error instanceof Error ? error.message : 'No fue posible guardar la cuenta.');
}
type ProfileInput = Omit<UserProfile, 'uid' | 'createdAt'>;
function checkInput(input: ProfileInput, password: string) {
  if (!input.displayName.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim()) || password.length < 8) throw new Error('Ingrese nombre, correo y contraseña de al menos 8 caracteres.');
}

const cleanAddress=(address:string)=>{
  const email=address.trim().toLowerCase();
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Revise el correo electrónico.');
  return email;
};
const registrationUrl='https://astrea-suite-electoral.vercel.app/?registro=correo';
const emulated=app.options.projectId==='demo-astrea';

async function isolatedSignup<T>(work:(client:Auth)=>Promise<T>):Promise<T>{
  requireOnlineMutation('Conéctese para completar el registro.');
  if(auth.currentUser)throw new Error('Para agregar personas a su organización, abra Usuarios y accesos.');
  const secondary=initializeApp(app.options,'registro-'+crypto.randomUUID());
  const client=initializeAuth(secondary,{persistence:inMemoryPersistence});
  if(emulated)connectAuthEmulator(client,'http://127.0.0.1:9098',{disableWarnings:true});
  client.languageCode='es';
  try{return await work(client);}
  finally{await signOut(client).catch(()=>{});await deleteApp(secondary).catch(()=>{});}
}

/** La identidad pendiente no tiene perfil ni organización. Firebase envía y consume el código. */
export async function beginPersonalRegistration(address:string):Promise<'sent'|'existing'>{
  const email=cleanAddress(address);
  return isolatedSignup(async client=>{
    const secret=Array.from(crypto.getRandomValues(new Uint8Array(32)),v=>v.toString(16).padStart(2,'0')).join('')+'!aA9';
    try{await createUserWithEmailAndPassword(client,email,secret);}
    catch(error){
      if((error as {code?:string}).code==='auth/email-already-in-use')return 'existing';
      throw error;
    }
    // La contraseña provisional se descarta. Solo el destinatario puede elegir la definitiva.
    await signOut(client);
    await sendPasswordResetEmail(client,email,{url:registrationUrl});
    return 'sent';
  });
}

export async function resendPersonalRegistration(address:string){
  const email=cleanAddress(address);
  await isolatedSignup(client=>sendPasswordResetEmail(client,email,{url:registrationUrl}));
}

export function registrationCode(value:string){
  const raw=value.trim();
  if(/^[a-zA-Z0-9_-]{6,512}$/.test(raw))return raw;
  try{
    const url=new URL(raw);
    const code=url.searchParams.get('oobCode');
    if((url.protocol==='https:'||emulated&&url.hostname==='127.0.0.1')&&url.searchParams.get('mode')==='resetPassword'
      &&code&&/^[a-zA-Z0-9_-]{6,512}$/.test(code))return code;
  }catch{}
  throw new Error('Pegue el enlace completo o el código que recibió por correo.');
}

export async function confirmRegistrationCode(address:string,linkOrCode:string,password:string){
  const email=cleanAddress(address),code=registrationCode(linkOrCode);
  if(password.length<8)throw new Error('Use una contraseña de al menos 8 caracteres.');
  await isolatedSignup(async client=>{
    const target=await verifyPasswordResetCode(client,code);
    if(target.trim().toLowerCase()!==email)throw new Error('Este código corresponde a otro correo.');
    await confirmPasswordReset(client,code,password);
  });
}

/** La sesión principal solo se abre después de confirmar correo, perfil y organización. */
export async function createPersonalOrganization(input:ProfileInput,password:string):Promise<UserProfile>{
  checkInput(input,password);
  const email=cleanAddress(input.email);
  const profile=await isolatedSignup(async client=>{
    const {user}=await signInWithEmailAndPassword(client,email,password);
    const {claims}=await user.getIdTokenResult(true);
    if(!user.emailVerified||claims.email_verified!==true||user.email?.toLowerCase()!==email)
      throw new Error('Confirme su correo con el enlace antes de continuar.');
    const store=getFirestore(client.app,firestoreTarget.databaseId);
    if(emulated)connectFirestoreEmulator(store,'127.0.0.1',8088);
    const person=doc(store,'usuarios',user.uid);
    if((await getDocFromServer(person)).exists())throw new Error('Su cuenta ya tiene un perfil. Use Ingreso directo.');
    const now=new Date().toISOString(),tenantId='org-'+user.uid;
    const profile:UserProfile={...input,uid:user.uid,email:user.email!,tenantId,createdAt:now,role:'AdminTenant',requestedRole:input.role,active:true,accessVersion:2};
    const tenant:Tenant & {ownerUid:string}={tenantId,ownerUid:user.uid,name:(input.party?.trim()||'Equipo de '+input.displayName.trim()).slice(0,200),primaryColor:'#0f172a',secondaryColor:'#1e293b',createdAt:now,active:true,plan:'Gratuito'};
    const batch=writeBatch(store);
    batch.set(doc(store,'organizaciones',tenantId),tenant);
    batch.set(person,omitUndefined(profile));
    await batch.commit();
    return profile;
  });
  if(auth.currentUser)throw new Error('La sesión cambió. Ingrese con su correo y contraseña.');
  try{await signInWithEmailAndPassword(auth,email,password);}
  catch{throw new Error('La cuenta quedó creada. Vuelva a Ingreso directo con su correo y contraseña.');}
  return profile;
}

/** A secondary Auth instance preserves the administrator's verified session. */
export async function createTeamUser(input: ProfileInput, password: string, actor: UserProfile, intakeLeaderId = ''): Promise<UserProfile> {
  requireOnlineMutation('Conéctese para crear y autorizar el acceso de otra persona. Se conserva el formulario.');
  checkInput(input, password);
  if (auth.currentUser?.uid !== actor.uid || !canManageUsers(actor) || !assignableRoles(actor).includes(input.role) || (actor.role !== 'AdminGlobal' && actor.tenantId !== input.tenantId)) throw new Error('No tiene permiso para crear ese acceso.');
  const secondary = initializeApp(app.options, `provision-${crypto.randomUUID()}`);
  const secondaryAuth = getAuth(secondary);
  if (app.options.projectId === 'demo-astrea' || import.meta.env?.VITE_FIREBASE_EMULATORS === 'true') connectAuthEmulator(secondaryAuth, 'http://127.0.0.1:9098', { disableWarnings: true });
  let createdUser;
  try {
    createdUser = (await createUserWithEmailAndPassword(secondaryAuth, input.email.trim().toLowerCase(), password)).user;
    const now = new Date().toISOString();
    const profile: UserProfile = { ...input, uid: createdUser.uid, email: createdUser.email!, createdAt: now, active: true, accessVersion: 2 };
    const batch = writeBatch(db);
    const auditId = crypto.randomUUID();
    batch.set(doc(db, 'usuarios', profile.uid), { ...omitUndefined(profile), updatedAt: now, updatedBy: actor.uid, intakeAuditId: auditId });
    batch.set(doc(db, 'auditoria', auditId), { id: auditId, tenantId: profile.tenantId, actorId: actor.uid, entity: 'usuarios', entityId: profile.uid, action: 'create', intakeLeaderId, createdAt: now });
    await batch.commit();
    return profile;
  } catch (error) {
    if (createdUser) {
      try { await deleteUser(createdUser); } catch { throw new Error(`${accountError(error)} La cuenta de acceso quedó creada sin perfil; el administrador debe completar o retirar ese acceso en Firebase Authentication.`); }
    }
    throw new Error(accountError(error));
  } finally {
    await signOut(secondaryAuth);
    await deleteApp(secondary);
  }
}
