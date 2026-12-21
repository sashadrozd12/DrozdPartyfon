import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, ClipboardPaste, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { milestones, type Job, type Mark, type Span } from './model.ts'
import { summary, validate, duration, stateNames, status, findDuplicate, plannedAssembly, plannedTeardown, finalize } from './domain.ts'
import { minskToday } from './time.ts'
import { parseJob, parseStaff } from './parse.ts'
import { phases, type Block } from './timeline.ts'
import { TimeLabel, TimeTrack, type TrackPoint } from './TimeTrack.tsx'
import './editor.css'

const mainMarks = ['load', 'ready', 'start', 'end', 'unload'] as const
type MainMark = typeof mainMarks[number]
type TrackMark = MainMark | Mark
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

function Schedule({ data, blocks, unload, change }: {
  data: Job; blocks: Block[]; unload: string; change: (key: TrackMark, value: string) => void
}) {
  const values = { ...data, unload }
  const fallback = !data.load && !!data.setup
  const points: TrackPoint[] = mainMarks
    .filter(mark => mark !== 'unload' || data.participation !== 'setup')
    .map(mark => {
      const id = mark === 'load' && fallback ? 'setup' : mark
      return {
        id, label: labels[id], value: values[id],
        min: id === 'ready' ? data.setup : id === 'unload' ? data.teardown?.start : undefined,
        max: id === 'load' ? data.setup : undefined,
        hint: id === 'unload' && !data.teardown && unload ? 'Прогноз' : undefined,
      }
    })
  const secondary: Mark[] = [fallback ? 'load' : 'setup', 'warehouse']
  return <>
    <TimeTrack points={points} blocks={blocks} locked={data.confirmed}
      onChange={(id,value) => change(id as TrackMark,value)}/>
    <details className="ed-secondary">
      <summary>{labels[secondary[0]]} и прибытие на склад <ChevronDown size={16}/></summary>
      <div className="ed-location">
        {secondary.map(id => <TimeLabel key={id} point={{id,label:labels[id],value:data[id]}}
          locked={data.confirmed} onChange={value => change(id,value)}/>)}
      </div>
    </details>
  </>
}

type IntervalKind = 'setup' | 'extra' | 'teardown' | 'duty'
const titles = { setup:'Монтаж', extra:'Домонтаж', teardown:'Демонтаж', duty:'Дежурство' }
function Interval({ data, kind, span, change, remove, estimate, blocks }: {
  data: Job; kind: IntervalKind; span: Span; change: (value: Span) => void
  remove?: () => void; estimate?: string; blocks: Block[]
}) {
  const title = titles[kind]
  const mins = duration(span.start, span.end)
  const parts = [mins >= 60 && Math.floor(mins / 60) + ' ч', mins % 60 > 0 && mins % 60 + ' мин']
  const range = kind === 'duty' ? {start:data.start, end:data.end}
    : kind === 'teardown' ? plannedTeardown(data)
    : kind === 'extra' && data.ready && data.ready < data.start ? {start:data.ready, end:data.start}
    : plannedAssembly(data)
  const points = (['start','end'] as const).map(id => ({
    id, value:span[id], label:title + (id === 'start' ? ', начало' : ', окончание'),
    short:id === 'start' ? 'Начало' : kind === 'teardown' ? 'Конец выгрузки' : 'Окончание',
    min:kind === 'duty' ? data.start : undefined, max:kind === 'duty' ? data.end : undefined,
  }))
  const colors = blocks.filter(b => {
    if (kind === 'duty') return b.phase === 'duty'
    if (kind === 'teardown') return b.phase === 'tear' || b.phase === 'back' || b.reserveFor === 'back'
    if (b.phase === 'buffer') return kind === 'setup' && b.reserveFor === 'setup'
    return (b.phase === 'setup' || b.phase === 'load') && b.start >= span.start && b.end <= span.end
  })
  return <div className="ed-interval" data-kind={kind}>
    <div className="ed-row">
      <strong>{title}</strong>
      {mins > 0 && <small>{estimate && estimate+' · '}{parts.filter(Boolean).join(' ')}</small>}
      {remove && <button className="icon-btn" type="button" aria-label={'Убрать ' + title} onClick={remove}><Trash2 size={16}/></button>}
    </div>
    <TimeTrack compact points={points} range={range} blocks={colors} locked={data.confirmed}
      onChange={(id,value) => change({...span, [id]:value})}/>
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

function StaffImport({ apply }: { apply: (crew: string) => void }) {
  const [message,setMessage] = useState('')
  function read(text: string) {
    const { crew } = parseStaff(text)
    if (!crew) {
      setMessage('Сотрудники не распознаны. Скопируйте строки вместе с ролями.')
      return
    }
    apply(crew)
    setMessage('Распознано сотрудников · ' + crew)
  }
  return <details className="ed-staff">
    <summary><ClipboardPaste size={16}/>Вставить персонал<ChevronDown size={16}/></summary>
    <textarea rows={2} aria-label="Таблица сотрудников" placeholder="Вставьте список из CRM с ролями сотрудников"
      onPaste={event => {
        const table = event.clipboardData.getData('text/plain')
        if (table) { event.preventDefault(); read(table) }
      }}
      value="" onChange={event => read(event.target.value)}/>
    <small role="status">{message}</small>
  </details>
}

export default function Editor({ job, jobs, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<Job | undefined>(job)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState<{ match: Job; confirm: boolean }>()
  const [adding, setAdding] = useState(false)
  if (!draft) return <Import open={setDraft} onClose={onClose}/>
  const data = draft
  const locked = data.confirmed
  const totals = summary(data)
  const blocks = phases(data)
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
          <Schedule data={data} blocks={blocks} unload={unload} change={changeMark}/>
        </fieldset>
        <section className="ed-panel ed-info">
          <label className="ed-description">Описание
            <textarea readOnly={locked} aria-label="Описание" value={data.description ?? ''} rows={4} onChange={e => patch({description:e.target.value})}/>
          </label>
          <details>
            <summary><NotebookPen size={16}/> Заметка <ChevronDown size={16}/></summary>
            <textarea readOnly={locked} aria-label="Заметка" rows={3} value={data.note} onChange={e => patch({note:e.target.value})}/>
          </details>
        </section>
        <section className="ed-panel ed-vol">
          <h3>Объём работы</h3>
          <div className="ed-figures">
            {metrics.map(([key, title]) => <label key={key}>{title}
              <input disabled={locked} inputMode={key === 'crew' ? 'numeric' : 'decimal'} placeholder="—" value={data[key]}
                onChange={e => patch({ [key]: e.target.value })}/></label>)}
          </div>
          {!locked && <StaffImport apply={crew => patch({crew})}/>}
          <div className="ed-figures">
            <label>Ценность проекта<input readOnly={locked} placeholder="—" value={data.projectValue ?? ''} onChange={e => patch({projectValue:e.target.value})}/></label>
            <label>Заработок, BYN<input inputMode="decimal" placeholder="—" value={data.earnings} onChange={e => patch({earnings:e.target.value})}/></label>
          </div>
          {data.previousEarnings !== undefined && <small className="ed-previous">Прежняя сумма · {data.previousEarnings ? data.previousEarnings + ' BYN' : 'не указана'}</small>}
          {data.paymentChange && <small>{data.paymentChange === 'cancelled' ? 'Оплата отменена' : 'Дата оплаты изменена'}</small>}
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
            <Interval key={i} data={data} blocks={blocks} kind={i ? 'extra' : 'setup'} span={span}
              estimate={data.assembly.length ? undefined : 'План'}
              change={value => patch({ assembly:assembly.map((prev,k) => i === k ? value : prev) })}
              remove={locked || (!hasTeardown && assembly.length === 1) ? undefined : () => removeSetup(i)}/>)}
          {hasTeardown &&
            <Interval data={data} blocks={blocks} kind="teardown" span={teardown} change={value => patch({teardown:value})}
              estimate={data.teardown ? undefined : 'Прогноз'}
              remove={locked || !hasSetup ? undefined : () => patch({participation:'setup',teardown:undefined})}/>}
          {data.duty && <Interval data={data} blocks={blocks} kind="duty" span={data.duty} change={value => patch({duty:value})}
            remove={locked ? undefined : () => patch({duty:undefined})}/>}
        </fieldset>
      </fieldset>
    </div>
  </section>
}
