import { ChevronDown, ClipboardPaste } from 'lucide-react'
import { summary } from './domain.ts'
import { joinsSetup, joinsTeardown, type Job, type Span, type StaffMember } from './model.ts'
import { StaffList } from './Staff.tsx'
import { labels, calendarPlan } from './timeline.ts'
import { TimeTrack } from './TimeTrack.tsx'
import { amount, money } from './money.ts'

const names:Record<string,string>={
  load:'Загрузка', setup:'Старт монтажа', ready:'Готовность', start:'Начало ивента', end:'Конец ивента',
  warehouse:'Прибытие на склад', venue:'Площадка', address:'Адрес', description:'Описание', note:'Заметка',
  assembly:'Монтаж', teardown:'Демонтаж', duty:'Дежурство', driver:'Водитель', crew:'Численность',
  mass:'Масса, кг', power:'Мощность, Вт', volume:'Объём, м³', staff:'Сотрудники', projectValue:'Приоритет',
  confirmed:'Часы подтверждены', paidOn:'Дата оплаты', earnings:'Цена', participation:'Участие',
  reviewRequested:'Уточнить часы',
}
const kinds:Record<Job['participation'],string>={both:'Монтаж и демонтаж',setup:'Монтаж',teardown:'Демонтаж',none:'Без монтажа и демонтажа'}
const stamp=(v:string)=>v.slice(0,10).split('-').reverse().join('.')+(v.length>10?' '+v.slice(11,16):'')
const span=(s:Span)=>stamp(s.start)+' – '+(s.start.slice(0,10)===s.end.slice(0,10)?s.end.slice(11):stamp(s.end))
function value(key:string,v:unknown):string{
  if(v==null||v==='')return '—'
  if(typeof v==='boolean')return v?'Да':'Нет'
  if(key==='staff')return (v as StaffMember[]).map(s=>[s.name,s.nickname&&'@'+s.nickname,s.role,s.grade,s.task].filter(Boolean).join(' · ')).join('\n')
  if(key==='assembly')return (v as Span[]).map(span).join('\n')||'—'
  if(key==='duty'||key==='teardown')return span(v as Span)
  if(key==='participation')return kinds[v as Job['participation']]
  if(key==='earnings')return money(amount(String(v))??0)
  if(['load','setup','ready','start','end','warehouse','paidOn'].includes(key))return stamp(String(v))
  return String(v)
}
export {names as fieldNames, value as fieldValue}

export function History({job}:{job:Job}){
  if(!job.history?.length)return null
  return <details className="ed-history">
    <summary>История изменений · {job.history.length}<ChevronDown/></summary>
    {job.history.slice().reverse().map(({at,changes},i)=><article key={i}>
      <time dateTime={at}>{stamp(at)}</time>
      {Object.entries(changes).map(([field,[before,after]])=><div key={field}>
        <strong>{names[field]??field}</strong>
        <span>{value(field,before)} → {value(field,after)}</span>
      </div>)}
    </article>)}
  </details>
}

export function JobDetails({job,onSupplement}:{job:Job;onSupplement:()=>void}){
  const totals=summary(job)
  const {blocks}=calendarPlan(job)
  const points=blocks.flatMap((b,i)=>[
    {id:i+'-start',label:labels[b.phase],value:b.start},
    {id:i+'-end',label:({load:'Загружено',setup:'Готовность',wait:'Конец ожидания',show:'Конец ивента',tear:'Демонтировано',back:'Конец выгрузки',duty:'Смена окончена'})[b.phase],value:b.end},
  ]).sort((a,b)=>a.value.localeCompare(b.value)).filter((p,i,list)=>list[i+1]?.value!==p.value)
  const facts=[
    ...(joinsSetup(job)?[['Монтаж',totals.setup]]:[]),
    ...(joinsTeardown(job)?[['Демонтаж',totals.teardown]]:[]),
    ...(job.duty?[['Дежурство',totals.duty]]:[]),
    ...(job.driver?[['Водитель','Да']]:[]),
  ]
  return <div className="ed-scroll">
    <div className="ed-layout ed-read">
      <section className="ed-panel ed-main">
        <div className="ed-row"><h3>{job.venue}</h3><span>{job.address}</span></div>
        {!!facts.length&&<div className="ed-row ed-totals">{facts.map(([name,total])=><span key={name}>{name} <b>{total}</b></span>)}</div>}
        {!!blocks.length&&<div className="ed-timeline"><TimeTrack locked points={points} blocks={blocks} onChange={()=>{}}/></div>}
      </section>
      {(job.projectValue||job.earnings||job.paidOn||job.description||job.note||job.paymentChange)&&<section className="ed-panel ed-info">
        <dl>{(['projectValue','earnings','paidOn'] as const).filter(k=>job[k]).map(k=><div key={k}><dt>{names[k]}</dt><dd>{value(k,job[k])}</dd></div>)}</dl>
        {job.paymentChange==='cancelled'&&!job.paidOn&&<small>Оплата отменена</small>}
        {job.description&&<><h3>Описание</h3><p>{job.description}</p></>}
        {job.note&&<details><summary>Заметка<ChevronDown/></summary><p>{job.note}</p></details>}
      </section>}
      {(job.mass||job.power||job.volume||job.crew||job.staff?.length)?<section className="ed-panel">
        <h3>Объём работы</h3>
        <dl>{(['mass','power','volume'] as const).filter(k=>job[k]).map(k=><div key={k}><dt>{names[k]}</dt><dd>{job[k]}</dd></div>)}</dl>
        {!!(job.crew||job.staff?.length)&&<StaffList job={job}/>}
      </section>:null}
      <section className="ed-panel ed-actions">
        <div className="ed-row">
          <button className="btn" onClick={onSupplement}><ClipboardPaste/>Дополнить</button>
        </div>
        <History job={job}/>
      </section>
    </div>
  </div>
}
