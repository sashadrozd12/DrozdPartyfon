import { useState, type PointerEvent } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, ClipboardPaste, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { milestones, type Job, type Mark, type Span } from './model.ts'
import { summary, validate, duration, stateNames, status, findDuplicate } from './domain.ts'
import { minskToday } from './time.ts'
import { parseJob } from './parse.ts'
import './editor.css'

const labels: Record<Mark, string> = {
  load: 'Загрузка на складе', setup: 'Старт монтажа', ready: 'Готовность',
  start: 'Начало ивента', end: 'Конец ивента', warehouse: 'Прибытие на склад',
}
const metrics = [
  ['mass', 'Масса, кг'], ['power', 'Мощность, Вт'], ['volume', 'Объём, м³'], ['crew', 'Сотрудники'],
] as const
const participation = [['both', 'Оба этапа'], ['setup', 'Только монтаж'], ['teardown', 'Только демонтаж']] as const
const blank = (): Span => ({ start: '', end: '' })
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('.')

type Props = { job?: Job; jobs: Job[]; onSave: (job: Job) => Promise<void>; onClose: () => void }

type Drag = { index: number; pointer: number; coord: number; angle: number; length: number; times: number[] }

function trackPosition(event: PointerEvent<HTMLButtonElement>, angle: number) {
  switch (angle) {
    case 90: return event.clientY
    case 180: return -event.clientX
    case 270: return -event.clientY
    default: return event.clientX
  }
}

function Schedule({ data, patch }: { data: Job; patch: (changes: Partial<Job>) => void }) {
  const [drag, setDrag] = useState<Drag>()
  const marks = milestones.filter(key => data[key])
  const times = marks.map(key => Date.parse(data[key] + 'Z') / 60000)
  if (times.length < 2 || times.some((t, i) => !Number.isFinite(t) || (i > 0 && times[i - 1] > t))) return null
  const base = drag?.times ?? times
  const length = base[base.length - 1] - base[0]
  if (length <= 0) return null
  // Leave room outside the first/last marks. Freeze the scale during a drag.
  const width = length / .88
  const points = times.map(min => Math.max(0, Math.min(100, 6 + (min - base[0]) * 100 / width)))
  function down(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (drag || event.button !== 0) return
    const angle = Number(document.documentElement.dataset.angle || 0)
    const rect = event.currentTarget.parentElement!.getBoundingClientRect()
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({ index, pointer:event.pointerId, coord:trackPosition(event, angle),
      angle, length:angle % 180 ? rect.height : rect.width, times })
  }
  function move(event: PointerEvent<HTMLButtonElement>) {
    if (!drag || drag.pointer !== event.pointerId) return
    const delta = (trackPosition(event, drag.angle) - drag.coord) / drag.length
    const i = drag.index
    const min = drag.times[i - 1] ?? base[0] - width * .06
    const max = drag.times[i + 1] ?? base[base.length - 1] + width * .06
    const next = Math.round(Math.max(min, Math.min(max, drag.times[i] + delta * width)))
    patch({ [marks[i]]: new Date(next * 60000).toISOString().slice(0,16) })
  }
  return <div className="ed-strip">
    {marks.slice(0,-1).map((mark,i) => <i key={mark}
      className={milestones.indexOf(marks[i + 1]) !== milestones.indexOf(mark) + 1 ? 'ed-gap' : ''}
      style={{ left:points[i]+'%', width:points[i+1]-points[i]+'%' }}/>)}
    {marks.map((mark,i) => <button key={mark} type="button" className={drag?.index === i ? 'moving' : ''}
      style={{left:points[i]+'%'}} title={labels[mark]} aria-label={'Передвинуть · ' + labels[mark]}
      onPointerDown={e => down(e,i)} onPointerMove={move}
      onLostPointerCapture={e => { if (drag?.pointer === e.pointerId) setDrag(undefined) }}>
      {drag?.index === i && <span style={{ left: points[i] < 30 ? 0 : 'auto', right: points[i] > 70 ? 0 : 'auto' }}>
        {labels[mark]} · {day(data[mark]).slice(0,5)} {data[mark].slice(11)}
      </span>}
    </button>)}
  </div>
}

function Interval({ title, span, change, remove }: {
  title: string; span: Span; change?: (value: Span) => void; remove?: () => void
}) {
  const mins = span.start && span.end ? duration(span.start, span.end) : 0
  const parts = [mins >= 60 && Math.floor(mins / 60) + ' ч', mins % 60 > 0 && mins % 60 + ' мин']
  return <div className="ed-interval">
    <strong>{title}{mins > 0 && <small>{parts.filter(Boolean).join(' ')}</small>}</strong>
    <label>Начало<input type="datetime-local" aria-label={title + ', начало'} value={span.start}
      onChange={e => change?.({ ...span, start: e.target.value })} /></label>
    <label>{title === 'Демонтаж' ? 'Конец выгрузки' : 'Окончание'}
      <input type="datetime-local" aria-label={title + ', окончание'} value={span.end}
        onChange={e => change?.({ ...span, end: e.target.value })} /></label>
    {remove && <button className="icon-btn" type="button" aria-label={'Убрать ' + title} onClick={remove}><Trash2 size={16}/></button>}
  </div>
}

function Import({ open, onClose }: { open: (job: Job) => void; onClose: () => void }) {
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
            if (value.trim()) { e.preventDefault(); open(parseJob(value)) }
          }} />
        <div className="ed-import-actions">
          <button className="btn" onClick={() => open(parseJob())}><NotebookPen size={17}/>Ввести вручную</button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => open(parseJob(text))}>Проверить <ArrowRight size={17}/></button>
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
  if (!draft) return <Import open={setDraft} onClose={onClose}/>
  const data = draft
  const locked = data.confirmed
  const totals = summary(data)
  const state = job ? stateNames[status(job, minskToday())] + (job.paidOn ? ' · ' + day(job.paidOn) : '') : ''
  function patch(changes: Partial<Job>) {
    setError('')
    setDuplicate(undefined)
    setDraft({ ...data, ...changes })
  }
  async function save(confirm: boolean, acceptDuplicate = false) {
    if (busy) return
    const updated: Job = locked && job
      ? { ...job, earnings: data.earnings.trim() }
      : { ...data, venue: data.venue.trim(), address: data.address.trim(), earnings: data.earnings.trim(), confirmed: confirm }
    if (!locked) {
      if (updated.participation === 'setup') delete updated.teardown
      if (updated.participation === 'teardown') updated.assembly = []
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
  function addSetup() {
    const span = data.assembly.length ? blank() : { start: data.load, end: data.ready }
    patch({ assembly: [...data.assembly, span] })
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
        <fieldset className="ed-panel ed-main" disabled={locked}>
          <div className="ed-location">
            <label>Площадка<input value={data.venue} onChange={e => patch({venue:e.target.value})} placeholder="Название"/></label>
            <label>Адрес<input value={data.address} onChange={e => patch({address:e.target.value})} placeholder="Улица, дом"/></label>
          </div>
          <h3>Расписание</h3>
          {!locked && <Schedule data={data} patch={patch}/>}
          <div className="ed-time">
            {milestones.map(mark => <label key={mark}>{labels[mark]}<input type="datetime-local"
              value={data[mark]} onChange={e => patch({ [mark]: e.target.value })}/></label>)}
          </div>
          {job && data.originalPlan && <details className="ed-original">
            <summary>Исходный план <ChevronDown size={16}/></summary>
            <dl>{milestones.map(mark => {
              const value = data.originalPlan![mark]
              return <div key={mark}><dt>{labels[mark]}</dt><dd>{value ? day(value) + ' · ' + value.slice(11) : '—'}</dd></div>
            })}</dl>
          </details>}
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
            <textarea disabled={locked} aria-label="Заметка" rows={3} value={data.note} onChange={e => patch({note:e.target.value})}/>
          </details>
        </section>
        <fieldset className="ed-panel ed-facts" disabled={locked}>
          <div className="ed-row">
            <h3>Личное участие</h3>
            <div className="ed-switch">
              {participation.map(([kind, title]) => <button key={kind} aria-pressed={data.participation === kind}
                onClick={() => patch({participation:kind})}>{title}</button>)}
            </div>
          </div>
          <div className="ed-row ed-totals">
            {data.participation !== 'teardown' && <span>Монтаж <b>{totals.setup}</b></span>}
            {data.participation !== 'setup' && <span>Демонтаж <b>{totals.teardown}</b></span>}
            {data.duty && <span>Дежурство <b>{totals.duty}</b></span>}
          </div>
          {data.participation !== 'teardown' && data.assembly.map((span,i) =>
            <Interval key={i} title={i ? 'Домонтаж' : 'Монтаж'} span={span}
              change={value => patch({ assembly:data.assembly.map((prev,k) => i === k ? value : prev) })}
              remove={locked ? undefined : () => patch({assembly:data.assembly.filter((_,k) => i !== k)})}/>)}
          {data.participation !== 'setup' && data.teardown &&
            <Interval title="Демонтаж" span={data.teardown} change={value => patch({teardown:value})}
              remove={locked ? undefined : () => patch({teardown:undefined})}/>}
          {data.duty && <Interval title="Дежурство" span={data.duty} change={value => patch({duty:value})}
            remove={locked ? undefined : () => patch({duty:undefined})}/>}
          {!locked && <div className="ed-row ed-add">
            {data.participation !== 'teardown' && <button className="btn" onClick={addSetup}><Plus size={16}/>{data.assembly.length ? 'Домонтаж' : 'Факт монтажа'}</button>}
            {data.participation !== 'setup' && !data.teardown && <button className="btn" onClick={() => patch({teardown:{start:data.end, end:''}})}><Plus size={16}/>Демонтаж</button>}
            {!data.duty && <button className="btn" onClick={() => patch({duty:blank()})}><Plus size={16}/>Дежурство</button>}
          </div>}
        </fieldset>
      </fieldset>
    </div>
  </section>
}
