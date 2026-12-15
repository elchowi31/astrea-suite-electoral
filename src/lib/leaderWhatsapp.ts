/** Colombia's local mobile format is equivalent to +57; other countries need their country code. */
export function leaderWhatsapp(value:unknown){
 if(typeof value!=='string')return '';
 let digits=value.replace(/[+\s().-]/g,'');if(/^00/.test(digits))digits=digits.slice(2);
 if(/^3\d{9}$/.test(digits))digits='57'+digits;
 return /^\d{8,15}$/.test(digits)?digits:'';
}
export function leaderName(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z\s]/g,' ').replace(/\s+/g,' ').trim();}
