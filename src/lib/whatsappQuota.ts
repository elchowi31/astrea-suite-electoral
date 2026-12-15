// The shared AI Studio database can reach a daily quota independently of rate limits.
export const dailyQuotaMessage='Firestore agotó la cuota diaria de escrituras. Conserve las referencias y espere a que se renueve la cuota antes de reanudar. No repita las solicitudes.';
export function dailyWriteLimit(problem:unknown):boolean{
 const detail=typeof problem==='string'?problem:problem instanceof Error?problem.message:'';
 return /(?:free\s+)?daily\s+(?:document\s+)?write\s+(?:units|operations)|writes?\s+per\s+(?:project\s+per\s+)?day|writes?perday|cuota diaria de escrituras/i.test(detail);
}
