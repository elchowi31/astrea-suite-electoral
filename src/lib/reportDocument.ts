import {zipSync} from 'fflate';
import {createReportCharts, escapeText, rel, relationships, xml} from './surveyReportCharts';
import {PLATFORM,signature,type ReportContext} from './pageReportModel';

// WordprocessingML compartido por todos los módulos de la plataforma.
const word = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
const run = (s:string|number, props='') => '<w:r>'+props+'<w:t xml:space="preserve">'+escapeText(s)+'</w:t></w:r>';
const p = (s:string, style='Normal',keepNext=false) => '<w:p><w:pPr><w:pStyle w:val="'+style+'"/>'
  +(keepNext?'<w:keepNext/>':'')+'</w:pPr>'+run(s)+'</w:p>';

function style(id:string,name:string,size:number,color:string,before:number,after:number,headingLevel?:number){
  const title=headingLevel!==undefined;
  return '<w:style w:type="paragraph" w:styleId="'+id+'"'+(id==='Normal'?' w:default="1"':'')+'>'
    +'<w:name w:val="'+name+'"/>'+(id!=='Normal'?'<w:basedOn w:val="Normal"/>':'')+'<w:qFormat/><w:pPr>'
    +(title?'<w:keepNext/><w:keepLines/>':'')+'<w:spacing w:before="'+before+'" w:after="'+after+'" w:line="260" w:lineRule="auto"/>'
    +(title&&id!=='Title'?'<w:outlineLvl w:val="'+headingLevel+'"/>':'')+'</w:pPr>'
    +'<w:rPr><w:rFonts w:ascii="Times New Roman" w:hAnsi="Times New Roman"/>'+(title?'<w:b/>':'')
    +'<w:color w:val="'+color+'"/><w:sz w:val="'+size+'"/><w:lang w:val="es-CO"/></w:rPr></w:style>';
}
const styles='<w:styles xmlns:w="'+word+'">'
  +style('Normal','Normal',24,'1C324A',0,110)+style('Title','Title',38,'113F70',0,80,-1)
  +style('Heading1','heading 1',30,'124F86',210,90,0)+style('Heading2','heading 2',23,'174671',160,80,1)
  +style('Note','Nota',21,'415A73',80,90)+style('Cell','Celda',20,'1C324A',0,0)+'</w:styles>';

const borders=['top','left','bottom','right','insideH','insideV'].map(edge=>{
  const inside=edge.startsWith('inside');
  return '<w:'+edge+' w:val="single" w:sz="'+(inside?6:8)+'" w:space="0" w:color="'+(inside?'91AAC1':'50779A')+'"/>';
}).join('');

// Ancho útil de una página carta con márgenes de 2,54 cm, en veinteavos de punto.
function table(widths:number[],head:string[],rows:(number|string)[][]){
  const grid=widths.map(w=>'<w:gridCol w:w="'+w+'"/>').join('');
  const margins=['top','left','bottom','right'].map(edge=>'<w:'+edge+' w:w="65" w:type="dxa"/>').join('');
  const body=[head,...rows].map((row,i)=>{
    const fill=i===0?'174F83':i%2?'EAF2FA':'F7FAFD';
    const keepNext=i===0||(rows.length<=8&&i<rows.length&&row.every(v=>String(v).length<=100));
    const cells=row.map((v,j)=>'<w:tc><w:tcPr><w:tcW w:w="'+widths[j]+'" w:type="dxa"/>'
      +'<w:shd w:val="clear" w:fill="'+fill+'"/><w:vAlign w:val="center"/></w:tcPr>'
      +'<w:p><w:pPr><w:pStyle w:val="Cell"/>'+(keepNext?'<w:keepNext/>':'')
      +'<w:jc w:val="'+(j?'right':'left')+'"/></w:pPr>'
      +run(v,i?'':'<w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>')+'</w:p></w:tc>').join('');
    return '<w:tr><w:trPr><w:cantSplit/>'+(i===0?'<w:tblHeader/>':'')+'</w:trPr>'+cells+'</w:tr>';
  }).join('');
  return '<w:tbl><w:tblPr><w:tblW w:w="9360" w:type="dxa"/><w:tblBorders>'+borders+'</w:tblBorders><w:tblLayout w:type="fixed"/>'
    +'<w:tblCellMar>'+margins+'</w:tblCellMar></w:tblPr><w:tblGrid>'+grid+'</w:tblGrid>'+body+'</w:tbl>';
}

export type ReportWriter={p:typeof p;table:typeof table;draw:ReturnType<typeof createReportCharts>['draw']};
export function wordDocument(context:ReportContext,compose:(writer:ReportWriter)=>string):Uint8Array{
  const charts=createReportCharts();
  const body=compose({p,table,draw:charts.draw});
  return zipSync({
    ...charts.parts,
    '[Content_Types].xml':xml('<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
      +'<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
      +'<Default Extension="xlsx" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"/>'
      +charts.types.join('')
      +['document','styles','footer'].map(part=>'<Override PartName="/word/'+part+'.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.'
        +(part==='document'?'document.main':part)+'+xml"/>').join('')+'</Types>'),
    '_rels/.rels':relationships([['rId1','officeDocument','word/document.xml']]),
    'word/_rels/document.xml.rels':relationships([['rId1','styles','styles.xml'],['rId2','footer','footer.xml'],...charts.links]),
    'word/styles.xml':xml(styles),
    'word/footer.xml':xml('<w:ftr xmlns:w="'+word+'"><w:p><w:pPr><w:pStyle w:val="Note"/><w:pBdr><w:top w:val="single" w:sz="10" w:space="4" w:color="174F83"/></w:pBdr><w:spacing w:before="0" w:after="0"/></w:pPr>'
      +run(PLATFORM,'<w:rPr><w:b/><w:color w:val="174F83"/><w:sz w:val="23"/></w:rPr>')+run('   ·   '+context.module)+'</w:p><w:p><w:pPr><w:pStyle w:val="Note"/><w:jc w:val="right"/></w:pPr>'
      +run(signature(context)+'    •    Página ','<w:rPr><w:sz w:val="17"/></w:rPr>')+'<w:fldSimple w:instr="PAGE"/>'+run(' de ')+'<w:fldSimple w:instr="NUMPAGES"/></w:p></w:ftr>'),
    'word/document.xml':xml('<w:document xmlns:w="'+word+'" xmlns:r="'+rel+'"><w:body>'+body
      +'<w:sectPr><w:footerReference w:type="default" r:id="rId2"/><w:pgSz w:w="12240" w:h="15840"/>'
      +'<w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="720" w:footer="480" w:gutter="0"/>'
      +'</w:sectPr></w:body></w:document>'),
  });
}
