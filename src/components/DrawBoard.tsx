import React,{useEffect,useRef,useState} from 'react';
import {Radio,Ticket,Trophy} from 'lucide-react';
import './DrawBoard.css';

type Props={
  digits:string;mode:'ticket'|'preview'|'live'|'drawn'|'waiting';
  quantity?:number;
};
const colors=['coral','sun','mint','lilac'];
const drum='7082541963';

function Ball({digit,index,delay}:{digit:string;index:number;delay:number;key?:string}){
  return <span className={'db-ball '+(digit?'db-'+colors[index]:'db-empty')}
    style={{'--lag':delay+'ms'} as React.CSSProperties} aria-hidden="true">
    {digit?<span className="db-window"><span className="db-drum">
      {Array.from(drum+digit,(n,i)=><span key={i}>{n}</span>)}
    </span></span>:<span>?</span>}
  </span>;
}

// Todos los números provienen del servidor, salvo el ensayo local rotulado.
// Las bolas solo animan la presentación y nunca determinan el resultado.
export function DrawBoard({digits,mode,quantity=1}:Props){
  const count=digits.length;
  const previous=useRef(0);
  const [settled,setSettled]=useState(0);
  useEffect(()=>{
    if(!count){previous.current=0;setSettled(0);return;}
    const added=Math.max(1,count-previous.current);
    previous.current=count;
    const timer=window.setTimeout(()=>setSettled(count),
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:1300+Math.min(3,added-1)*320);
    return ()=>window.clearTimeout(timer);
  },[count]);
  const round=Math.max(0,Math.ceil(count/4)-1);
  const current=digits.slice(round*4,round*4+4),complete=current.length===4;
  const finished=complete&&settled===count;
  const ticket=mode==='ticket',preview=mode==='preview';
  const heading=ticket?'Tu número de participación':preview?'Ensayo · sin participantes':
    mode==='waiting'?'Sala del sorteo':mode==='drawn'&&finished?'Resultado final':'Sorteo en vivo';
  return <div className="db-stage">
    <div className="db-head">
      {ticket?<Ticket size={17}/>:mode==='drawn'?<Trophy size={17}/>:<Radio size={17}/>}
      <strong>{heading}</strong>
    </div>
    {quantity>1&&<p className="db-caption">Premio {round+1} de {quantity}</p>}
    <div className="db-balls" key={round}>
      {colors.map((_,i)=><Ball key={i+':'+(current[i]||'-')} index={i} digit={current[i]||''}
        delay={Math.max(0,i+round*4-previous.current)*320}/>)}
    </div>
    {finished&&<div className="db-confetti" aria-hidden="true">
      {Array.from({length:24},(_,i)=><i key={i} style={{left:(i*37%100)+'%',animationDelay:(i%7)*.065+'s'}}/>)}
    </div>}
    <p className="db-caption" role="status" aria-live="polite">
      {finished?(ticket?'Tu número es ':preview?'Número de prueba ': 'Número ganador ')+'#'+current:
        !count?(ticket?'Asignando tu número…':preview?'Pulsa para probar cada cifra':'Esperando la primera cifra…'):
        count!==settled?'Girando…':'Cifra '+current.length+' de 4 · '+current.split('').join(' ')}
    </p>
    {round>0&&<p className="db-previous">Anteriores · {digits.slice(0,round*4).match(/.{4}/g)?.map(n=>'#'+n).join(' · ')}</p>}
  </div>;
}
