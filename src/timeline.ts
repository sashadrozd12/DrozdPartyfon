import {duration,reserve,plannedTeardown,teardownReserve,returnBoundary} from './domain.ts'
import type {Job,Span,Day} from './model.ts'
import {midnight,offset} from './time.ts'
export const labels={load:'Загрузка', setup:'Монтаж', buffer:'Запас', wait:'Ожидание',show:'Ивент',tear:'Демонтаж',back:'Дорога и выгрузка',duty:'Дежурство'}
export type Phase=keyof typeof labels
export type Block=Span & {phase:Phase;reserveFor?:'setup'|'back'}
export const phases=(job:Job):Block[]=>{
  const blocks:Block[]=[]
  function add(phase:Phase,start:string,end:string,reserveFor?:Block['reserveFor']){
    if(start&&end&&start<end)blocks.push({phase,start,end,...reserveFor&&{reserveFor}})
  }
  const {load,setup,ready,start,end,assembly,duty,teardown}=job
  // An extra interval may have only one handle set while editing.
  const actual=assembly.filter(s=>s.start && s.start<s.end).sort((a,b)=>a.start.localeCompare(b.start))
  if(!assembly.length){
    add('load',load,setup)
    add('setup',setup||load,ready)
  }else{
    for(const span of actual){
      if(span.start<setup && span.end>setup){
        add('load',span.start,setup);add('setup',setup,span.end)
      }else add('setup',span.start,span.end)
    }
  }
  const until=ready?offset(ready,reserve(job)):''
  add('buffer',ready,until,'setup')
  // An early finish moves the start of waiting, just as a late finish does.
  let cursor=actual[0]?.end??until
  for(const s of actual.slice(1)){
    if(s.end<=cursor||s.start>=start)continue
    add('wait',cursor,s.start)
    cursor=s.end
  }
  add('wait',cursor,start)
  add('show',start,end)
  if(job.participation!=='setup'){
    const span=teardown??plannedTeardown(job)
    const split=returnBoundary(job,span)
    add('tear',span.start,split)
    add('back',split,span.end)
    const extra=teardownReserve(job)
    if(extra)add('buffer',span.end,offset(span.end,extra),'back')
  }
  if(duty)add('duty',duty.start,duty.end)
  return blocks.sort((a,b)=>a.start.localeCompare(b.start))
}
export function daily(job:Job,day:Day){
  const first=midnight(day),last=offset(first,1440)
  return phases(job).filter(s=>s.start<last&&s.end>first).map(s=>{
    const from=s.start<first?0:duration(first,s.start)
    const to=s.end>last?1440:duration(first,s.end)
    return {...s,from,to}
  })
}
