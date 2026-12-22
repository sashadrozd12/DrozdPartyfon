import { ChevronDown, ClipboardPaste, Pencil } from 'lucide-react'
import { summary } from './domain.ts'
import { joinsSetup, joinsTeardown, type Job, type Span, type StaffMember } from './model.ts'
import { StaffList } from './Staff.tsx'
import { labels, phases } from './timeline.ts'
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

export function JobDetails({job,onEdit,onSupplement}:{job:Job;onEdit:()=>void;onSupplement:()=>void}){
  const totals=summary(job)
  const facts=[
    ...(joinsSetup(job)?[['Монтаж',totals.setup]]:[]),
    ...(joinsTeardown(job)?[['Демонтаж',totals.teardown]]:[]),
    ...(job.duty?[['Дежурство',totals.duty]]:[]),
    ['Водитель',job.driver?'Да':'—'],
  ]
  return <div className="ed-scroll">
    <div className="ed-layout ed-read">
      <section className="ed-panel ed-main">
        <div className="ed-row"><h3>{job.venue}</h3><span>{job.address}</span></div>
        <div className="ed-row ed-totals">{facts.map(([name,total])=><span key={name}>{name} <b>{total}</b></span>)}</div>
        <div className="ed-times">{phases(job).map((part,i)=><div key={i}>
          <i className={'phase-'+part.phase}/><span>{labels[part.phase]}</span><b>{span(part)}</b>
        </div>)}</div>
      </section>
      <section className="ed-panel ed-info">
        <dl>{['projectValue','earnings','paidOn'].map(k=><div key={k}><dt>{names[k]}</dt><dd>{value(k,job[k as keyof Job])}</dd></div>)}</dl>
        {job.paymentChange==='cancelled'&&!job.paidOn&&<small>Оплата отменена</small>}
        {job.description&&<><h3>Описание</h3><p>{job.description}</p></>}
        {job.note&&<details><summary>Заметка<ChevronDown/></summary><p>{job.note}</p></details>}
      </section>
      <section className="ed-panel">
        <h3>Объём работы</h3>
        <dl>{(['mass','power','volume'] as const).map(k=><div key={k}><dt>{names[k]}</dt><dd>{job[k]||'—'}</dd></div>)}</dl>
        <StaffList job={job}/>
      </section>
      <section className="ed-panel ed-actions">
        <div className="ed-row">
          <button className="btn" onClick={onEdit}><Pencil/>Изменить</button>
          <button className="btn" onClick={onSupplement}><ClipboardPaste/>Дополнить</button>
        </div>
        <History job={job}/>
      </section>
    </div>
  </div>
}
