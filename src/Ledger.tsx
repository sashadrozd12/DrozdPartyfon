import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {createPortal} from 'react-dom'
import {
  CalendarDays, CalendarRange, ChartNoAxesGantt,
  Check, Delete, Pencil, Plus, Table2, Wallet, X,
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
    job, price: amount(job.earnings), ...jobDates(job),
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

function QuickPayment({job, onSave, onClose}: {
  job: Job; onSave: Props['onPay']; onClose: () => void
}) {
  const [value, setValue] = useState(job.earnings)
  const [replace, setReplace] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const previous = document.activeElement
    dialog.current?.focus({preventScroll:true})
    return () => { if (previous instanceof HTMLElement) previous.focus({preventScroll:true}) }
  }, [])

  function change(next: string) {
    setValue(next)
    setReplace(false)
    setError('')
  }

  function press(key: string) {
    if (saving) return
    const current = replace ? '' : value
    if (key === 'Backspace') change(current.slice(0,-1))
    else if (key === ',' || key === '.') {
      if (!/[.,]/.test(current)) change((current || '0') + ',')
    } else change(current + key)
  }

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

  return createPortal(<div className="shade lg-keypad-shade" onClick={e => {
    if (!saving && e.target === e.currentTarget) onClose()
  }}>
    <form className="lg-keypad" ref={dialog} role="dialog" aria-modal="true" tabIndex={-1}
      aria-label={'Внести оплату · ' + job.venue} onSubmit={e => {e.preventDefault(); void submit()}}
      onPaste={e => {
        e.preventDefault()
        if (!saving) change(e.clipboardData.getData('text').trim())
      }}
      onKeyDown={e => {
        if (saving || e.altKey || e.ctrlKey || e.metaKey) return
        if (e.key === 'Escape') { e.stopPropagation(); onClose() }
        else if (/^[0-9.,]$/.test(e.key) || e.key === 'Backspace') {
          e.preventDefault()
          press(e.key)
        } else if (e.key === 'Enter' && e.target === e.currentTarget) {
          e.preventDefault()
          void submit()
        } else if (e.key === 'Tab') {
          const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')
          const first = buttons[0], last = buttons[buttons.length - 1]
          if (e.shiftKey && (e.target === e.currentTarget || e.target === first)) {e.preventDefault(); last?.focus()}
          else if (!e.shiftKey && e.target === last) {e.preventDefault(); first?.focus()}
        }
      }}>
      <header>
        <strong>{job.venue}</strong>
        <button type="button" disabled={saving} onClick={onClose} aria-label="Закрыть ввод суммы"><X/></button>
      </header>
      <div className="lg-keypad-display">
        <output aria-label="Сумма, BYN" data-selected={replace && !!value}>{value || '0'}</output>
        <span>BYN</span>
      </div>
      {error && <small role="alert">{error}</small>}
      <div className="lg-keypad-keys" onMouseDown={e => e.preventDefault()}>
        {['1','2','3','4','5','6','7','8','9','0',','].map(key =>
          <button key={key} type="button" disabled={saving} className={key === '0' ? 'lg-zero' : undefined}
            onClick={() => press(key)}>{key}</button>)}
        <button type="button" className="lg-erase" aria-label="Удалить цифру" disabled={saving}
          onClick={() => press('Backspace')}><Delete/></button>
        <button type="submit" disabled={saving} aria-label="Сохранить оплату"><Check/></button>
      </div>
    </form>
  </div>,document.getElementById('root')!)
}

function JobRow({ row, view, max, selected, selecting, onSelect, onOpen, onNote,
  quickPayments, quickEditing, onQuickOpen, onQuickClose, onPay }: {
  row: Row; view: View; max: number; selected: boolean; selecting: boolean
  onSelect: () => void; onOpen: () => void; onNote:()=>void
  quickPayments: boolean; quickEditing: boolean
  onQuickOpen: (id: string) => void; onQuickClose: (id: string) => void; onPay: Props['onPay']
}) {
  const {job, first, last, state, hours, minutes, price} = row
  const due = state === 'due'
  const priceLabel = price === undefined ? '—' : money(price)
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
  return <article className={'lg-row lg-' + state + (selected || quickEditing ? ' lg-picked' : '')}>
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
        ? <button type="button" className="lg-price lg-quick-button" aria-haspopup="dialog"
            aria-label={'Внести оплату · ' + job.venue} title="Внести оплату" onClick={() => onQuickOpen(job.id)}>
            {priceLabel}<Pencil size={14}/>
          </button>
        : <span className="lg-price">{priceLabel}</span>}
      {quickEditing && quickPayments && due && !selecting &&
        <QuickPayment job={job} onSave={onPay} onClose={() => onQuickClose(job.id)}/>}
    </div>
  </article>
}

export default function Ledger({ jobs, onOpen, onAdd, onPay, quickPayments, today, onCalendar }: Props) {
  const [view, setView] = usePreference<View>('ledger','table',v=>views.some(([key])=>key===v))
  const [filter, setFilter] = usePreference<'unpaid' | 'paid' | 'all'>('filter','unpaid',v=>v==='unpaid'||v==='paid'||v==='all')
  const [dates, setDates] = usePreference<DateRange | null>('ledgerDates', null, validDates)
  const [periodOpen, setPeriodOpen] = useState(false)
  const [ids, setIds] = useState<string[]>([])
  const [payment, setPayment] = useState(false)
  const [quickId, setQuickId] = useState<string>()
  const [note,setNote]=useState<Job>()
  const payDay = nextPay(today)
  const source = filter === 'all' ? jobs : jobs.filter(j => Boolean(j.paidOn) === (filter === 'paid'))
  const rows = source.filter(j => !dates || intersects(j, dates.from, dates.to))
    .map(j => rowFor(j, today))
    .sort((a,b) => b.first.localeCompare(a.first))
  // A payment may fall in a different period from the work itself.
  const total = filter === 'all' ? rows.reduce((sum, row) => sum + (row.price ?? 0), 0)
    : filter === 'paid' ? income(source, dates?.from ?? '', dates?.to ?? '').received : null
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
          <button aria-pressed={filter === 'all'} onClick={() => changeFilter('all')}>Все</button>
        </div>
        <div className="lg-dates">
          <button type="button" aria-label="Выбрать даты" aria-haspopup="dialog" aria-expanded={periodOpen}
            title={dates ? dateLabel(dates) : 'Выбрать даты'} onClick={() => setPeriodOpen(true)}>
            <CalendarDays/><span>{dates ? dateLabel(dates) : 'Даты'}</span>
          </button>
          {dates && <button type="button" aria-label="Сбросить даты" title="Сбросить даты" onClick={() => changeDates(null)}><X/></button>}
        </div>
        <div className="lg-figures">
          {total !== null && <div className="lg-received" aria-live="polite"
            title={filter === 'all' ? 'Сумма цен всех работ в списке' : 'Суммы оплаченных работ по дате оплаты'}>
            <span>{filter === 'all' ? 'Итого' : 'Получено'}</span> <b>{money(total)}</b>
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
        <span>Дата</span><span>Площадка</span><span>Монтаж</span><span>Демонтаж</span><span>Дежурство</span><span>Водитель</span><span>Приоритет</span><span>Комментарий</span><span>{quickPayments && filter !== 'paid' && !selecting ? 'Оплата' : 'Цена'}</span>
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
        : filter === 'all' ? 'Работ нет'
        : filter === 'unpaid' ? 'Неоплаченных работ нет' : 'Оплаченных работ нет'}</div>}
    </div>
    {note&&<Note job={note} close={()=>setNote(undefined)} save={onPay}/>}
    {payment && <Payment jobs={selected.map(row => row.job)} today={today} onClose={() => setPayment(false)}
      onSave={async updated => {await onPay(updated); setIds([])}}/>}
  </section>
}
