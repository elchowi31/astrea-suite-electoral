import {fetchLatestBaileysVersion,fetchLatestWaWebVersion,type AuthenticationCreds,type WAVersion} from '@whiskeysockets/baileys';

// The version bundled with rc14 can be refused (405) before the first QR.
// Only accept a numeric protocol tuple. Do not load or execute remote code.
type VersionLookup=()=>Promise<{isLatest:boolean;version:WAVersion}>;
const baseline:WAVersion=[2,3000,1058448691];
let cached:{until:number;version:WAVersion}|undefined;
export async function whatsappVersion(refresh=false,lookup?:VersionLookup):Promise<WAVersion>{
 if(!lookup&&!refresh&&cached&&cached.until>Date.now())return cached.version;
 const read=lookup||(refresh?()=>fetchLatestWaWebVersion({signal:AbortSignal.timeout(4500)}):()=>fetchLatestBaileysVersion());
 let timer:ReturnType<typeof setTimeout>|undefined;
 try{
  const result=await Promise.race([read(),new Promise<null>(resolve=>{timer=setTimeout(()=>resolve(null),5000);})]);
  if(result?.isLatest){
   const [major,minor,revision]=result.version;
   if(major===2&&minor===3000&&Number.isSafeInteger(revision)&&revision>=baseline[2]&&revision<2147483648){
    if(!lookup)cached={version:result.version,until:Date.now()+3600000};
    return result.version;
   }
  }
 }catch{/* A failed lookup must not prevent a bounded pairing attempt. */}
 finally{clearTimeout(timer);}
 return lookup?baseline:cached?.version||baseline;
}

/** Baileys web pairing emits a signed account in pair-success, but does not set
 * creds.registered. requestPairingCode already sets creds.me before approval.
 * A phone identity alone is therefore not sufficient to resume a login.
 * See Baileys v7.0.0-rc14 socket.ts / configureSuccessfulPairing. */
export function hasPairedWhatsappIdentity(creds:Pick<AuthenticationCreds,'me'|'account'>):boolean{
 return !!(creds.me?.id&&creds.account?.accountSignature?.length&&creds.account?.deviceSignature?.length);
}
