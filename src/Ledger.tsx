import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {createPortal} from 'react-dom'
import {
  CalendarDays, CalendarRange, ChartNoAxesGantt,
  Check, Pencil, Plus, Table2, Wallet, X,
} from 'lucide-react'
import { intersects, nextPay, recordedDates, status, summary, stateNames, workMinutes } from './domain.ts'
import DatePicker, { dateLabel, type DateRange } from './DatePicker.tsx'
import { amount, income, money } from './money.ts'
import { Payment } from './Payment.tsx'
import { minskToday } from './time.ts'
import type { Job } from './model.ts'
import './ledger.css'
import {usePreference} from './preferences'

type Props = {
  jobs: Job[]
  onOpen: (job: Job) => void
  onAdd: () => void
  onCalendar: () => void
  onPay: (jobs: Job[]) => Promise<void>
  quickPayments: boolean
  today: string
}

const views = [
  ['table', 'Таблица', Table2],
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

function validDates(value: unknown) {
  const day = (s: unknown): s is string => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s)
    && Number.isFinite(Date.parse(s)) && new Date(s).toISOString().slice(0,10) === s
  return value === null || (typeof value === 'object' && 'from' in value && 'to' in value
    && day(value.from) && day(value.to) && value.from <= value.to)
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

function QuickPayment({job, onSave, onClose, onCancel}: {
  job: Job; onSave: Props['onPay']; onClose: () => void; onCancel: () => void
}) {
  const [value, setValue] = useState(job.earnings)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    if (saving) return
    if (amount(value) === undefined) {
      setError('Введите сумму в BYN с точностью до копейки.')
      return
    }
    setSaving(true)
    setError('')
    try {
      await onSave([{...job, earnings: value.trim(), paidOn: minskToday()}])
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить оплату')
      setSaving(false)
    }
  }

  return <>
    <form className="lg-quick-form" onSubmit={e => {e.preventDefault(); void submit()}}
      onKeyDown={e => {
        if (e.key === 'Escape' && !saving) {e.stopPropagation(); onCancel()}
      }}>
      <input autoFocus aria-label={'Сумма, BYN · ' + job.venue} type="text" inputMode="decimal" autoComplete="off"
        placeholder="0,00" value={value} readOnly={saving} onFocus={e => e.currentTarget.select()}
        onChange={e => {setValue(e.target.value); setError('')}}/>
      <button type="submit" disabled={saving} aria-label="Сохранить оплату" title="Сохранить оплату"><Check size={16}/></button>
      <button type="button" disabled={saving} onClick={onCancel} aria-label="Закрыть ввод суммы" title="Закрыть ввод суммы"><X size={16}/></button>
    </form>
    {error && <small className="lg-quick-error" role="alert">{error}</small>}
  </>
}

function JobRow({ row, view, max, selected, selecting, onSelect, onOpen, onNote,
  quickPayments, quickEditing, onQuickOpen, onQuickClose, onPay }: {
  row: Row; view: View; max: number; selected: boolean; selecting: boolean
  onSelect: () => void; onOpen: () => void; onNote:()=>void
  quickPayments: boolean; quickEditing: boolean
  onQuickOpen: (id: string) => void; onQuickClose: (id: string) => void; onPay: Props['onPay']
}) {
  const {job, first, last, state, hours, minutes} = row
  const due = state === 'due'
  const price = amount(job.earnings)
  const priceLabel = price === undefined ? '—' : money(price)
  const priceButton = useRef<HTMLButtonElement>(null)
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
      {(['setup','teardown'] as const).map(key =>
        <span key={key} className={'lg-'+key}>
          {view === 'bars' && minutes[key] > 0
            ? <span className="lg-track" role="img" aria-label={(key === 'setup' ? 'Монтаж' : 'Демонтаж')+' · '+hours[key]}>
                <i style={{width: minutes[key] / max * 100 + '%'}}/>
              </span>
            : hours[key]}
        </span>)}
      <span className="lg-duty">{job.duty ? hours.duty : '—'}</span>
      <span className="lg-driver">{job.driver ? <Check aria-label="Да" size={17} strokeWidth={3}/> : '—'}</span>
      <span className="lg-priority">{job.projectValue || '—'}</span>
      <button className="lg-comment" aria-label={'Комментарий · '+job.venue} disabled={selecting} onClick={onNote}>
        {Array.from(job.note.trim()).slice(0,10).join('')||'—'}
      </button>
      {quickPayments && due && !selecting
        ? quickEditing
          ? <QuickPayment job={job} onSave={onPay} onClose={() => onQuickClose(job.id)} onCancel={() => {
              onQuickClose(job.id)
              requestAnimationFrame(() => priceButton.current?.focus())
            }}/>
          : <button type="button" className="lg-price lg-quick-button" ref={priceButton}
              aria-label={'Внести оплату · ' + job.venue} title="Внести оплату" onClick={() => onQuickOpen(job.id)}>
              {priceLabel}<Pencil size={14}/>
            </button>
        : <span className="lg-price">{priceLabel}</span>}
    </div>
  </article>
}

export default function Ledger({ jobs, onOpen, onAdd, onPay, quickPayments, today, onCalendar }: Props) {
  const [view, setView] = usePreference<View>('ledger','table',v=>views.some(([key])=>key===v))
  const [filter, setFilter] = usePreference<'unpaid' | 'paid'>('filter','unpaid',v=>v==='unpaid'||v==='paid')
  const [dates, setDates] = usePreference<DateRange | null>('ledgerDates', null, validDates)
  const [periodOpen, setPeriodOpen] = useState(false)
  const [ids, setIds] = useState<string[]>([])
  const [payment, setPayment] = useState(false)
  const [quickId, setQuickId] = useState<string>()
  const [note,setNote]=useState<Job>()
  const payDay = nextPay(today)
  const source = jobs.filter(j => Boolean(j.paidOn) === (filter === 'paid'))
  // A payment may fall in a different period from the work itself.
  const received = filter === 'paid' ? income(source, dates?.from ?? '', dates?.to ?? '').received : null
  const rows = source.filter(j => !dates || intersects(j, dates.from, dates.to))
    .map(j => rowFor(j, today))
    .sort((a,b) => b.first.localeCompare(a.first))
  const max = rows.reduce((v,r) => Math.max(v, r.minutes.setup, r.minutes.teardown), 1)
  const selected = rows.filter(r => r.state === 'due' && ids.includes(r.job.id))
  const selecting = selected.length > 0
  useEffect(() => {
    if (!quickPayments) setQuickId(undefined)
  }, [quickPayments])
  const closeQuick = (id: string) => {
    setQuickId(active => active === id ? undefined : active)
  }
  function changeFilter(value: typeof filter) {
    setFilter(value)
    setQuickId(undefined)
    setIds([])
  }
  function changeDates(value: DateRange | null) {
    setDates(value)
    setQuickId(undefined)
    setPeriodOpen(false)
    setIds([])
  }
  return <section className="lg-root" aria-label="Учёт работ">
    <div className="lg-tools">
      {selecting ? <>
        <button className="icon-btn" aria-label="Снять выделение" onClick={() => setIds([])}><X size={18}/></button>
        <b>Выбрано · {selected.length}</b>
        <button className="btn primary" onClick={() => setPayment(true)}>Внести оплату</button>
      </> : <>
        <button className="icon-btn section-switch" onClick={onCalendar} aria-label="К календарю" title="Календарь"><CalendarRange/></button>
        <div className="lg-period" role="group" aria-label="Показать работы">
          <button aria-pressed={filter === 'unpaid'} onClick={() => changeFilter('unpaid')}>Неоплаченные</button>
          <button aria-pressed={filter === 'paid'} onClick={() => changeFilter('paid')}>Оплаченные</button>
        </div>
        <div className="lg-dates">
          <button type="button" aria-label="Выбрать даты" aria-haspopup="dialog" aria-expanded={periodOpen}
            title={dates ? dateLabel(dates) : 'Выбрать даты'} onClick={() => setPeriodOpen(true)}>
            <CalendarDays/><span>{dates ? dateLabel(dates) : 'Даты'}</span>
          </button>
          {dates && <button type="button" aria-label="Сбросить даты" title="Сбросить даты" onClick={() => changeDates(null)}><X/></button>}
        </div>
        <div className="lg-figures">
          {received !== null && <div className="lg-received" aria-live="polite" title="Суммы оплаченных работ по дате оплаты">
            <span>Получено</span> <b>{money(received)}</b>
          </div>}
          <div className="lg-next"><Wallet size={16}/><span>Выплата</span> <b>≈ {shortDate(payDay)}</b></div>
        </div>
      </>}
      <div className="lg-views" aria-label="Вид учёта">
        {views.map(([key,title,Icon]) => <button key={key} aria-label={title} aria-pressed={view === key}
          title={title} onClick={() => setView(key)}><Icon size={17}/></button>)}
      </div>
      {!selecting && <button className="btn primary" onClick={onAdd} aria-label="Добавить работу"><Plus size={17}/><span>Добавить работу</span></button>}
    </div>
    {periodOpen && <DatePicker today={today} value={dates ?? undefined} onChange={changeDates} onClose={() => setPeriodOpen(false)}/>}
    <div className={'lg-list lg-' + view}>
      {rows.length > 0 && <div className="lg-labels">
        <span>Дата</span><span>Площадка</span><span>Монтаж</span><span>Демонтаж</span><span>Дежурство</span><span>Водитель</span><span>Приоритет</span><span>Комментарий</span><span>{quickPayments && filter === 'unpaid' && !selecting ? 'Оплата' : 'Цена'}</span>
      </div>}
      {rows.map(row => {
        const {id} = row.job
        return <JobRow key={id} {...{row, view, max, selecting}} selected={ids.includes(id)}
          quickPayments={quickPayments} quickEditing={quickId === id} onPay={onPay}
          onQuickOpen={setQuickId} onQuickClose={closeQuick}
          onOpen={() => onOpen(row.job)}
          onNote={()=>setNote(row.job)}
          onSelect={() => {
            setQuickId(undefined)
            setIds(prev => prev.includes(id) ? prev.filter(v => v !== id) : [...prev,id])
          }}/>
      })}
      {!rows.length && <div className="lg-empty">{dates ? 'За этот период работ нет'
        : filter === 'unpaid' ? 'Неоплаченных работ нет' : 'Оплаченных работ нет'}</div>}
    </div>
    {note&&<Note job={note} close={()=>setNote(undefined)} save={onPay}/>}
    {payment && <Payment jobs={selected.map(row => row.job)} today={today} onClose={() => setPayment(false)}
      onSave={async updated => {await onPay(updated); setIds([])}}/>}
  </section>
}
