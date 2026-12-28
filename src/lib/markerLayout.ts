// Un texto vacío representa un punto GPS. Sin conteo ni rótulo se conserva el marcador del visor.
export function markerText(count?:string, label?:string) {
  if (count === undefined) return label || undefined;
  return Number(count) >= 2 ? count : '';
}

// El centro del círculo coincide con la coordenada que suministra cada capa.
// El tamaño depende del rótulo y nunca de la distancia entre dos ubicaciones.
export function markerDimensions(label:string) {
  const size = label ? 32 : 20;
  return {size, radius:size/2};
}

export const markerColor = (point:{color?:string;type:string})=>point.color ||
  (point.type==='import'?'#d97706':point.type==='leader'?'#059669':point.type==='member'?'#9333ea':'#2563eb');

export function badgeStyle(text:string,color:string,active=false) {
  const {size}=markerDimensions(text);
  return {
    display:'flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box' as const,
    width:size+'px',height:size+'px',backgroundColor:color,color:'white',
    fontSize:Math.max(9,Math.min(16,Math.floor((size-6)*1.6/Math.max(1,text.length))))+'px',fontWeight:'800',
    border:'3px solid white',borderRadius:'50%',boxShadow:'0 2px 8px #0009'+(active?',0 0 0 5px #22d3ee99':''),
  };
}
