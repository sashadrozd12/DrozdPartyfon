import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {createPortal} from 'react-dom'
import {
  ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarRange, ChartNoAxesGantt,
  Check, ChevronDown, ChevronRight, LayoutGrid, Pencil, Plus, Table2, Wallet, X,
} from 'lucide-react'
import { intersects, nextPay, recordedDates, status, summary, stateNames, workMinutes } from './domain.ts'
import DatePicker, { type DateRange, dateLabel } from './DatePicker.tsx'
import { amount, income, money } from './money.ts'
import { Payment } from './Payment.tsx'
import type { Job } from './model.ts'
import './ledger.css'
import {usePreference} from './preferences'

type Props = {
  jobs: Job[]
  onOpen: (job: Job) => void
  onAdd: () => void
  onCalendar: () => void
  onPay: (jobs: Job[]) => Promise<void>
  today: string
}

const views = [
  ['table', 'Таблица', Table2],
  ['cards', 'Карточки', LayoutGrid],
  ['bars', 'Диаграмма', ChartNoAxesGantt],
] as const
const months = ['янв','фев','мар','апр','мая','июн','июл','авг','сен','окт','ноя','дек']
function shortDate(day: string) {
  return day ? Number(day.slice(8,10)) + ' ' + months[Number(day.slice(5,7)) - 1] : '—'
}
function range(a: string, b: string) {
  if (!a || a === b) return shortDate(a)
  const first = a.slice(0,7) === b.slice(0,7) ? Number(a.slice(8,10)) : shortDate(a)
  return first + '–' + shortDate(b)
}

function jobDates(job: Job) {
  const dates = recordedDates(job).map(stamp => stamp.slice(0,10))
  return { first: dates[0] ?? '', last: dates.at(-1) ?? '' }
}

function rowFor(job: Job, today: string) {
  return {
    job, ...jobDates(job),
    state: status(job, today), hours: summary(job),
    minutes: workMinutes(job),
  }
}

type Row = ReturnType<typeof rowFor>
type View = typeof views[number][0]
type Income = ReturnType<typeof income>
type Category = Income['rows'][number]['kind']
const incomeLabels = {
  received: 'Получено', expected: 'Ожидается', estimated: 'Оценка', unknown: 'Без суммы',
}
const explanations = {
  received: 'Поступления по дате оплаты. Сама работа могла проходить в другом периоде.',
  expected: 'Неоплаченные работы за период с указанной суммой.',
  estimated: '≈ — предварительный расчёт. Эти суммы показаны отдельно от известных выплат.',
  unknown: 'Заработок не указан. Эти работы не входят в денежные итоги.',
}

function IncomeDetails({data, category, reverse, onOpen, onClose}: {
  data: Income; category: Category; reverse: boolean; onOpen: Props['onOpen']; onClose: () => void
}) {
  const rows = data.rows.filter(row => row.kind === category)
    .map(row => ({...row, ...jobDates(row.job)}))
    .sort((a,b) => (a.job.paidOn || a.first).localeCompare(b.job.paidOn || b.first) * (reverse ? -1 : 1))
  return <div className="lg-list lg-income-detail" onKeyDown={e => { if (e.key === 'Escape') onClose() }}>
    <div className="lg-detail-head">
      <strong>{incomeLabels[category]}</strong>
      <span>{explanations[category]}</span>
      <button className="icon-btn" type="button" aria-label="Вернуться к списку работ" onClick={onClose}><X/></button>
    </div>
    {rows.map(({ job, cents, first, last }) => {
      return <button type="button" className="lg-income-row" key={job.id} onClick={() => onOpen(job)}>
        <span>{job.paidOn ? 'Оплата ' + shortDate(job.paidOn) : first ? range(first, last) : 'Без даты'}</span>
        <strong>{job.venue}</strong>
        <b>{category === 'unknown' ? '—' : (category === 'estimated' ? '≈ ' : '') + money(cents)}</b>
        <ChevronRight/>
      </button>
    })}
    {!rows.length && <div className="lg-empty">Нет работ за этот период</div>}
  </div>
}

function Note({job,close,save}:{job:Job;close:()=>void;save:Props['onPay']}){
  const [editing,edit]=useState(false)
  const [note,setNote]=useState(job.note)
  const [busy,setBusy]=useState(false)
  const [error,setError]=useState('')
  async function submit(){
    if(busy)return
    setBusy(true)
    try{if(note!==job.note)await save([{...job,note}]);close()}
    catch(e){setError((e as Error).message);setBusy(false)}
  }
  useEffect(()=>{
    const key=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!busy)close()}
    window.addEventListener('keydown',key)
    return ()=>window.removeEventListener('keydown',key)
  },[close,busy])
  return createPortal(<div className="shade" onClick={()=>{if(!busy)close()}}>
    <section className="prefs lg-note" role="dialog" aria-label="Комментарий" aria-modal="true" onClick={e=>e.stopPropagation()}>
      <header><h2>{job.venue}</h2>{!editing&&<button className="icon-btn" aria-label="Изменить комментарий" onClick={()=>edit(true)}><Pencil/></button>}</header>
      {editing?<><textarea autoFocus aria-label="Заметка" rows={4} value={note} onChange={e=>setNote(e.target.value)}/>
        {error&&<p role="alert">{error}</p>}
        <button className="btn primary" disabled={busy} onClick={submit}>Сохранить</button></>:<p>{note||'Нет комментария'}</p>}
    </section>
  </div>,document.getElementById('root')!)
}

function JobRow({ row, view, max, selected, selecting, onSelect, onOpen, onNote }: {
  row: Row; view: View; max: number; selected: boolean; selecting: boolean
  onSelect: () => void; onOpen: () => void; onNote:()=>void
}) {
  const {job, first, last, state, hours, minutes} = row
  const due = state === 'due'
  const price = amount(job.earnings)
  const press = useRef<{x: number; y: number; timer: number} | null>(null)
  const held = useRef(false)
  function stop() {
    if (press.current) window.clearTimeout(press.current.timer)
    press.current = null
  }
  useEffect(() => stop, [])
  function start(e: PointerEvent<HTMLButtonElement>) {
    held.current = false
    if (!due || e.button !== 0 || !e.isPrimary) return
    stop()
    press.current = {x: e.clientX, y: e.clientY, timer: window.setTimeout(() => {
      held.current = true
      onSelect()
    }, 500)}
  }
  return <article className={'lg-row lg-' + state + (selected ? ' lg-picked' : '')}>
    <div className="lg-main">
    <button type="button" aria-label={job.venue} className="lg-open" onPointerDown={start}
      title={stateNames[state]} aria-description={stateNames[state]} aria-pressed={selecting && due ? selected : undefined}
      onKeyDown={e => {
        if (due && e.key === ' ') {
          e.preventDefault()
          if (!e.repeat) onSelect()
        }
      }}
      onPointerLeave={stop} onPointerCancel={stop} onPointerUp={stop}
      onPointerMove={e => {
        const p = press.current
        if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) stop()
      }}
      onContextMenu={e => { if (due) e.preventDefault() }}
      onClick={e => {
        if (!held.current || e.detail === 0) {
          if (selecting && due) onSelect()
          else if (!selecting) onOpen()
        }
        held.current = false
      }}
      disabled={selecting && !due}/>
      <span className="lg-date">{first ? range(first, last) : 'Без даты'}</span>
      <span className="lg-place"><strong>{job.venue}</strong></span>
      {view === 'bars' ? <span className="lg-plot">
        {(['setup','teardown'] as const).map(key =>
          <span key={key}><small>{key === 'setup' ? 'Монтаж' : 'Демонтаж'}</small>
            <span className="lg-track"><i style={{width: Math.max(0, minutes[key] / max * 100) + '%'}}/></span>
            <b>{hours[key]}</b>
          </span>)}
      </span> : <>
        <span className="lg-setup"><small>Монтаж</small>{hours.setup}</span>
        <span className="lg-teardown"><small>Демонтаж</small>{hours.teardown}</span>
      </>}
      <span className="lg-duty"><small>Дежурство</small>{job.duty ? hours.duty : '—'}</span>
      <span className="lg-driver"><small>Водитель</small>{job.driver ? <Check aria-label="Да" size={17} strokeWidth={3}/> : '—'}</span>
      <span className="lg-priority"><small>Приоритет</small>{job.projectValue || '—'}</span>
      <button className="lg-comment" aria-label={'Комментарий · '+job.venue} disabled={selecting} onClick={onNote}>
        {Array.from(job.note.trim()).slice(0,10).join('')||'—'}
      </button>
      <span className="lg-price"><small>Цена</small>{price === undefined ? '—' : money(price)}</span>
    </div>
  </article>
}

export default function Ledger({ jobs, onOpen, onAdd, onPay, today, onCalendar }: Props) {
  const [view, setView] = usePreference<View>('ledger','table',v=>views.some(([key])=>key===v))
  const [reverse, setReverse] = usePreference('reverse',true,v=>typeof v==='boolean')
  const [filter, setFilter] = usePreference<'unpaid' | 'all' | DateRange>('filter','unpaid',v=>{
    if(v==='all'||v==='unpaid')return true
    const valid=(s:unknown)=>typeof s==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))
    return !!v&&typeof v==='object'&&'from' in v&&'to' in v&&valid(v.from)&&valid(v.to)
  })
  const [periodOpen, setPeriodOpen] = useState(false)
  const [detail, setDetail] = useState<Category | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [payment, setPayment] = useState(false)
  const [note,setNote]=useState<Job>()
  const payDay = nextPay(today)
  const dates = typeof filter === 'object' ? filter : undefined
  const source = filter === 'unpaid' ? jobs.filter(j => !j.paidOn) : jobs
  // A payment may fall in this period even when the job itself is outside it.
  const totals = income(source, dates?.from ?? '', dates?.to ?? '')
  const categories: Category[] = filter === 'unpaid' ? ['expected'] : ['received', 'expected']
  if (totals.rows.some(r => r.kind === 'estimated')) categories.push('estimated')
  if (totals.unknown) categories.push('unknown')
  const rows = source.filter(j => !dates || intersects(j, dates.from, dates.to))
    .map(j => rowFor(j, today))
    .sort((a,b) => a.first.localeCompare(b.first) * (reverse ? -1 : 1))
  const max = rows.reduce((v,r) => Math.max(v, r.minutes.setup, r.minutes.teardown), 1)
  const selected = rows.filter(r => r.state === 'due' && ids.includes(r.job.id))
  const selecting = selected.length > 0
  function changePeriod(value: typeof filter) {
    setFilter(value)
    setDetail(null)
    setIds([])
    setPeriodOpen(false)
  }
  return <section className="lg-root" aria-label="Учёт работ">
    <div className="lg-tools">
      {selecting ? <>
        <button className="icon-btn" aria-label="Снять выделение" onClick={() => setIds([])}><X size={18}/></button>
        <b>Выбрано · {selected.length}</b>
        <button className="btn primary" onClick={() => setPayment(true)}>Внести оплату</button>
      </> : <>
        <button className="icon-btn" onClick={onCalendar} aria-label="К календарю" title="Календарь"><CalendarRange/></button>
        <div className="lg-period" role="group" aria-label="Показать работы">
          <button aria-pressed={filter === 'unpaid'} onClick={() => changePeriod('unpaid')}>Неоплаченные</button>
          <button aria-pressed={filter === 'all'} onClick={() => changePeriod('all')}>Все</button>
          <button aria-pressed={!!dates} aria-expanded={periodOpen} aria-haspopup="dialog"
            aria-label="Выбрать даты" title={dates ? dateLabel(dates) : 'Выбрать даты'} onClick={() => setPeriodOpen(true)}>
            <CalendarRange size={16}/><span>{dates ? dateLabel(dates) : 'Даты'}</span>
          </button>
        </div>
        <button className="icon-btn" aria-label={reverse ? 'Сначала старые' : 'Сначала новые'}
          title={reverse ? 'Сначала старые' : 'Сначала новые'} onClick={() => setReverse(!reverse)}>
          {reverse ? <ArrowDownWideNarrow size={18}/> : <ArrowUpNarrowWide size={18}/>}
        </button>
        <div className="lg-next"><Wallet size={16}/><span>Выплата</span> <b>≈ {shortDate(payDay)}</b></div>
      </>}
      <div className="lg-views" aria-label="Вид учёта">
        {views.map(([key,title,Icon]) => <button key={key} aria-label={title} aria-pressed={view === key}
          title={title} onClick={() => {setDetail(null); setView(key)}}><Icon size={17}/></button>)}
      </div>
      {!selecting && <button className="btn primary" onClick={onAdd} aria-label="Добавить работу"><Plus size={17}/><span>Добавить работу</span></button>}
    </div>
    {periodOpen && <DatePicker today={today} value={dates} onChange={changePeriod} onClose={() => setPeriodOpen(false)}/>}
    <div className="lg-income" role="group" aria-label="Заработок за период">
      {categories.map(kind => {
        const present = totals.rows.some(row => row.kind === kind)
        const label = kind === 'unknown' ? String(totals.unknown)
          : present ? (kind === 'estimated' ? '≈ ' : '') + money(totals[kind]) : '—'
        return <button type="button" key={kind} className={'lg-sum lg-' + kind}
          aria-pressed={detail === kind} disabled={selecting || !present}
          title={explanations[kind]} onClick={() => setDetail(detail === kind ? null : kind)}>
          <span>{incomeLabels[kind]}</span><b>{label}</b>
          {present && <ChevronDown aria-hidden="true"/>}
        </button>
      })}
    </div>
    {detail ? <IncomeDetails data={totals} category={detail} reverse={reverse} onOpen={onOpen} onClose={() => setDetail(null)}/> :
    <div className={'lg-list lg-' + view}>
      {rows.length > 0 && view === 'table' && <div className="lg-labels">
        <span>Дата</span><span>Площадка</span><span>Монтаж</span><span>Демонтаж</span><span>Дежурство</span><span>Водитель</span><span>Приоритет</span><span>Комментарий</span><span>Цена</span>
      </div>}
      {rows.map(row => {
        const {id} = row.job
        return <JobRow key={id} {...{row, view, max, selecting}} selected={ids.includes(id)}
          onOpen={() => onOpen(row.job)}
          onNote={()=>setNote(row.job)}
          onSelect={() => setIds(prev => prev.includes(id) ? prev.filter(v => v !== id) : [...prev,id])}/>
      })}
      {!rows.length && <div className="lg-empty">{dates ? 'За этот период работ нет'
        : filter === 'unpaid' ? 'Неоплаченных работ нет' : 'Работ пока нет'}</div>}
    </div>}
    {note&&<Note job={note} close={()=>setNote(undefined)} save={onPay}/>}
    {payment && <Payment jobs={selected.map(row => row.job)} today={today} onClose={() => setPayment(false)}
      onSave={async updated => {await onPay(updated); setIds([])}}/>}
  </section>
}
