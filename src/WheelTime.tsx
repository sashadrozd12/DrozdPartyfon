import {useEffect,useRef,useState,type PointerEvent} from 'react'
import {createPortal} from 'react-dom'
import {X} from 'lucide-react'
import {minskToday,pad,weekDay} from './time'
import {wheelStamp,type TrackPoint} from './track'

const dayAt=(day:number)=>new Date(day*86400000).toISOString().slice(0,10)
function Wheel({label,value,step=1,cycle,change}:{label:string;value:number;step?:number;cycle?:number;change:(n:number)=>void}){
  const drag=useRef<{at:number;value:number}|undefined>(undefined)
  const norm=(n:number)=>cycle?((n%cycle)+cycle)%cycle:n
  const display=(n:number)=>{
    if(cycle)return pad(norm(n))
    const d=dayAt(n)
    return weekDay(d)+' '+d.slice(8)+'.'+d.slice(5,7)
  }
  function axis(e:PointerEvent){
    const r=e.currentTarget.getBoundingClientRect()
    const x=e.clientX-r.left-r.width/2,y=e.clientY-r.top-r.height/2
    return [y,-x,-y,x][Number(document.documentElement.dataset.angle)/90]
  }
  const adjust=(n:number)=>change(norm(value+step*n))
  return <div role="spinbutton" tabIndex={0} aria-label={label} aria-valuenow={value} aria-valuetext={display(value)}
    className="wheel" onKeyDown={e=>{
      const by=({ArrowUp:1,ArrowDown:-1,PageUp:30,PageDown:-30} as Record<string,number>)[e.key]
      if(by){e.preventDefault();adjust(by)}
    }}
    onWheel={e=>{if(e.deltaY)adjust(Math.sign(e.deltaY))}}
    onPointerDown={e=>{
      if(!e.isPrimary||e.button!==0)return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current={at:axis(e),value}
    }}
    onPointerMove={e=>{
      if(drag.current&&e.currentTarget.hasPointerCapture(e.pointerId))
        change(norm(drag.current.value+Math.round((drag.current.at-axis(e))/40)*step))
    }}
    onPointerUp={e=>{
      if(!drag.current||!e.currentTarget.hasPointerCapture(e.pointerId))return
      if(Math.abs(drag.current.at-axis(e))<5)adjust(Math.round(axis(e)/40))
      drag.current=undefined
    }} onLostPointerCapture={()=>drag.current=undefined}>
    {[-1,0,1].map(n=><span key={n}>{display(value+n*step)}</span>)}
  </div>
}

export function WheelTime({point,close,apply}:{point:TrackPoint;close:()=>void;apply:(v:string)=>void}){
  const initial=point.value||point.near||point.min||point.max||minskToday()+'T00:00'
  const [day,setDay]=useState(Date.parse(initial.slice(0,10)+'T00:00Z')/86400000)
  const [hour,setHour]=useState(+initial.slice(11,13))
  const [minute,setMinute]=useState(+initial.slice(14,15)*10)
  const result=wheelStamp(dayAt(day),hour,minute,point.after)
  useEffect(()=>{
    const escape=(e:KeyboardEvent)=>{if(e.key==='Escape'){e.stopPropagation();close()}}
    window.addEventListener('keydown',escape,true)
    return ()=>window.removeEventListener('keydown',escape,true)
  },[close])
  return createPortal(<div className="shade wheel-shade" onClick={close}>
    <section className="prefs wheel-dialog" role="dialog" aria-modal="true" aria-label={point.label} onClick={e=>e.stopPropagation()}>
      <header><h2>{point.label}</h2><button type="button" className="icon-btn" aria-label="Закрыть" onClick={close}><X/></button></header>
      <div className="wheels">
        <Wheel value={day} label="День" change={setDay}/>
        <Wheel value={hour} label="Часы" cycle={24} change={setHour}/>
        <Wheel value={minute} label="Минуты" cycle={60} step={10} change={setMinute}/>
      </div>
      <footer>{point.value&&<button type="button" className="btn" onClick={()=>apply('')}>Очистить</button>}
        <b>{result.slice(8,10)}.{result.slice(5,7)} · {result.slice(11)}</b>
        <button type="button" className="btn primary" onClick={()=>apply(result)}>Применить</button></footer>
    </section>
  </div>,document.getElementById('root')!)
}
