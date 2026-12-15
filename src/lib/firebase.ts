import {notifySubscriptionHealth} from './dataSubscriptionHealth';
import {verifySavedRecord} from './saveVerification';
import { initializeApp, getApps } from 'firebase/app';
import { connectAuthEmulator, getAuth, indexedDBLocalPersistence, initializeAuth } from 'firebase/auth';
import { Capacitor } from '@capacitor/core';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  connectFirestoreEmulator,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  collection,
  limit,
  onSnapshot,
  getDocFromServer,
  getDocFromCache,
  writeBatch,
  runTransaction,
  query,
  where
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  Tenant,
  Candidate,
  District,
  Proposal,
  DriveFileItem,
  UserProfile,
  CampaignExpense,
  Leader,
  TransportVehicle,
  DonorContribution
} from '../types';
import type { CampaignCoordination, CampaignTask } from '../types';
import { buildDemoBundle, type DemoBundle } from '../data/demoSeed';
import { personalDemoId } from '../data/contextualDemo';
import { prepareDemoPresentation } from '../data/demoPresentation';
import { omitUndefined } from './serialization';
import { localDataEnabled } from './deviceStorage';
import { durableMutation, isOfflineMutationScopeActive, queuedOfflineMutations, registerOfflineMutation, requireOnlineMutation, type MutationContext } from './offlineMutations';
import { canonicalStoredValue } from './serialization';

const emulatorMode = import.meta.env?.VITE_FIREBASE_EMULATORS === 'true' || (typeof process!=='undefined' && process.env.ASTREA_FIREBASE_TEST_EMULATORS==='true');
export const app = getApps().find(item => item.name === '[DEFAULT]') || initializeApp(emulatorMode ? { ...firebaseConfig, projectId: 'demo-astrea' } : firebaseConfig);

// Use firestoreDatabaseId if specified, or default database
const databaseId = !emulatorMode && (firebaseConfig as any).firestoreDatabaseId || '(default)';
export const db = localDataEnabled() && !emulatorMode
  ? initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }, databaseId)
  : getFirestore(app, databaseId);

// En la app nativa (Capacitor) getAuth puede quedar esperando el resolvedor de ventanas emergentes; se inicializa con IndexedDB.
const nativeApp = (() => { try { return Capacitor.isNativePlatform(); } catch { return false; } })();
export const auth = nativeApp ? initializeAuth(app, { persistence: indexedDBLocalPersistence }) : getAuth(app);
/** Proyecto y base nombrada para escrituras nativas por la API REST de Firestore. */
export const firestoreTarget = { projectId: app.options.projectId as string, databaseId: databaseId as string };
/** La app nativa no tiene servidor propio: las rutas /api van al despliegue web. */
export const API_BASE_URL = nativeApp ? (import.meta.env?.VITE_API_BASE_URL || 'https://astrea-suite-electoral.vercel.app') : '';
if (emulatorMode) {
  connectAuthEmulator(auth, 'http://127.0.0.1:9098', { disableWarnings: true });
  connectFirestoreEmulator(db, '127.0.0.1', 8088);
}

/** Retry against the latest committee, preserving tasks saved by other members. */
export async function saveCommitteeTask(tenantId: string, coordinationId: string, committeeId: string, task: CampaignTask): Promise<void> {
  const actorId=auth.currentUser?.uid;
  if (!actorId) throw new Error('Inicie sesión para guardar la tarea.');
  await durableMutation('committee-task',{userId:actorId,tenantId},{tenantId,coordinationId,committeeId,task});
}
registerOfflineMutation('committee-task',async({tenantId,coordinationId,committeeId,task},context)=>{
  const actorId=auth.currentUser?.uid;
  if(actorId!==context.scope.userId||tenantId!==context.scope.tenantId)throw new Error('La sesión cambió; la tarea se conserva para su cuenta.');
  const reference=doc(db,'comites_coordinaciones',coordinationId);
  const auditId=context.id;
  const receipt=doc(db,'usuarios',actorId,'mutaciones_offline',context.id);
  const saved=await runTransaction(db,async transaction=>{
    if((await transaction.get(receipt)).exists())return null;
    const snapshot=await transaction.get(reference);
    const coordination=snapshot.data() as CampaignCoordination | undefined;
    if (!coordination || coordination.tenantId!==tenantId || !coordination.committees.some(item=>item.id===committeeId)) throw new Error('No se encontró el comité de esta organización.');
    const committees=coordination.committees.map(committee=>{
      if (committee.id!==committeeId) return committee;
      const current=committee.tasks||[];
      const tasks=current.some(item=>item.id===task.id) ? current.map(item=>item.id===task.id ? {...item,completed:task.completed} : item) : [...current,task];
      return {...committee,tasks,tasksCount:tasks.length,completedTasksCount:tasks.filter(item=>item.completed).length};
    });
    if(auth.currentUser?.uid!==actorId||!isOfflineMutationScopeActive(context.scope))throw new Error('La cuenta u organización cambió durante el guardado.');
    transaction.update(reference,{committees,updatedBy:actorId});
    transaction.set(doc(db,'auditoria',auditId),{id:auditId,tenantId,actorId,entity:'comites_coordinaciones',entityId:coordinationId,action:'update',createdAt:new Date().toISOString()});
    transaction.set(receipt,{id:auditId,tenantId,actorId,kind:'committee-task',createdAt:new Date().toISOString()});
    return {committees};
  });
  if(saved)await verifySavedRecord(reference,saved);
});

export async function authenticatedFetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
  const user = auth.currentUser;
  if (!user) throw new Error('La sesión venció. Inicie sesión nuevamente.');
  const token = await user.getIdToken();
  const headers = new Headers(init.headers || {});
  headers.set('Authorization', `Bearer ${token}`);
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  const target = typeof input === 'string' && input.startsWith('/api/') ? `${API_BASE_URL}${input}` : input;
  return fetch(target, { ...init, headers });
}

export type FirestoreBatchWrite = { collection: string; id: string; type: 'set' | 'update' | 'delete'; createOnly?: boolean; data?: Record<string, any>; merge?: boolean };
type CapturedWrite = FirestoreBatchWrite & { before: string | null; beforeData?: Record<string, any> };
type CapturedBatch = { writes: CapturedWrite[] };
const batchKind = 'firestore-batch-v1';
function applyWrite(before: Record<string, any> | undefined, write: FirestoreBatchWrite) {
  return write.type === 'delete' ? undefined : write.type === 'update' || write.merge ? { ...before, ...write.data } : write.data;
}
async function executeCapturedBatch(payload: CapturedBatch, context: MutationContext) {
  if (auth.currentUser?.uid !== context.scope.userId) throw new Error('Inicie sesión con la cuenta que creó estos datos pendientes.');
  const marker = doc(db, 'usuarios', context.scope.userId, 'mutaciones_offline', context.id);
  const applied = await runTransaction(db, async tx => {
    if ((await tx.get(marker)).exists()) return false;
    const current = await Promise.all(payload.writes.map(write => write.collection === 'auditoria' ? Promise.resolve(null) : tx.get(doc(db, write.collection, write.id))));
    payload.writes.forEach((write, index) => {
      const snapshot = current[index];
      if (!snapshot) return;
      if(write.createOnly && snapshot.exists())throw new Error('Un registro ya existe; la restauración no lo reemplaza. Revise el respaldo de nuevo.');
      const data = snapshot.exists() ? snapshot.data() : undefined;
      if (data && data.tenantId !== context.scope.tenantId) throw new Error('El registro pertenece a otra organización. Los datos pendientes se conservan para revisión.');
      if (canonicalStoredValue(data) !== write.before) throw new Error(`El registro ${write.collection}/${write.id} cambió mientras estaba sin conexión. Sus cambios pendientes se conservan; revise el registro antes de reintentar.`);
    });
    if (auth.currentUser?.uid !== context.scope.userId || !isOfflineMutationScopeActive(context.scope)) throw new Error('La cuenta u organización cambió durante el guardado. Vuelva a su cuenta para sincronizar.');
    for (const write of payload.writes) {
      const ref = doc(db, write.collection, write.id);
      if (write.type === 'delete') tx.delete(ref);
      else if (write.type === 'update') tx.update(ref, write.data!);
      else tx.set(ref, write.data!, { merge: write.merge === true });
    }
    tx.set(marker, { id: context.id, actorId: context.scope.userId, tenantId: context.scope.tenantId, kind: batchKind, createdAt: new Date().toISOString() });
    return true;
  });
  if (!applied) {
    if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('astrea:save-verified', { detail: { path: marker.path, verifiedAt: new Date().toISOString(), fields: payload.writes.length, demo: false } }));
    return;
  }
  for (const write of payload.writes) {
    if (write.collection === 'auditoria') continue;
    const ref = doc(db, write.collection, write.id);
    if (write.type !== 'delete') await verifySavedRecord(ref, write.data!);
    else {
      if ((await getDocFromServer(ref)).exists()) throw new Error('El registro sigue en el servidor. Revise antes de repetir la eliminación.');
      if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('astrea:save-verified', { detail: { path: ref.path, verifiedAt: new Date().toISOString(), fields: 0, demo: false } }));
    }
  }
}
registerOfflineMutation(batchKind, executeCapturedBatch);

/** Persist the complete atomic intent before clearing a capture form, then replay with conflict checks. */
export async function persistFirestoreBatch(tenantId: string, writes: FirestoreBatchWrite[]): Promise<void> {
  const userId = auth.currentUser?.uid;
  if (!userId) throw new Error('Inicie sesión antes de guardar información.');
  if (!tenantId || !writes.length || writes.length > 450) throw new Error('El lote necesita una organización y entre 1 y 450 registros.');
  if (new TextEncoder().encode(JSON.stringify(writes)).length > 8 * 1024 * 1024) throw new Error('El lote supera 8 MB. Divida la importación antes de guardarla.');
  if (new Set(writes.map(write => `${write.collection}/${write.id}`)).size !== writes.length) throw new Error('El lote contiene registros duplicados.');
  const scope = { userId, tenantId };
  const pending = localDataEnabled() ? await queuedOfflineMutations(scope) : [];
  const captured = await Promise.all(writes.map(async write => {
    if (!write.collection || write.collection.includes('/') || !write.id || write.id.includes('/')) throw new Error('Identificador de registro inválido.');
    if (write.type !== 'delete' && (!write.data || write.data.tenantId && write.data.tenantId !== tenantId)) throw new Error('Los datos no pertenecen a la organización seleccionada.');
    let beforeData: Record<string, any> | undefined;
    if (write.collection !== 'auditoria') {
      const ref = doc(db, write.collection, write.id);
      try { beforeData = (await getDocFromCache(ref)).data(); } catch {
        // An uncached record may be read while online; a stalled connection must not block capture.
        if (typeof navigator === 'undefined' || navigator.onLine !== false) {
          let timer: ReturnType<typeof setTimeout>;
          const snapshot = await Promise.race([getDocFromServer(ref).catch(() => undefined), new Promise<undefined>(resolve => { timer = setTimeout(() => resolve(undefined), 1500); })]);
          clearTimeout(timer!); beforeData = snapshot?.data();
        }
      }
      // An offline create followed by an offline edit must replay in that same order.
      for (const mutation of pending) if (mutation.kind === batchKind) for (const earlier of (mutation.payload as CapturedBatch).writes) if (earlier.collection === write.collection && earlier.id === write.id) beforeData = applyWrite(beforeData, earlier);
    }
    const data = write.data ? omitUndefined(write.data) : undefined;
    return { ...write, ...(data ? { data } : {}), before: canonicalStoredValue(beforeData) } satisfies CapturedWrite;
  }));
  await durableMutation(batchKind, scope, { writes: captured } satisfies CapturedBatch);
}

export async function persistEntity<T extends { tenantId: string }>(collectionName: string, entityId: string, data: T): Promise<void> {
  const actor = auth.currentUser;
  if (!actor) throw new Error('Inicie sesión antes de guardar información.');
  if (!data.tenantId || !entityId || entityId.includes('/')) throw new Error('El registro no tiene una organización o identificador válido.');
  if (entityId.startsWith('demo-') && collectionName !== 'demo') throw new Error('Los registros de demostración son de solo lectura.');
  const now = new Date().toISOString();
  const stored = {
    ...omitUndefined(data),
    ...((data as any).createdBy || ['organizaciones','usuarios'].includes(collectionName) ? {} : { createdBy: actor.uid }),
    updatedAt: now,
    updatedBy: actor?.uid || 'unknown'
  };
  const writes: FirestoreBatchWrite[] = [{ collection: collectionName, id: entityId, type: 'set', data: stored, merge: true }];
  if (actor) {
    const auditId = crypto.randomUUID();
    writes.push({ collection: 'auditoria', id: auditId, type: 'set', data: {
      id: auditId,
      tenantId: data.tenantId,
      actorId: actor.uid,
      actorEmail: actor.email || null,
      action: 'update',
      entity: collectionName,
      entityId,
      createdAt: now
    } });
  }
  await persistFirestoreBatch(data.tenantId, writes);
}

export async function removeEntity(collectionName: string, entityId: string, tenantId?: string): Promise<void> {
  const actor = auth.currentUser;
  if (!tenantId) {
    const snapshot = await getDoc(doc(db, collectionName, entityId));
    tenantId = snapshot.exists() ? snapshot.data().tenantId : undefined;
  }
  if (!actor || !tenantId) throw new Error('Inicie sesión y seleccione la organización para retirar el registro.');
  const writes: FirestoreBatchWrite[] = [{ collection: collectionName, id: entityId, type: 'delete' }];
  if (actor && tenantId) {
    const now = new Date().toISOString();
    const auditId = crypto.randomUUID();
    writes.push({collection:'auditoria',id:auditId,type:'set',data:{ id: auditId, tenantId, actorId: actor.uid, actorEmail: actor.email || null, action: 'delete', entity: collectionName, entityId, createdAt: now }});
  }
  await persistFirestoreBatch(tenantId, writes);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId: string | undefined;
    email: string | null | undefined;
    tenantId: string | undefined;
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null = null
): FirestoreErrorInfo {
  const message = error instanceof Error ? error.message : String(error);
  const errInfo: FirestoreErrorInfo = {
    error: message,
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      tenantId: (auth.currentUser as any)?.tenantId
    },
    operationType,
    path
  };
  console.warn('Firestore operation failed',{operationType,code:typeof (error as any)?.code==='string'?(error as any).code:'unknown'});
  return errInfo;
}

// Test connection on startup
export async function testFirestoreConnection(): Promise<{ connected: boolean; message: string }> {
  try {
    if (!auth.currentUser) return { connected: false, message: 'Inicie sesión para verificar Firestore.' };
    const userRef = doc(db, 'usuarios', auth.currentUser.uid);
    const snap = await getDocFromServer(userRef);
    return { connected: snap.exists(), message: snap.exists() ? 'Conectado a Firestore con sesión verificada' : 'Perfil no autorizado' };
  } catch (error: any) {
    handleFirestoreError(error, OperationType.GET, 'usuarios/perfil_actual');
    return {
      connected: false,
      message: error?.message || 'Error al conectar con Firestore'
    };
  }
}

// Stats counter for collections in Spanish
export interface DatabaseStats {
  tenants: number;
  users: number;
  candidates: number;
  districts: number;
  proposals: number;
  expenses: number;
  leaders: number;
  vehicles: number;
  driveFiles: number;
  totalDocuments: number;
  isSeeded: boolean;
  lastUpdated: string;
}

export async function fetchDatabaseStats(): Promise<DatabaseStats> {
  if (!auth.currentUser) throw new Error('Inicie sesión para consultar el inventario.');
  const profileSnapshot = await getDoc(doc(db, 'usuarios', auth.currentUser.uid));
  const tenantId = profileSnapshot.data()?.tenantId as string | undefined;
  if (!profileSnapshot.exists() || !tenantId) throw new Error('La sesión no tiene un tenant autorizado.');

  const collectionsList = [
    { name: 'usuarios', key: 'users' },
    { name: 'candidatos', key: 'candidates' },
    { name: 'distritos', key: 'districts' },
    { name: 'propuestas', key: 'proposals' },
    { name: 'gastos', key: 'expenses' },
    { name: 'lideres', key: 'leaders' },
    { name: 'vehiculos', key: 'vehicles' },
    { name: 'archivos_drive', key: 'driveFiles' }
  ];

  const counts: Record<string, number> = {};
  let total = 1;

  for (const col of collectionsList) {
    try {
      const snap = await getDocs(query(collection(db, col.name), where('tenantId', '==', tenantId)));
      counts[col.key] = snap.size;
      total += snap.size;
    } catch (e) {
      counts[col.key] = 0;
    }
  }

  return {
    tenants: 1,
    users: counts.users || 0,
    candidates: counts.candidates || 0,
    districts: counts.districts || 0,
    proposals: counts.proposals || 0,
    expenses: counts.expenses || 0,
    leaders: counts.leaders || 0,
    vehicles: counts.vehicles || 0,
    driveFiles: counts.driveFiles || 0,
    totalDocuments: total,
    isSeeded: total > 0,
    lastUpdated: new Date().toLocaleTimeString('es-CO')
  };
}

// ----------------------------------------------------
// CRUD OPERATIONS (COLECCIONES EN ESPAÑOL)
// ----------------------------------------------------

// Candidatos
export async function saveCandidateToFirestore(candidate: Candidate): Promise<void> {
  try {
    await persistEntity('candidatos', candidate.id, candidate);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `candidatos/${candidate.id}`);
    throw e;
  }
}

export async function deleteCandidateFromFirestore(candidateId: string): Promise<void> {
  try {
    await removeEntity('candidatos', candidateId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `candidatos/${candidateId}`);
    throw e;
  }
}

// Gastos
export async function saveExpenseToFirestore(expense: CampaignExpense): Promise<void> {
  try {
    await persistEntity('gastos', expense.id, expense);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `gastos/${expense.id}`);
    throw e;
  }
}

export async function deleteExpenseFromFirestore(expenseId: string): Promise<void> {
  try {
    await removeEntity('gastos', expenseId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `gastos/${expenseId}`);
    throw e;
  }
}

// Aportes & Donantes (CNE Cuentas Claras)
export async function saveDonorContributionToFirestore(contribution: DonorContribution): Promise<void> {
  try {
    await persistEntity('aportes', contribution.id, contribution);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `aportes/${contribution.id}`);
    throw e;
  }
}

export async function deleteDonorContributionFromFirestore(contributionId: string): Promise<void> {
  try {
    await removeEntity('aportes', contributionId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `aportes/${contributionId}`);
    throw e;
  }
}

// Líderes
export async function saveLeaderToFirestore(leader: Leader): Promise<void> {
  try {
    await persistEntity('lideres', leader.id, leader);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `lideres/${leader.id}`);
    throw e;
  }
}

export async function deleteLeaderFromFirestore(leaderId: string): Promise<void> {
  try {
    await removeEntity('lideres', leaderId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `lideres/${leaderId}`);
    throw e;
  }
}

// Vehículos
export async function saveVehicleToFirestore(vehicle: TransportVehicle): Promise<void> {
  try {
    await persistEntity('vehiculos', vehicle.id, vehicle);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `vehiculos/${vehicle.id}`);
    throw e;
  }
}

export async function deleteVehicleFromFirestore(vehicleId: string): Promise<void> {
  try {
    await removeEntity('vehiculos', vehicleId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `vehiculos/${vehicleId}`);
    throw e;
  }
}

// Propuestas
export async function saveProposalToFirestore(proposal: Proposal): Promise<void> {
  try {
    await persistEntity('propuestas', proposal.id, proposal);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `propuestas/${proposal.id}`);
    throw e;
  }
}

export async function deleteProposalFromFirestore(proposalId: string): Promise<void> {
  try {
    await removeEntity('propuestas', proposalId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `propuestas/${proposalId}`);
    throw e;
  }
}

// Access and organization administration must be acknowledged before changing the UI.
async function persistAdministrativeEntity<T extends { tenantId: string }>(collectionName: string, id: string, data: T): Promise<void> {
  requireOnlineMutation('Conéctese para administrar organizaciones y accesos. El formulario se conserva.');
  const actor = auth.currentUser;
  if (!actor) throw new Error('Inicie sesión para administrar la organización.');
  const now = new Date().toISOString();
  const stored = { ...omitUndefined(data), updatedAt: now, updatedBy: actor.uid };
  const reference = doc(db, collectionName, id);
  const batch = writeBatch(db);
  batch.set(reference, stored, { merge: true });
  const auditId = crypto.randomUUID();
  batch.set(doc(db, 'auditoria', auditId), { id: auditId, tenantId: data.tenantId, actorId: actor.uid, entity: collectionName, entityId: id, action: 'update', createdAt: now });
  await batch.commit();
  await verifySavedRecord(reference, stored);
}

async function removeAdministrativeEntity(collectionName: string, id: string, tenantId?: string): Promise<void> {
  requireOnlineMutation('Conéctese para retirar organizaciones y accesos.');
  const actor = auth.currentUser;
  if (!actor) throw new Error('Inicie sesión para administrar la organización.');
  const reference = doc(db, collectionName, id);
  if (!tenantId) tenantId = (await getDocFromServer(reference)).data()?.tenantId;
  if (!tenantId) throw new Error('No se encontró el registro de esta organización.');
  const batch = writeBatch(db);
  const auditId = crypto.randomUUID();
  batch.delete(reference);
  batch.set(doc(db, 'auditoria', auditId), { id: auditId, tenantId, actorId: actor.uid, entity: collectionName, entityId: id, action: 'delete', createdAt: new Date().toISOString() });
  await batch.commit();
}

// Organizaciones / Tenants
export async function saveTenantToFirestore(tenant: Tenant): Promise<void> {
  try {
    await persistAdministrativeEntity('organizaciones', tenant.tenantId, tenant);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `organizaciones/${tenant.tenantId}`);
    throw e;
  }
}

export async function deleteTenantFromFirestore(tenantId: string): Promise<void> {
  try {
    await removeAdministrativeEntity('organizaciones', tenantId, tenantId);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `organizaciones/${tenantId}`);
    throw e;
  }
}

// Aprovisionamiento mínimo: la organización nace vacía y lista para onboarding.
export async function seedNewTenantInitialData(newTenant: Tenant): Promise<{ success: boolean; message: string }> {
  try {
    await persistAdministrativeEntity('organizaciones', newTenant.tenantId, newTenant);
    return {
      success: true,
      message: `Organización "${newTenant.name}" creada. Complete el onboarding para cargar su información real.`
    };
  } catch (error: any) {
    handleFirestoreError(error, OperationType.WRITE, `seed_tenant_${newTenant.tenantId}`);
    return {
      success: false,
      message: `Error al aprovisionar tenant: ${error?.message || String(error)}`
    };
  }
}

// Archivos Drive
export async function saveDriveFileToFirestore(file: DriveFileItem): Promise<void> {
  try {
    await persistEntity('archivos_drive', file.id, file);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `archivos_drive/${file.id}`);
    throw e;
  }
}

// Usuarios & Perfiles Políticos
export async function saveUserToFirestore(user: UserProfile): Promise<void> {
  try {
    await persistAdministrativeEntity('usuarios', user.uid, user);
  } catch (e) {
    handleFirestoreError(e, OperationType.WRITE, `usuarios/${user.uid}`);
    throw e;
  }
}

export async function deleteUserFromFirestore(uid: string): Promise<void> {
  try {
    await removeAdministrativeEntity('usuarios', uid);
  } catch (e) {
    handleFirestoreError(e, OperationType.DELETE, `usuarios/${uid}`);
    throw e;
  }
}

// ----------------------------------------------------
// REALTIME SUBSCRIPTIONS
// ----------------------------------------------------
export function subscribeToCollection<T>(
  collectionName: string,
  onData: (items: T[]) => void,
  _fallbackData: T[],
  tenantId?: string,
  additionalFilter?: { field: string; value: unknown },
  globalOrganizations = false
): () => void {
  if (!tenantId) {
    onData([]);
    return () => {};
  }

  const owner=auth.currentUser?.uid||'',started=Date.now();
  const health=(value:Partial<import('./dataSubscriptionHealth').SubscriptionHealth>)=>notifySubscriptionHealth({collection:collectionName,tenantId,userId:owner,state:'loading',...value});
  onData([]);health({state:'loading'});
  try {
    const colRef = globalOrganizations && collectionName === 'organizaciones' ? collection(db, collectionName) : additionalFilter
      ? query(collection(db, collectionName), where('tenantId', '==', tenantId), where(additionalFilter.field, '==', additionalFilter.value))
      : query(collection(db, collectionName), where('tenantId', '==', tenantId));
    const unsubscribe = onSnapshot(
      query(colRef,limit(10000)),
      (snapshot) => {
        if(auth.currentUser?.uid!==owner)return;
        health({state:snapshot.size>=10000?'partial':'ready',count:Math.min(snapshot.size,10000),durationMs:Date.now()-started});
        const items = snapshot.docs.slice(0,10000).map((d) => ({ id: d.id, ...d.data() } as T));
        onData(items);
      },
      (error) => {
        handleFirestoreError(error, OperationType.LIST, collectionName);
        health({state:'error',code:error.code});
      }
    );
    return unsubscribe;
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, collectionName);
    health({state:'error',code:'subscription-failed'});
    return () => {};
  }
}

export async function saveGrassrootsVoterToFirestore(voter: any): Promise<void> {
  try {
    await persistEntity('votantes_rasos', voter.id, voter);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `votantes_rasos/${voter.id}`);
    throw error;
  }
}

export async function saveCoordinationToFirestore(coordination: any): Promise<void> {
  try {
    await persistEntity('comites_coordinaciones', coordination.id, coordination);
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `comites_coordinaciones/${coordination.id}`);
    throw error;
  }
}

export async function saveWorkspaceEventToFirestore(tenantId: string, event: Record<string, unknown>): Promise<void> {
  const sourceId = String(event.id || crypto.randomUUID());
  const id = sourceId.startsWith(`${tenantId}--`) ? sourceId : `${tenantId}--${sourceId}`;
  await persistEntity('eventos_workspace', id, { ...event, id, sourceId, tenantId } as any);
}

export async function saveAiAnalysisToFirestore(tenantId: string, analysis: { type: string; title: string; content: string }): Promise<void> {
  const id = `${tenantId}--analisis-${crypto.randomUUID()}`;
  await persistEntity('analisis_ia', id, { ...analysis, id, tenantId, createdAt: new Date().toISOString() } as any);
}

// La demostración vive en una colección aislada. Nunca se mezcla con las
// colecciones operativas. Cada usuario administra únicamente su presentación.
export async function createDemoCollection(tenantId: string, profile: UserProfile): Promise<DemoBundle> {
  requireOnlineMutation('Conéctese para preparar la demostración compartida.');
  if (auth.currentUser?.uid !== profile.uid) throw new Error('Mantenga su sesión activa para cargar los datos de prueba.');
  const bundle = buildDemoBundle(tenantId, profile);
  await awaitServerAck(setDoc(doc(db, 'demo', bundle.id), omitUndefined(bundle)), 'cargar');
  await verifySavedRecord(doc(db,'demo',bundle.id),omitUndefined(bundle) as unknown as Record<string,unknown>);
  return bundle;
}

export async function deleteDemoCollection(tenantId: string, uid: string): Promise<void> {
  requireOnlineMutation('Conéctese para retirar la demostración compartida.');
  if (auth.currentUser?.uid !== uid) throw new Error('Solo puede retirar su propia demostración.');
  await awaitServerAck(deleteDoc(doc(db, 'demo', personalDemoId(tenantId, uid))), 'eliminar');
}

export const DEMO_SERVER_ACK_MS = 25_000;
/**
 * Firestore keeps a write pending (without rejecting) while the server does not confirm it, for example when the
 * daily write quota is exhausted. The demo panel must not stay in «Cargando…» forever: stop waiting and explain.
 */
export async function awaitServerAck(write: Promise<void>, action: 'cargar' | 'eliminar', timeoutMs = DEMO_SERVER_ACK_MS): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    await Promise.race([write, new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(
      `Firestore no confirmó la operación en ${Math.round(timeoutMs / 1000)} segundos, así que no se pudo ${action} el entorno de prueba. `
      + 'Lo más probable es que se haya agotado la cuota diaria de escrituras de Firestore o que la conexión sea inestable. '
      + 'Sus datos reales no se modificaron. Vuelva a intentarlo más tarde.')), timeoutMs); })]);
  } finally { if (timer) clearTimeout(timer); }
}

export function subscribeToDemoCollection(tenantId: string, uid: string, onData: (bundle: DemoBundle | null) => void, onError: (message: string) => void): () => void {
  return onSnapshot(doc(db, 'demo', personalDemoId(tenantId, uid)), snapshot => {
    const bundle = snapshot.exists() ? snapshot.data() as DemoBundle : null;
    onData(bundle?.kind === 'presentation' && bundle.isSynthetic === true ? prepareDemoPresentation(bundle) : null);
  }, error => { onData(null); onError(`No fue posible cargar su demostración: ${error.message}`); });
}
