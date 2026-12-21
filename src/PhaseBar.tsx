import {labels, type Block} from './timeline.ts'
import {timeOf} from './time.ts'
import './phases.css'

type Part = Block & {from:number; to:number}
type Props = {parts:Part[]; max:number; vertical?:boolean; captions?:boolean; confirmed?:boolean}

// One background per continuous run avoids hairlines from fractional pixel
// rounding and lets the browser blend the actual (already muted) colors.
const paint = (part:Part) => 'var(--phase-'+(part.reserveFor==='back'?'back-buffer':part.phase)+')'
function fill(run:Part[],vertical:boolean){
  if(run.length===1)return paint(run[0])
  const first=run[0].from, length=run.at(-1)!.to-first
  const stops:string[]=[]
  for(let i=1;i<run.length;i++){
    const a=run[i-1], b=run[i]
    const at=(b.from-first)*100/length+'%'
    const edge='min(16px, '+Math.min(a.to-a.from,b.to-b.from)*30/length+'%)'
    stops.push(paint(a)+' calc('+at+' - '+edge+')',paint(b)+' calc('+at+' + '+edge+')')
  }
  return 'linear-gradient('+(vertical?'to bottom':'to right')+', '+stops.join(', ')+')'
}

export function PhaseBar({parts,max,vertical=false,captions=false,confirmed=false}:Props){
  if(!(max>0))return null
  const runs:Part[][]=[]
  const duties:Part[]=[]
  for(const part of parts){
    if(!(part.to>part.from))continue
    // A duty can fall inside the show. It must not split the main gradient.
    if(part.phase==='duty'){duties.push(part);continue}
    const previous=runs.at(-1)
    if(previous && previous.at(-1)!.to===part.from)previous.push(part)
    else runs.push([part])
  }
  const box=(from:number,to:number)=>vertical
    ?{top:from*100/max+'%',height:(to-from)*100/max+'%'}
    :{left:from*100/max+'%',width:(to-from)*100/max+'%'}
  return <span className={'phase-bar'+(confirmed?' is-final':'')+(vertical?' vertical':'')}>
    {runs.map((run,i)=><span key={i} className="phase-run"
      style={{...box(run[0].from,run.at(-1)!.to),background:fill(run,vertical)}}/>)}
    {parts.map(({from,to,start,end,phase,reserveFor},i)=>
      phase!=='duty' && to>from && <span key={i} className={'segment phase-'+phase} data-reserve-for={reserveFor}
        title={labels[phase]+' · '+timeOf(start)+'–'+timeOf(end)} style={box(from,to)}>
        {captions&&!vertical&&phase!=='wait'&&<span>{labels[phase]}</span>}
      </span>)}
    {duties.map(({from,to,start,end},i)=><span key={i}
      className={'segment phase-duty'+(runs.length?' overlay':'')} style={box(from,to)}
      title={labels.duty+' · '+timeOf(start)+'–'+timeOf(end)}/>)}
  </span>
}
