import {duration,plannedTeardown,returnBoundary,showEvent} from './domain.ts'
import {joinsSetup,joinsTeardown} from './model.ts'
import type {Job,Span,Day} from './model.ts'
import {midnight,offset} from './time.ts'
export const labels={load:'Загрузка', setup:'Монтаж',  wait:'Ожидание',show:'Ивент',tear:'Демонтаж',back:'Дорога и выгрузка',duty:'Дежурство'}
export type Phase=keyof typeof labels
export type Block=Span & {phase:Phase}
export const phases=(job:Job):Block[]=>{
  const blocks:Block[]=[]
  function add(phase:Phase,start:string,end:string){
    if(start&&end&&start<end)blocks.push({phase,start,end})
  }
  const {load,setup,ready,start,end,assembly,duty,teardown}=job
  // An extra interval may have only one handle set while editing.
  if(joinsSetup(job)){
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
    let cursor=actual[0]?.end??ready
    for(const s of actual.slice(1)){
      if(s.end<=cursor||s.start>=start)continue
      add('wait',cursor,s.start)
      cursor=s.end
    }
    if(showEvent(job))add('wait',cursor,start)
  }
  if(showEvent(job))add('show',start,end)
  if(joinsTeardown(job)){
    const span=teardown??plannedTeardown(job)
    const split=returnBoundary(job,span)
    add('tear',span.start,split)
    add('back',split,span.end)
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
