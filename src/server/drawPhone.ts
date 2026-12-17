import {createHash} from 'node:crypto';

// Reserva el mismo celular para los dos canales sin publicar el dato.
export function drawPhoneKey(drawId:string,raw?:string){
  const digits=raw?.replace(/\D/g,'');
  if(!digits||!/^(57)?3\d{9}$/.test(digits))return;
  return createHash('sha256').update(drawId+'/57'+digits.slice(-10)).digest('hex');
}
