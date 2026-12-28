import {useEffect,useMemo,useRef,useState} from 'react'
import {BriefcaseBusiness,ChevronDown,ChevronLeft,ChevronRight,Columns3,Grid2X2,MapPin,Plus,Rows3} from 'lucide-react'
import type {Day,Job} from './model'
import {addDays,floorTime,summary} from './domain'
import {dateOf,dayOf,days,monthStart,numberOf,offset,pad,rangeLabel,shiftMonth,timeOf,weekDay,minskNow,minute} from './time'
import {busyRanges,calendarPhases,calendarPlan,clockTime,inDay,labels,startOfWeek,type CalendarPlan,type CalendarRow} from './timeline'
import {PhaseBar} from './PhaseBar'
import {SingleDay} from './SingleDay'
import './calendar.css'
import {usePreference} from './preferences'

type View='week'|'day'|'month'|'columns'
type Props={jobs:Job[];today:Day;onOpen:(job:Job)=>void;onAdd:()=>void;onSave:(jobs:Job[])=>Promise<void>}
const ticks=Array.from({length:13},(_,i)=>i*2)
const percent=(n:number)=>n/14.4+'%'
const dayMonth=(day:Day)=>day.slice(8)+'.'+day.slice(5,7)
// Reserve the minimum width of crowded days before sharing the rest of the
// week. Use the same seven-day window when switching to the longer strip.
function dayWidth(plans:CalendarPlan[],anchor:Day){
  const crowded=days(anchor,7).map(d=>inDay(plans,d).length).filter(n=>n>1).sort((a,b)=>b-a)
  const widths=['(100% - var(--axis-width)) / 7']
  let lanes=0
  for(const [i,count] of crowded.slice(0,6).entries()){
    lanes+=count
    widths.push(`(100% - var(--axis-width) - var(--lane) * ${lanes} - ${i+1}px) / ${6-i}`)
  }
  return `min(${widths.join(', ')})`
}
function Timeline({row,open,vertical=false}:{row:CalendarRow;open:(job:Job)=>void;vertical?:boolean}){
  const {job,parts,mark}=row
  if(!parts.length){
    return <button className="schedule-item partial" onClick={()=>open(job)}>
      <span className="job-label"><MapPin/><b>{job.venue}</b><small>{mark?timeOf(mark)+' · ':''}Неполный план</small></span>
    </button>
  }
  const from=parts[0].from
  const ranges=busyRanges(parts)
  const range=ranges.join(' · ')
  return <button className="schedule-item" onClick={()=>open(job)} aria-label={job.venue+' '+range}>
    <span className="job-label" style={vertical?{top:'min('+percent(from)+', 100% - 52px)'}:{left:percent(Math.min(from,940)),right:'2px'}}>
      <MapPin size={13}/><b>{job.venue}</b><small title={range}>{vertical?ranges.join('\n'):range}</small>
    </span>
    <span className="bars">
      <PhaseBar parts={parts} max={1440} vertical={vertical} captions/>
    </span>
  </button>
}
function DayDetails({rows,onOpen,onAdd,onSave}:{rows:CalendarRow[]}&Pick<Props,'onOpen'|'onSave'|'onAdd'>){
  const [draft,setDraft]=useState<Job>()
  const [error,setError]=useState('')
  const [saving,setSaving]=useState(false)
  async function save(){
    if(!draft?.duty)return
    if(draft.assembly.some(s=>s.start<draft.duty!.end&&s.end>draft.duty!.start)){
      setError('Дежурство пересекается с монтажом');return
    }
    setSaving(true)
    try{await onSave([draft]);setDraft(undefined)}catch{setError('Не удалось сохранить дежурство')}finally{setSaving(false)}
  }
  return <div className="details-list">{!rows.length&&<button className="btn primary" onClick={onAdd}><Plus/>Добавить работу</button>}
    {rows.map(({job:j,parts})=>{
      const end=(Date.parse(j.end+'Z')-Date.parse(j.start+'Z'))/60000
      const time=(stamp:string)=>(dayOf(stamp)!==dayOf(j.start)?numberOf(dayOf(stamp))+' · ':'')+timeOf(stamp)
      const duty=draft?.id===j.id?draft.duty:undefined
      const minutes={setup:0,teardown:0,duty:0}
      for(const {phase,from,to} of parts){
        const key=phase==='duty'?'duty':phase==='tear'||phase==='back'?'teardown':'setup'
        minutes[key]+=to-from
      }
      const totals=summary(j,minutes)
      return <article className="day-job" key={j.id}>
        <div className="day-title"><button onClick={()=>onOpen(j)}><b>{j.venue}</b> <ChevronRight size={17}/></button><span>{j.address}</span>
        {!j.confirmed&&end>0&&!duty&&<button className="btn" onClick={()=>{setError('');setDraft({...j,duty:j.duty??{start:j.start,end:j.end}})}}>{j.duty?'Изменить дежурство':'+ Дежурство'}</button>}</div>
        {duty&&<div className="duty-form">{(['start','end'] as const).map((field,i)=>{
          const at=(s:string)=>(Date.parse(s+'Z')-Date.parse(j.start+'Z'))/60000
          const steps=Math.ceil(end/10)
          return <label key={field}>{i?'До':'С'} {time(duty[field])}<input type="range" min={0} max={steps}
            value={at(duty[field])===end?steps:Math.round(at(duty[field])/10)} aria-valuetext={time(duty[field])}
            onChange={e=>{
              const next=floorTime(offset(j.start,Math.min(end,Number(e.target.value)*10)))
              const val=at(next)
              if(val<0)return
              if(i?val<=at(duty.start):val>=at(duty.end))return
              setError('');setDraft({...j,duty:{...duty,[field]:offset(j.start,val)}})
            }}/></label>
        })}<button className="btn" onClick={()=>setDraft(undefined)}>Отмена</button><button className="btn primary" disabled={saving} onClick={save}>Готово</button>{error&&<span role="alert">{error}</span>}</div>}
        <div className="phase-list">{parts.map(({phase,from,to},i)=><div key={i}><i className={'phase-'+phase}/>{labels[phase]}<strong>{clockTime(from)} – {clockTime(to)}</strong></div>)}</div>
        <div className="day-total">
          {minutes.setup>0&&<span>Монтаж · {totals.setup}</span>}
          {minutes.teardown>0&&<span>Демонтаж · {totals.teardown}</span>}
          {minutes.duty>0&&<span>Дежурство · {totals.duty}</span>}
        </div>
      </article>
    })}</div>
}
function MiniJob({row:{job,parts}}:{row:CalendarRow}){
  return <div className="mini-job" title={busyRanges(parts).join(' · ')}><span>{job.venue}</span>
    <div><PhaseBar parts={parts} max={1440}/></div>
  </div>
}
function Month({anchor,today,plans,openDay}:{anchor:string;today:Day;plans:CalendarPlan[];openDay:(day:Day)=>void}){
  const first=monthStart(anchor)
  const gridStart=addDays(first,-((dateOf(first).getDay()+6)%7))
  const count=numberOf(addDays(shiftMonth(first,1),-1))
  const cells=days(gridStart,Math.ceil((count+(dateOf(first).getDay()+6)%7)/7)*7)
  return <div className="month-grid">{cells.slice(0,7).map(d=><strong key={d}>{weekDay(d)}</strong>)}
    {cells.map(d=><button key={d} className={(d===today?'is-today ':'')+(monthStart(d)!==first?'outside':'')} onClick={()=>openDay(d)}>
      <b>{numberOf(d)}</b>
      {inDay(plans,d).map(row=><MiniJob key={row.job.id} row={row}/>)}
    </button>)}</div>
}
export default function Calendar({jobs,today,onOpen,onAdd,onSave,initialDay,onLedger}:Props&{initialDay?:Day;onLedger:()=>void}){
  const [mode,setMode]=usePreference<Exclude<View,'columns'>>('calendar','week',v=>v==='day'||v==='week'||v==='month',initialDay?'week':undefined)
  const [vertical,setVertical]=usePreference('vertical',false,v=>typeof v==='boolean')
  const view:View=mode==='month'&&vertical?'columns':mode
  const [selected,setAnchor]=useState<Day|undefined>(initialDay)
  const plans=useMemo(()=>jobs.map(calendarPlan),[jobs])
  const anchor=selected??(view==='week'?startOfWeek(plans,today):today)
  const [clock,setClock]=useState(()=>minskNow())
  const strip=useRef<HTMLDivElement>(null)
  const month=view==='month'||view==='columns'
  const byColumn=month?view==='columns':vertical
  const columnWidth=useMemo(()=>byColumn&&view!=='day'?dayWidth(plans,anchor):undefined,[byColumn,view,plans,anchor])
  const orientationLabel=vertical?'Дни строками':'Дни столбцами'
  const dates=month?days(monthStart(anchor),numberOf(addDays(shiftMonth(anchor,1),-1))):days(anchor,view==='week'?7:1)
  const title=month?dateOf(anchor).toLocaleDateString('ru',{month:'long'})+' '+anchor.slice(0,4):rangeLabel(anchor,dates.length)
  const shortTitle=month?anchor.slice(5,7)+'.'+anchor.slice(0,4):view==='day'?dayMonth(anchor)+'.'+anchor.slice(0,4)
    :dayMonth(anchor)+'–'+dayMonth(dates.at(-1)!)
  useEffect(()=>{const t=setInterval(()=>setClock(minskNow()),30000);return ()=>clearInterval(t)},[])
  useEffect(()=>{
    if(!strip.current)return
    const columns=strip.current.querySelectorAll<HTMLElement>('.column')
    const target=columns[view==='columns'?numberOf(anchor)-1:0]
    if(target)strip.current.scrollLeft=target.offsetLeft-columns[0].offsetLeft
  },[view,anchor,byColumn])
  function move(n:number){
    if(!month){setAnchor(addDays(anchor,n*dates.length));return}
    const first=shiftMonth(anchor,n),last=numberOf(addDays(shiftMonth(first,1),-1))
    setAnchor(addDays(first,Math.min(last,numberOf(anchor))-1))
  }
  function openDay(day:string){setAnchor(day);setMode('day')}
  return <main className="calendar">
    <div className="cal-tools">
      <button className="icon-btn section-switch" onClick={onLedger} aria-label="Работы" title="Учёт работ"><BriefcaseBusiness/></button>
      <div className="cal-nav">
        <button className="icon-btn" onClick={()=>move(-1)} aria-label="Назад по календарю"><ChevronLeft/></button>
        <button className="icon-btn" onClick={()=>move(1)} aria-label="Вперёд по календарю"><ChevronRight/></button>
      </div>
      <SingleDay className="range-title" label="Перейти к дате" value={anchor} onChange={setAnchor}>
        <span>{title}</span><span className="short-title">{shortTitle}</span><ChevronDown/>
      </SingleDay>
      {!month&&<button className="icon-btn direction-btn" onClick={()=>setVertical(!vertical)}
        title={orientationLabel} aria-label={orientationLabel}>{vertical?<Rows3/>:<Columns3/>}</button>}
      <div className="view-tabs">
        <button aria-pressed={view==='day'} onClick={()=>openDay(anchor)}>День</button>
        <button aria-pressed={view==='week'} onClick={()=>{setAnchor(anchor);setMode('week')}}>7 дней</button>
        <button aria-pressed={month} onClick={()=>{setAnchor(anchor);setMode('month')}}>Месяц</button>
      </div>
      {month&&<div className="view-tabs month-tabs">
        <button aria-pressed={view==='month'} aria-label="Сетка" onClick={()=>setVertical(false)}><Grid2X2/></button>
        <button aria-pressed={view==='columns'} aria-label="Столбцы" onClick={()=>setVertical(true)}><Columns3/></button></div>}
    </div>
    <section className={'board '+view+(byColumn?' by-column':'')}>
    {view==='month'?<Month {...{anchor,today,plans,openDay}}/>:byColumn?
      <div className="column-scroll" ref={strip}>
        <div className="vertical-axis"><div/>{ticks.map(h=><span key={h}>{pad(h)}:00</span>)}</div>
        {dates.map(d=>{
          const rows=inDay(plans,d)
          const lanes=Math.max(1,rows.length)
          return <div className={'column'+(weekDay(d)==='Пн'?' monday':'')} key={d}
            style={{flexBasis:columnWidth,minWidth:'calc(var(--lane) * '+lanes+' + 1px)'}}>
            <button className={d===today?'is-today':''} onClick={()=>openDay(d)}>{weekDay(d)} {numberOf(d)}</button>
            <div>{rows.map(row=><Timeline key={row.job.id} row={row} open={onOpen} vertical/>)}
              {d===today&&dayOf(clock)===today&&<span className="now" style={{top:percent(minute(clock))}}/>}
            </div>
          </div>
        })}
      </div>:
      <div className="horizontal-grid">
        <div className="axis"><div>Дата</div><div>{ticks.map(h=><span key={h} style={{left:h/24*100+'%'}}>{pad(h)}<small>:00</small></span>)}</div></div>
        {dates.map(d=>{
          const rows=inDay(plans,d)
          const isToday=d===today
          return <div key={d} className={'day-row'+(isToday?' is-today':'')+(weekDay(d)==='Пн'?' monday':'')}>
            <button className="date-cell" onClick={()=>openDay(d)}><span>{weekDay(d)}</span><b>{numberOf(d)}</b></button>
            <div className="track">
              {rows.map(row=><Timeline key={row.job.id} row={row} open={onOpen}/>)}
              {isToday&&dayOf(clock)===today&&<span className="now" style={{left:percent(minute(clock))}}/>}
            </div>
          </div>
        })}
      </div>}
      {view==='day'&&<DayDetails key={anchor} rows={inDay(plans,anchor)} {...{onOpen,onSave,onAdd}}/>}
    </section>
    <footer className="legend">{calendarPhases.map(phase=><span key={phase}><i className={'phase-'+phase}/>{labels[phase]}</span>)}</footer>
  </main>
}
