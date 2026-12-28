import {strToU8} from 'fflate';
import {utils, write} from 'xlsx';

export const rel='http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const drawing='http://schemas.openxmlformats.org/drawingml/2006/';
const chart=drawing+'chart';
export const xml=(s:string)=>strToU8('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'+s);
const clean=(s:string)=>s.replace(/[^\t\n\r\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu,'');
export const escapeText=(v:string|number)=>clean(String(v))
  .replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
export const relationships=(entries:string[][])=>xml('<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'
  +entries.map(([id,type,target])=>'<Relationship Id="'+id+'" Type="'+rel+'/'+type+'" Target="'+target+'"/>').join('')+'</Relationships>');

export type ChartPoint = [label:string,value:number];
type ChartKind = 'grades'|'means'|'ages'|'counts'|'measure'|'percentage';
const seriesNames={grades:'Respuestas',means:'Promedio sobre 5',ages:'Personas',counts:'Respuestas',measure:'Valor',percentage:'% del total global'};

// Word utiliza la caché para mostrar el gráfico y el libro incrustado para «Editar datos».
// Ambos se construyen con los mismos pares agregados. Nunca se recibe una fila individual.
function workbook(points:ChartPoint[],kind:ChartKind) {
  const sheet=utils.aoa_to_sheet([['Categoría',seriesNames[kind]],...points]);
  sheet['!cols']=[{wch:46},{wch:22}];
  if(kind==='means')points.forEach((_,i)=>{sheet['B'+(i+2)].z='0.00';});
  if(kind==='percentage')points.forEach((_,i)=>{sheet['B'+(i+2)].z='0.0%';});
  const book=utils.book_new();
  utils.book_append_sheet(book,sheet,'Datos');
  return new Uint8Array(write(book,{bookType:'xlsx',type:'array',compression:true}));
}

function reference(points:ChartPoint[],values:boolean,format:string){
  const type=values?'num':'str',col=values?'B':'A';
  return '<c:'+type+'Ref><c:f>Datos!$'+col+'$2:$'+col+'$'+(points.length+1)+'</c:f><c:'+type+'Cache>'
    +(values?'<c:formatCode>'+format+'</c:formatCode>':'')+'<c:ptCount val="'+points.length+'"/>'
    +points.map(([name,value],i)=>'<c:pt idx="'+i+'"><c:v>'+escapeText(values?value:name)+'</c:v></c:pt>').join('')
    +'</c:'+type+'Cache></c:'+type+'Ref>';
}
const fill=(hex:string)=>'<a:solidFill><a:srgbClr val="'+hex+'"/></a:solidFill>';
const bar=(hex:string)=>'<c:spPr>'+fill(hex)+'<a:ln><a:noFill/></a:ln></c:spPr>';
const font=(bold:boolean)=>'<c:txPr><a:bodyPr/><a:lstStyle/><a:p><a:pPr><a:defRPr sz="1000" b="'+(bold?1:0)+'">'
  +fill('193653')+'<a:latin typeface="Calibri"/></a:defRPr></a:pPr><a:endParaRPr lang="es-CO"/></a:p></c:txPr>';

function chartXml(points:ChartPoint[],kind:ChartKind){
  const horizontal=kind!=='grades',means=kind==='means',share=kind==='percentage';
  const format=share?'0.0%':means?'0.00':kind==='measure'?(points.some(([,v])=>!Number.isInteger(v))?'#,##0.00':'#,##0'):'0';
  const colors=['B45330','D58B35','8395AC','2876AD','087D78'];
  const labels='<c:dLbls><c:numFmt formatCode="'+format+'" sourceLinked="0"/>'+font(true)
    +'<c:dLblPos val="outEnd"/><c:showLegendKey val="0"/><c:showVal val="1"/><c:showCatName val="0"/>'
    +'<c:showSerName val="0"/><c:showPercent val="0"/><c:showBubbleSize val="0"/></c:dLbls>';
  const series='<c:ser><c:idx val="0"/><c:order val="0"/><c:tx><c:v>'+seriesNames[kind]+'</c:v></c:tx>'
    +bar(kind==='ages'?'087D78':'2165A1')
    +(horizontal?'':colors.map((color,i)=>'<c:dPt><c:idx val="'+i+'"/>'+bar(color)+'</c:dPt>').join(''))
    +'<c:cat>'+reference(points,false,format)+'</c:cat><c:val>'+reference(points,true,format)+'</c:val></c:ser>';
  const ticks='<c:majorTickMark val="none"/><c:minorTickMark val="none"/><c:tickLblPos val="nextTo"/>'+font(false);
  const categories='<c:catAx><c:axId val="1"/><c:scaling><c:orientation val="'+(horizontal?'maxMin':'minMax')+'"/></c:scaling>'
    +'<c:delete val="0"/><c:axPos val="'+(horizontal?'l':'b')+'"/>'+ticks+'<c:crossAx val="2"/><c:crosses val="autoZero"/>'
    +'<c:lblAlgn val="ctr"/><c:lblOffset val="100"/><c:tickLblSkip val="1"/></c:catAx>';
  const maximum=Math.max(...points.map(p=>p[1]));
  // Reservar espacio para los valores al final de las barras, incluso si la media llega a 5.
  const limit=share?1.18:means?5.6:kind==='measure'?(maximum*1.42||1):Math.max(1,Math.ceil(maximum*1.16));
  const values='<c:valAx><c:axId val="2"/><c:scaling><c:orientation val="minMax"/>'
    +'<c:max val="'+limit+'"/><c:min val="0"/></c:scaling><c:delete val="0"/><c:axPos val="'+(horizontal?'b':'l')+'"/>'
    +'<c:majorGridlines><c:spPr><a:ln w="7620">'+fill('D5E1ED')+'</a:ln></c:spPr></c:majorGridlines>'
    +'<c:numFmt formatCode="'+(share?'0%':kind==='measure'?format:'0')+'" sourceLinked="0"/>'+ticks+'<c:crossAx val="1"/><c:crosses val="'+(horizontal?'max':'autoZero')+'"/>'
    +'<c:crossBetween val="between"/>'+(share?'<c:majorUnit val="0.2"/>':means||kind!=='measure'&&maximum<6?'<c:majorUnit val="1"/>':'')+'</c:valAx>';
  return xml('<c:chartSpace xmlns:c="'+chart+'" xmlns:a="'+drawing+'main" xmlns:r="'+rel+'"><c:lang val="es-CO"/>'
    +'<c:chart><c:autoTitleDeleted val="1"/><c:plotArea><c:layout/><c:barChart><c:barDir val="'+(horizontal?'bar':'col')+'"/>'
    +'<c:grouping val="clustered"/><c:varyColors val="0"/>'+series+labels+'<c:gapWidth val="62"/><c:axId val="1"/><c:axId val="2"/>'
    +'</c:barChart>'+categories+values+'</c:plotArea><c:plotVisOnly val="1"/></c:chart>'
    +'<c:spPr><a:noFill/><a:ln><a:noFill/></a:ln></c:spPr><c:externalData r:id="rId1"><c:autoUpdate val="0"/></c:externalData></c:chartSpace>');
}

export function createReportCharts(){
  const parts:Record<string,Uint8Array>={},links:string[][]=[],types:string[]=[];
  function draw(kind:ChartKind,title:string,rows:ChartPoint[]){
    if(!rows.length)return '';
    // Impresión recibe puntos porcentuales. Word y su libro nativo usan fracciones.
    const points:ChartPoint[]=rows.map(([label,value])=>[clean(label),kind==='percentage'?value/100:value]);
    const id=links.length+1, target='charts/chart'+id+'.xml', file='embeddings/datos'+id+'.xlsx';
    const rid='rIdChart'+id;
    links.push([rid,'chart',target]);
    types.push('<Override PartName="/word/'+target+'" ContentType="application/vnd.openxmlformats-officedocument.drawingml.chart+xml"/>');
    parts['word/'+target]=chartXml(points,kind);
    parts['word/charts/_rels/chart'+id+'.xml.rels']=relationships([['rId1','package','../'+file]]);
    parts['word/'+file]=workbook(points,kind);
    // Gráfico en línea dentro del ancho de texto de 6,5 pulgadas. La altura crece con las categorías.
    const height=kind==='grades'?158:Math.max(115,50+rows.length*(kind==='percentage'?32:22));
    return '<w:p><w:pPr><w:spacing w:before="40" w:after="100" w:line="240" w:lineRule="auto"/><w:jc w:val="center"/></w:pPr>'
      +'<w:r><w:drawing><wp:inline xmlns:wp="'+drawing+'wordprocessingDrawing" xmlns:a="'+drawing+'main" xmlns:c="'+chart+'">'
      +'<wp:extent cx="5943600" cy="'+height*12700+'"/><wp:docPr id="'+id+'" name="Gráfica '+id+'" descr="'+escapeText(title)+'"/>'
      +'<a:graphic><a:graphicData uri="'+chart+'"><c:chart r:id="'+rid+'"/></a:graphicData></a:graphic></wp:inline></w:drawing></w:r></w:p>';
  }
  return {parts,links,types,draw};
}
