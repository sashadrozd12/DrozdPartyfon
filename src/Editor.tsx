import { useState, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, ClipboardPaste, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { milestones, type Job, type Mark, type Span } from './model.ts'
import { summary, validate, duration, stateNames, status, findDuplicate, plannedAssembly, plannedTeardown, finalize } from './domain.ts'
import { minskToday } from './time.ts'
import { parseJob } from './parse.ts'
import { phases } from './timeline.ts'
import './editor.css'

const mainMarks = ['load', 'ready', 'start', 'end', 'unload'] as const
type MainMark = typeof mainMarks[number]
type TrackMark = MainMark | 'setup'
const labels: Record<Mark | MainMark, string> = {
  load: 'Загрузка на складе', setup: 'Старт монтажа', ready: 'Готовность',
  start: 'Начало ивента', end: 'Конец ивента', warehouse: 'Прибытие на склад', unload: 'Конец выгрузки',
}
const metrics = [
  ['mass', 'Масса, кг'], ['power', 'Мощность, Вт'], ['volume', 'Объём, м³'], ['crew', 'Сотрудники'],
] as const
const blank = (): Span => ({ start: '', end: '' })
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('.')

type Props = { job?: Job; jobs: Job[]; onSave: (job: Job) => Promise<void>; onClose: () => void }

type Drag = { index: number; pointer: number; coord: number; angle: number; length: number; times: number[]; first: number; last: number }

function trackPosition(event: PointerEvent<HTMLButtonElement>, angle: number) {
  switch (angle) {
    case 90: return event.clientY
    case 180: return -event.clientX
    case 270: return -event.clientY
    default: return event.clientX
  }
}

function Schedule({ data, unload, change }: {
  data: Job; unload: string; change: (key: TrackMark, value: string) => void
}) {
  const [drag, setDrag] = useState<Drag>()
  const values = { ...data, unload }
  const marks = mainMarks.map((key): TrackMark => key === 'load' && !data.load ? 'setup' : key)
    .filter(key => values[key])
  const minute = (stamp: string) => Date.parse(stamp + 'Z') / 60000
  const times = marks.map(key => minute(values[key]))
  if (times.length < 2 || times.some((t, i) => !Number.isFinite(t) || (i > 0 && times[i - 1] > t))) return null
  const base = drag?.times ?? times
  const blocks = phases(data)
  const first = drag?.first ?? Math.min(times[0], ...blocks.map(s => minute(s.start)))
  const last = drag?.last ?? Math.max(times.at(-1)!, ...blocks.map(s => minute(s.end)))
  const length = last - first
  if (length <= 0) return null
  // Leave room outside the first/last marks. Freeze the scale during a drag.
  const width = length / .88
  const position = (min: number) => Math.max(0, Math.min(100, 6 + (min - first) * 100 / width))
  const points = times.map(position)
  const ticks = marks.map((_, i) => (i + .5) * 100 / marks.length)
  // Keep the imported minute precision until a handle actually moves.
  function shift(i: number, minutes: number) {
    const min = base[i - 1] ?? -Infinity
    const max = base[i + 1] ?? Infinity
    const next = Math.max(min, Math.min(max, base[i] + Math.round(minutes / 10) * 10))
    if (times[i] !== next) change(marks[i], new Date(next * 60000).toISOString().slice(0,16))
  }
  function down(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (drag || event.button !== 0) return
    const angle = Number(document.documentElement.dataset.angle || 0)
    const rect = event.currentTarget.parentElement!.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ index, pointer:event.pointerId, coord:trackPosition(event, angle),
      angle, length:angle % 180 ? rect.height : rect.width, times, first, last })
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!drag || drag.pointer !== event.pointerId) return
    const delta = (trackPosition(event, drag.angle) - drag.coord) / drag.length
    shift(drag.index, delta * width)
  }
  return <div className="ed-strip">
    <div className="ed-axis" style={{ left:points[0]+'%', right:(100-points.at(-1)!)+'%' }}/>
    {blocks.map(({phase,start,end},i) => {
      const left = position(minute(start))
      const right = position(minute(end))
      return right > left && <i key={i} className={'phase-'+phase}
        style={{left:left+'%', width:(right-left)+'%'}}/>
    })}
    <svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none">
      {points.map((point,i) => <line key={marks[i]} x1={point} y1="0" x2={ticks[i]} y2="10"/>)}
    </svg>
    {marks.map((mark,i) => <button key={mark} type="button" disabled={data.confirmed} className={drag?.index === i ? 'moving' : ''}
      style={{left:points[i]+'%'}} title={labels[mark]} aria-label={'Передвинуть · ' + labels[mark]}
      onKeyDown={e => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault()
          shift(i, e.key === 'ArrowLeft' ? -10 : 10)
        }
      }}
      onPointerDown={e => down(e,i)} onPointerMove={move}
      onLostPointerCapture={e => { if (drag?.pointer === e.pointerId) setDrag(undefined) }}>
      {drag?.index === i && <span style={{ left: points[i] < 30 ? 0 : 'auto', right: points[i] > 70 ? 0 : 'auto' }}>
        {labels[mark]} · {day(values[mark]).slice(0,5)} {values[mark].slice(11)}
      </span>}
    </button>)}
    <div className="ed-ticks">
      {marks.map((mark,i) => <time key={mark} dateTime={values[mark]} title={labels[mark]}
        className={drag?.index === i ? 'moving' : ''}>
        <b>{values[mark].slice(11)}</b> {day(values[mark]).slice(0,5)}
      </time>)}
    </div>
  </div>
}

function Interval({ title, span, change, remove, estimate }: {
  title: string; span: Span; change: (value: Span) => void; remove?: () => void; estimate?: string
}) {
  const mins = span.start && span.end ? duration(span.start, span.end) : 0
  const parts = [mins >= 60 && Math.floor(mins / 60) + ' ч', mins % 60 > 0 && mins % 60 + ' мин']
  return <div className="ed-interval">
    <strong>{title}{mins > 0 && <small>{estimate && estimate+' · '}{parts.filter(Boolean).join(' ')}</small>}</strong>
    <label>Начало<input type="datetime-local" aria-label={title + ', начало'} value={span.start}
      onChange={e => change({ ...span, start: e.target.value })} /></label>
    <label>{title === 'Демонтаж' ? 'Конец выгрузки' : 'Окончание'}
      <input type="datetime-local" aria-label={title + ', окончание'} value={span.end}
        onChange={e => change({ ...span, end: e.target.value })} /></label>
    {remove && <button className="icon-btn" type="button" aria-label={'Убрать ' + title} onClick={remove}><Trash2 size={16}/></button>}
  </div>
}

function Import({ open, onClose, ownerHandle }: { open: (job: Job) => void; onClose: () => void; ownerHandle?: string }) {
  const [text, setText] = useState('')
  return <section className="ed">
    <header className="ed-header">
      <button className="icon-btn" onClick={onClose} aria-label="Назад"><ArrowLeft size={20}/></button>
      <h2>Добавление работы</h2>
    </header>
    <div className="ed-scroll">
      <div className="ed-import">
        <div className="ed-lead"><ClipboardPaste size={24}/><h3>Вставьте заявку</h3></div>
        <p>Скопируйте текст целиком. Перед сохранением можно проверить и исправить данные.</p>
        <textarea value={text} aria-label="Текст заявки" placeholder="Описание, площадка, даты и время…"
          onChange={e => setText(e.target.value)}
          onPaste={e => {
            const value = e.clipboardData.getData('text/plain')
            if (value.trim()) { e.preventDefault(); open(parseJob(value, ownerHandle)) }
          }} />
        <div className="ed-import-actions">
          <button className="btn" onClick={() => open(parseJob())}><NotebookPen size={17}/>Ввести вручную</button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => open(parseJob(text, ownerHandle))}>Проверить <ArrowRight size={17}/></button>
        </div>
      </div>
    </div>
  </section>
}

export default function Editor({ job, jobs, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<Job | undefined>(job)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState<{ match: Job; confirm: boolean }>()
  const [adding, setAdding] = useState(false)
  if (!draft) return <Import open={setDraft} onClose={onClose} ownerHandle={jobs.find(j=>j.ownerHandle)?.ownerHandle}/>
  const data = draft
  const locked = data.confirmed
  const totals = summary(data)
  const hasSetup = data.participation !== 'teardown'
  const hasTeardown = data.participation !== 'setup'
  // Derived spans are for display. Only a personal edit or confirmation
  // materializes them, so an ordinary save keeps the forecast responsive.
  const assembly = data.assembly.length ? data.assembly : [plannedAssembly(data)]
  const teardown = data.teardown ?? plannedTeardown(data)
  const unload = hasTeardown ? teardown.end : ''
  const state = job ? stateNames[status(job, minskToday())] + (job.paidOn ? ' · ' + day(job.paidOn) : '') : ''
  function patch(changes: Partial<Job>) {
    setError('')
    setDuplicate(undefined)
    setDraft({ ...data, ...changes })
  }
  function changeMark(mark: TrackMark, value: string) {
    if (mark === 'unload') {
      patch({teardown: {start: data.teardown?.start ?? data.end, end: value}})
      return
    }
    const changes: Partial<Job> = { [mark]: value }
    if (data.assembly.length && (mark === 'load' || mark === 'ready' || (mark === 'setup' && !data.load))) {
      const field = mark === 'ready' ? 'end' : 'start'
      changes.assembly = [{...data.assembly[0], [field]: value}, ...data.assembly.slice(1)]
    }
    if (mark === 'end' && data.teardown && data.teardown.start === data.end) {
      changes.teardown = {...data.teardown, start: value}
    }
    patch(changes)
  }
  async function save(confirm: boolean, acceptDuplicate = false) {
    if (busy) return
    let updated: Job = locked && job
      ? { ...job, earnings: data.earnings.trim() }
      : { ...data, venue: data.venue.trim(), address: data.address.trim(), earnings: data.earnings.trim() }
    if (!locked) {
      if (updated.participation === 'setup') delete updated.teardown
      if (updated.participation === 'teardown') updated.assembly = []
      if (confirm) updated = finalize(updated)
    }
    const reason = validate(updated)
    if (reason) { setError(reason); return }
    if (!locked && !acceptDuplicate && (!job || job.venue !== updated.venue || milestones.some(m => job[m] !== updated[m]))) {
      const match = findDuplicate(updated, jobs)
      if (match) { setDuplicate({ match, confirm }); return }
    }
    setDuplicate(undefined)
    setBusy(true)
    try { await onSave(updated) }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить работу') }
    finally { setBusy(false) }
  }
  function add(changes: Partial<Job>) {
    setAdding(false)
    patch(changes)
  }
  function removeSetup(index: number) {
    const remaining = assembly.filter((_,i) => i !== index)
    patch({assembly: remaining, participation: remaining.length ? data.participation : 'teardown'})
  }

  return <section className="ed">
    <header className="ed-header">
      <button className="icon-btn" disabled={busy} onClick={onClose} aria-label="Назад"><ArrowLeft size={20}/></button>
      <h2>{job ? job.venue : 'Новая работа'}</h2>
      {state && <span className="ed-state">{state}</span>}
      {!locked && job && <button className="btn" disabled={busy || !!duplicate} onClick={() => save(true)}><CheckCheck size={17}/>Завершить</button>}
      {(!locked || data.earnings.trim() !== job?.earnings) &&
        <button className="btn primary" disabled={busy || !!duplicate} onClick={() => save(locked)}><Check size={17}/>{busy ? 'Сохранение…' : 'Готово'}</button>}
    </header>
    {error && <div role="alert" className="ed-error">{error}</div>}
    {duplicate && <div className="ed-row ed-duplicate" role="alert">
      <span>Возможный дубль · {duplicate.match.venue} · {day(data.start && duplicate.match.start ? duplicate.match.start : duplicate.match.load)}</span>
      <button className="btn" onClick={() => setDuplicate(undefined)}>Вернуться</button>
      <button className="btn primary" onClick={() => save(duplicate.confirm, true)}>Сохранить всё равно</button>
    </div>}
    <div className="ed-scroll">
      <fieldset className="ed-layout" disabled={busy || !!duplicate}>
        <fieldset className="ed-panel ed-main">
          <div className="ed-location">
            <label>Площадка<input readOnly={locked} value={data.venue} onChange={e => patch({venue:e.target.value})} placeholder="Название"/></label>
            <label>Адрес<input readOnly={locked} value={data.address} onChange={e => patch({address:e.target.value})} placeholder="Улица, дом"/></label>
          </div>
          <h3>Расписание</h3>
          <Schedule data={data} unload={unload} change={changeMark}/>
          <div className="ed-time">
            {mainMarks.map(mark => (mark !== 'unload' || hasTeardown) && <label key={mark}>
              <span>{labels[mark]}{mark === 'unload' && !data.teardown && unload && <em>Прогноз</em>}</span>
              <input disabled={locked} aria-label={labels[mark]} type="datetime-local"
                value={mark === 'unload' ? unload : data[mark]} onChange={e => changeMark(mark, e.target.value)}/>
            </label>)}
          </div>
          <details className="ed-secondary">
            <summary>Старт монтажа и прибытие на склад <ChevronDown size={16}/></summary>
            <div className="ed-location">
              {(['setup','warehouse'] as const).map(mark => <label key={mark}>{labels[mark]}
                <input disabled={locked} type="datetime-local" value={data[mark]} onChange={e => mark === 'setup'
                  ? changeMark(mark, e.target.value) : patch({warehouse:e.target.value})}/>
              </label>)}
            </div>
          </details>
          <label className="ed-description">Описание
            <textarea readOnly={locked} aria-label="Описание" value={data.description ?? ''} rows={4} onChange={e => patch({description:e.target.value})}/>
          </label>
        </fieldset>
        <section className="ed-panel ed-vol">
          <h3>Объём работы</h3>
          <div className="ed-figures">
            {metrics.map(([key, title]) => <label key={key}>{title}
              <input disabled={locked} inputMode={key === 'crew' ? 'numeric' : 'decimal'} placeholder="—" value={data[key]}
                onChange={e => patch({ [key]: e.target.value })}/></label>)}
          </div>
          <label>Заработок, BYN<input inputMode="decimal" placeholder="—" value={data.earnings} onChange={e => patch({earnings:e.target.value})}/></label>
          {data.previousEarnings !== undefined && <small className="ed-previous">Прежняя сумма · {data.previousEarnings ? data.previousEarnings + ' BYN' : 'не указана'}</small>}
          {data.paymentChange && <small>{data.paymentChange === 'cancelled' ? 'Оплата отменена' : 'Дата оплаты изменена'}</small>}
          <details>
            <summary><NotebookPen size={16}/> Заметка <ChevronDown size={16}/></summary>
            <textarea readOnly={locked} aria-label="Заметка" rows={3} value={data.note} onChange={e => patch({note:e.target.value})}/>
          </details>
        </section>
        <fieldset className="ed-panel ed-facts" disabled={locked}>
          <div className="ed-row">
            <h3>Личное участие</h3>
            {!locked && <button className="btn ed-toggle" aria-expanded={adding}
              onClick={() => setAdding(!adding)}><Plus size={16}/>Добавить</button>}
          </div>
          {adding && <div className="ed-row ed-add">
            {hasSetup
              ? <button className="btn" onClick={() => add({assembly:[...assembly,blank()]})}>Домонтаж</button>
              : <button className="btn" onClick={() => add({participation:'both'})}>Монтаж</button>}
            {!hasTeardown && <button className="btn" onClick={() => add({participation:'both'})}>Демонтаж</button>}
            {!data.duty && <button className="btn" onClick={() => add({duty:blank()})}>Дежурство</button>}
          </div>}
          <div className="ed-row ed-totals">
            {data.participation !== 'teardown' && <span>Монтаж <b>{totals.setup}</b></span>}
            {data.participation !== 'setup' && <span>Демонтаж <b>{totals.teardown}</b></span>}
            {data.duty && <span>Дежурство <b>{totals.duty}</b></span>}
          </div>
          {hasSetup && assembly.map((span,i) =>
            <Interval key={i} title={i ? 'Домонтаж' : 'Монтаж'} span={span}
              estimate={data.assembly.length ? undefined : 'План'}
              change={value => patch({ assembly:assembly.map((prev,k) => i === k ? value : prev) })}
              remove={locked || (!hasTeardown && assembly.length === 1) ? undefined : () => removeSetup(i)}/>)}
          {hasTeardown &&
            <Interval title="Демонтаж" span={teardown} change={value => patch({teardown:value})}
              estimate={data.teardown ? undefined : 'Прогноз'}
              remove={locked || !hasSetup ? undefined : () => patch({participation:'setup',teardown:undefined})}/>}
          {data.duty && <Interval title="Дежурство" span={data.duty} change={value => patch({duty:value})}
            remove={locked ? undefined : () => patch({duty:undefined})}/>}
        </fieldset>
      </fieldset>
    </div>
  </section>
}
