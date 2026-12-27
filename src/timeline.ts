import {duration,plannedTeardown,returnBoundary,showEvent} from './domain.ts'
import {joinsSetup,joinsTeardown} from './model.ts'
import type {Job,Span,Day} from './model.ts'
import {dayOf,midnight,offset,pad} from './time.ts'
export const labels={load:'Загрузка', setup:'Монтаж',  wait:'Ожидание',show:'Ивент',tear:'Демонтаж',back:'Дорога и выгрузка',duty:'Дежурство'}
export type Phase=keyof typeof labels
export type Block=Span & {phase:Phase}
export function fullSchedule(job:Job){
  return phases({...job,participation:'both'})
}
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
export const calendarPhases=['load','setup','duty','tear','back'] as const
export function calendarPlan(job:Job){
  const blocks=phases(job).filter(b=>b.phase!=='wait'&&b.phase!=='show')
  // An incomplete personal shift gets a marker, never a bar filling the gap.
  const marks:string[]=[]
  if(joinsSetup(job)&&!job.assembly.length){
    if(!job.ready)marks.push(job.setup||job.load)
    if(!job.load&&!job.setup)marks.push(job.ready)
  }
  if(joinsTeardown(job)){
    const tear=job.teardown??plannedTeardown(job)
    if(!tear.end)marks.push(tear.start||job.warehouse)
  }
  if(!blocks.length&&!marks.some(Boolean)&&job.start&&!job.end&&job.participation!=='none')marks.push(job.start)
  const first=[blocks[0]?.start,...marks].filter(Boolean).sort()[0]
  return {job,blocks,marks:marks.filter(Boolean),first:first&&dayOf(first)}
}
export type CalendarPlan=ReturnType<typeof calendarPlan>
export function daily({blocks}:CalendarPlan,day:Day){
  const first=midnight(day),last=offset(first,1440)
  return blocks.filter(s=>s.start<last&&s.end>first).map(s=>{
    const start=s.start<first?first:s.start
    const end=s.end>last?last:s.end
    return {...s,start,end,from:duration(first,start),to:duration(first,end)}
  })
}
export function inDay(plans:CalendarPlan[],day:Day){
  return plans.flatMap(plan=>{
    const parts=daily(plan,day)
    const mark=plan.marks.find(t=>dayOf(t)===day)
    return parts.length||mark?[{job:plan.job,parts,mark}]:[]
  }).sort((a,b)=>a.job.load.localeCompare(b.job.load))
}
export type CalendarRow=ReturnType<typeof inDay>[number]
export function startOfWeek(plans:CalendarPlan[],today:Day){
  return plans.reduce((start,plan)=>plan.first&&plan.first<start&&daily(plan,today).length?plan.first:start,today)
}
export const clockTime=(minutes:number)=>pad(Math.floor(minutes/60))+':'+pad(minutes%60)
export function busyRanges(parts:CalendarRow['parts']){
  const runs:{from:number;to:number}[]=[]
  for(const {from,to} of parts){
    const last=runs.at(-1)
    if(last&&from<=last.to)last.to=Math.max(last.to,to)
    else runs.push({from,to})
  }
  return runs.map(({from,to})=>clockTime(from)+' – '+clockTime(to))
}
