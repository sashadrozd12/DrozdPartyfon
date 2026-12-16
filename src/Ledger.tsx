import { useEffect, useRef, useState } from 'react'
import type { PointerEvent } from 'react'
import {
  Activity, ArrowDownWideNarrow, ArrowUpNarrowWide, CalendarDays, ChartNoAxesGantt,
  Check, ChevronDown, ChevronLeft, ChevronRight, CircleCheck, LayoutGrid,
  Plus, Square, SquareCheck, Table2, Wallet, X,
} from 'lucide-react'
import { addDays, duration, intersects, nextPay, recordedDates, status, summary, stateNames } from './domain.ts'
import { income, money } from './money.ts'
import type { Job } from './model.ts'
import './ledger.css'

type Props = {
  jobs: Job[]
  onOpen: (job: Job) => void
  onAdd: () => void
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
  const setup = job.participation === 'teardown' ? 0
    : job.assembly.length
      ? job.assembly.reduce((sum, span) => sum + duration(span.start, span.end), 0)
      : job.load && job.ready ? duration(job.load, job.ready) : 0
  const teardown = job.participation !== 'setup' && job.teardown
    ? duration(job.teardown.start, job.teardown.end) : 0
  return {
    job, ...jobDates(job),
    state: status(job, today), hours: summary(job),
    minutes: { setup, teardown },
  }
}

type Row = ReturnType<typeof rowFor>
type View = typeof views[number][0]
type Payment = { ids: string[]; date: string; original?: string }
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

function JobRow({ row, view, max, selected, selecting, onSelect, onOpen, onEdit }: {
  row: Row; view: View; max: number; selected: boolean; selecting: boolean
  onSelect: () => void; onOpen: () => void; onEdit: () => void
}) {
  const {job, first, last, state, hours, minutes} = row
  const due = state === 'due'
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
  const change = job.paymentChange === 'cancelled' ? (job.paidOn ? 'Была отмена' : 'Оплата отменена')
    : job.paymentChange === 'changed' ? 'Дата изменена' : ''
  return <article className={'lg-row lg-' + state + (selected ? ' lg-picked' : '')}>
    <button type="button" className="lg-main" onPointerDown={start}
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
      disabled={selecting && !due}>
      <span className="lg-date">{first ? range(first, last) : 'Без даты'}</span>
      <span className="lg-place"><strong>{job.venue}</strong><small>{job.address || 'Адрес не указан'}</small></span>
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
      <span className="lg-state">
        <span>{state === 'active' ? <Activity aria-hidden="true"/> : <i/>}{stateNames[state]}</span>
        {job.paidOn && <small>{shortDate(job.paidOn)}</small>}
        {change && <small>{change}</small>}
      </span>
    </button>
    {due ? <button className="lg-action" type="button" onClick={onSelect} aria-pressed={selected}
      aria-label={'Выбрать для оплаты · ' + job.venue}>
      {selected ? <SquareCheck size={19}/> : <Square size={19}/>}
    </button> : state === 'paid' && !selecting ?
      <button className="lg-action" type="button" onClick={onEdit} aria-label={'Изменить оплату · ' + job.venue} title="Изменить оплату">
        <CalendarDays size={18}/>
      </button> : null}
  </article>
}

export default function Ledger({ jobs, onOpen, onAdd, onPay, today }: Props) {
  const [view, setView] = useState<View>('table')
  const [reverse, setReverse] = useState(true)
  const [until, setUntil] = useState('')
  const [periodOpen, setPeriodOpen] = useState(false)
  const [detail, setDetail] = useState<Category | null>(null)
  const [ids, setIds] = useState<string[]>([])
  const [payment, setPayment] = useState<Payment | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const payDay = nextPay(today)
  const from = until && addDays(until, -13)
  // A payment may fall in this period even when the job itself is outside it.
  const totals = income(jobs, from, until)
  const categories: Category[] = ['received', 'expected']
  if (totals.rows.some(r => r.kind === 'estimated')) categories.push('estimated')
  if (totals.unknown) categories.push('unknown')
  const rows = jobs.filter(j => !until || intersects(j, from, until))
    .map(j => rowFor(j, today))
    .sort((a,b) => a.first.localeCompare(b.first) * (reverse ? -1 : 1))
  const max = rows.reduce((v,r) => Math.max(v, r.minutes.setup, r.minutes.teardown), 1)
  const selected = rows.filter(r => r.state === 'due' && ids.includes(r.job.id))
  const selecting = selected.length > 0
  function changePeriod(end: string) {
    setUntil(end)
    setDetail(null)
    setIds([])
    setPeriodOpen(false)
  }
  function openPayment(list: string[], original?: string) {
    setError('')
    setPayment({ids:list, date:original ?? today, original})
  }
  async function save(cancel = false) {
    if (!payment || saving) return
    const updated = jobs.filter(j => payment.ids.includes(j.id) && j.confirmed && j.paidOn === payment.original)
    if (updated.length !== payment.ids.length) {
      setError('Список работ изменился. Выберите работы ещё раз.')
      return
    }
    setSaving(true)
    try {
      await onPay(updated.map(j => ({
        ...j, paidOn: cancel ? undefined : payment.date,
        paymentChange: cancel ? 'cancelled'
          : payment.date !== (payment.original ?? today) ? 'changed' : j.paymentChange,
      })))
      setIds([])
      setPayment(null)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить оплату')
    } finally { setSaving(false) }
  }
  return <section className="lg-root" aria-label="Учёт работ">
    <div className="lg-tools">
      {selecting ? <>
        <button className="icon-btn" aria-label="Снять выделение" onClick={() => setIds([])}><X size={18}/></button>
        <b>Выбрано · {selected.length}</b>
        <button className="btn primary" onClick={() => openPayment(selected.map(r => r.job.id))}>
          <CircleCheck size={17}/>Оплачено
        </button>
      </> : <>
        <div className="lg-period">
          {until && <button className="icon-btn" aria-label="Предыдущий период" onClick={() => changePeriod(addDays(until,-14))}><ChevronLeft size={17}/></button>}
          <button className="btn" aria-expanded={periodOpen} onClick={() => setPeriodOpen(!periodOpen)}>
            <CalendarDays size={16}/>{until ? range(from,until) : 'Все даты'}<ChevronDown size={14}/>
          </button>
          {until && <button className="icon-btn" aria-label="Следующий период" onClick={() => changePeriod(addDays(until,14))}><ChevronRight size={17}/></button>}
          {periodOpen &&
            <div className="lg-options">
              <button onClick={() => changePeriod('')}>Все даты{!until && <Check size={15}/>}</button>
              {[0,-14,-28].map(step => {
                const end = addDays(payDay,step)
                return <button key={end} onClick={() => changePeriod(end)}>
                  {range(addDays(end,-13),end)} {end.slice(0,4)}{until === end && <Check size={15}/>}
                </button>
              })}
            </div>
          }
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
    {periodOpen && <button className="lg-dismiss" aria-label="Закрыть выбор периода" onClick={() => setPeriodOpen(false)}/>}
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
        <span>Дата</span><span>Площадка</span><span>Монтаж</span><span>Демонтаж</span><span>Дежурство</span><span>Статус</span>
      </div>}
      {rows.map(row => {
        const {id, paidOn} = row.job
        return <JobRow key={id} {...{row, view, max, selecting}} selected={ids.includes(id)}
          onOpen={() => onOpen(row.job)}
          onEdit={() => openPayment([id], paidOn)}
          onSelect={() => setIds(prev => prev.includes(id) ? prev.filter(v => v !== id) : [...prev,id])}/>
      })}
      {!rows.length && <div className="lg-empty">{until ? 'За этот период работ нет' : 'Работ пока нет'}</div>}
    </div>}
    {payment && <div className="lg-overlay">
      <form className="lg-payment" role="dialog" aria-modal="true" aria-label="Дата оплаты"
        onSubmit={e => {e.preventDefault(); void save()}}
        onKeyDown={e => {if (e.key === 'Escape' && !saving) setPayment(null)}}>
        <div><strong>{payment.original ? 'Изменить оплату' : 'Оплачено · ' + payment.ids.length}</strong>
          <button className="icon-btn" type="button" aria-label="Закрыть" disabled={saving} onClick={() => setPayment(null)}><X size={18}/></button>
        </div>
        <label>Дата оплаты<input type="date" required autoFocus value={payment.date} disabled={saving}
          onChange={e => setPayment({...payment,date:e.target.value})}/></label>
        {error && <small role="alert">{error}</small>}
        <div>
          {payment.original && <button type="button" className="btn" disabled={saving} onClick={() => void save(true)}>Отменить оплату</button>}
          <button type="submit" className="btn primary" disabled={!payment.date || saving}><Check size={16}/>Сохранить</button>
        </div>
      </form>
    </div>}
  </section>
}
