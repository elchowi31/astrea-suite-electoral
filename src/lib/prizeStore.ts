import {doc,runTransaction,serverTimestamp} from 'firebase/firestore';
import {db,auth} from './firebase';
import type {UserProfile} from '../types';
import type {Award} from './sorteappContract';
import type {Draw,Entry} from './rewardMap';
import {confirmableAward} from './prizeRoster';

export async function registerPrizeDelivery(user:UserProfile,draw:Draw,prize:Award,reference:string) {
  if(user.role!=='AdminGlobal'||auth.currentUser?.uid!==user.uid)throw new Error('Se requiere la sesión de administración global.');
  if(reference.trim().length>80)throw new Error('La referencia admite hasta 80 caracteres.');
  const parent=doc(db,'sorteos_bienestar',draw.id);
  const member=doc(parent,'participantes',prize.entryKey);
  // Un comprobante por unidad de premio, incluso al corregir o sustituir a un ganador.
  const receipt=doc(parent,'entregas',prize.prizeKey);
  return runTransaction(db,async tx=>{
    const [org,current,entry,existing]=await Promise.all([
      tx.get(doc(db,'organizaciones',draw.tenantId)),tx.get(parent),tx.get(member),tx.get(receipt),
    ]);
    if(auth.currentUser?.uid!==user.uid || org.data()?.active!==true || org.data()?.tenantId!==draw.tenantId)
      throw new Error('La sesión o la organización cambió.');
    if(!current.exists()||!entry.exists())throw new Error('El sorteo o la inscripción ya no están disponibles.');
    const award=confirmableAward(current.data() as Draw,entry.data() as Entry,draw,prize,existing.exists());
    tx.set(receipt,{...award,tenantId:draw.tenantId,drawId:draw.id,revision:draw.results!.revision,
      recordedBy:user.uid,deliveredAt:serverTimestamp(),reference:reference.trim()});
  });
}
