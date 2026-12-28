// Los registros ya llegan contados por ubicación. Aquí solo se desplazan sus rótulos
// en la pantalla, sin modificar el GPS usado para seleccionar, abrir fichas o navegar.
type Pixel = {x:number; y:number};
type Anchor = Pixel & {id:string};
export const BADGE_SIZE = 32;

/** Índice de posiciones ya ocupadas para evitar comparar cada marcador con todos los demás. */
function occupiedPositions(step:number) {
  const cells = new Map<string,Anchor[]>();
  const cell = (v:number)=>Math.floor(v / step);
  return {
    add(p:Anchor) {
      const key = cell(p.x) + ':' + cell(p.y);
      const bin = cells.get(key);
      if (bin) bin.push(p);
      else cells.set(key,[p]);
    },
    collision(p:Pixel) {
      const x = cell(p.x), y = cell(p.y);
      for (let i=x-1;i<=x+1;i++) for (let j=y-1;j<=y+1;j++) {
        const match = cells.get(i+':'+j)?.find(q=>(p.x-q.x)**2+(p.y-q.y)**2 < step**2-1e-6);
        if (match) return match;
      }
    },
  };
}

/** Las claves son siempre los identificadores de los puntos, incluso si dos GPS caen en un solo píxel. */
export function markerLayout(anchors:Anchor[],width:number,height:number) {
  const visible = anchors.filter(p=>p.x>=0 && p.y>=0 && p.x<=width && p.y<=height)
    .sort((a,b)=>a.x-b.x || a.y-b.y || (a.id<b.id?-1:a.id>b.id?1:0));
  const regular = arrange(visible,width,height,BADGE_SIZE,38,4);
  // Al alejar el mapa puede haber más rótulos que espacio. Probar con rótulos
  // compactos antes de sugerir zoom. En ambos tamaños se conserva cada registro.
  if (!regular.crowded) return regular;
  const compact = arrange(visible,width,height,24,28,6);
  return compact.hidden < regular.hidden ? compact : regular;
}

function arrange(visible:Anchor[],width:number,height:number,size:number,step:number,rings:number) {
  const half = size / 2 + 2;
  const offsets = new Map<string,Pixel>();
  const originals = occupiedPositions(step);
  const preferred = new Map<string,Pixel>();
  // Si dos lecturas están casi juntas, separarlas hacia ambos lados deja visible su origen.
  for (const p of visible) {
    const q = originals.collision(p);
    if (!q) { originals.add(p); continue; }
    const distance = Math.hypot(p.x-q.x,p.y-q.y);
    const shift = ((distance < size ? size+16 : step) - distance) / 2;
    const x = distance ? (p.x-q.x)/distance * shift : shift;
    const y = distance ? (p.y-q.y)/distance * shift : 0;
    if (!preferred.has(q.id)) preferred.set(q.id,{x:-x,y:-y});
    preferred.set(p.id,{x,y});
  }
  const placed = occupiedPositions(step);
  let hidden = 0;
  const full = new Set<string>();
  // Dar prioridad a los puntos aislados. Limitar la búsqueda para impedir que un
  // rótulo termine en otro barrio cuando hay más puntos que espacio en pantalla.
  for (const p of visible) if (!preferred.has(p.id)) placed.add(p);
  for (const p of visible) {
    const desired = preferred.get(p.id);
    if (!desired) continue;
    const pixel = p.x+':'+p.y;
    if (full.has(pixel)) { hidden++; continue; }
    const tryPlace = (dx:number,dy:number)=>{
      const q = {id:p.id,x:p.x+dx,y:p.y+dy};
      if (q.x<half || q.x>width-half || q.y<half || q.y>height-half || placed.collision(q)) return false;
      placed.add(q);
      offsets.set(p.id,{x:dx,y:dy});
      return true;
    };
    if (tryPlace(desired.x,desired.y)) continue;
    const angle = Math.atan2(desired.y,desired.x);
    let found = false;
    for (let ring=1;ring<=rings && !found;ring++) {
      const radius = ring*step+1;
      for (let i=0;i<12*ring && !found;i++) {
        const a = angle+Math.PI*i/(6*ring);
        found = tryPlace(radius*Math.cos(a),radius*Math.sin(a));
      }
    }
    if (!found) {
      hidden++;
      full.add(pixel);
    }
  }
  return {offsets,size,hidden,crowded:hidden>0};
}

export const markerColor = (point:{color?:string;type:string})=>point.color ||
  (point.type==='import'?'#d97706':point.type==='leader'?'#059669':point.type==='member'?'#9333ea':'#2563eb');

export function badgeStyle(text:string,color:string,active=false,size=text ? BADGE_SIZE : 20) {
  return {
    display:'flex',alignItems:'center',justifyContent:'center',boxSizing:'border-box' as const,
    width:size+'px',height:size+'px',backgroundColor:color,color:'white',
    fontSize:Math.max(9,Math.min(16,Math.floor((size-6)*1.6/Math.max(1,text.length))))+'px',fontWeight:'800',
    border:'3px solid white',borderRadius:'50%',boxShadow:'0 2px 8px #0009'+(active?',0 0 0 5px #22d3ee99':''),
  };
}
