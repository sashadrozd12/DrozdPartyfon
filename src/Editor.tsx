import { useState } from 'react'
import { ArrowLeft, ArrowRight, Check, CheckCheck, ChevronDown, ClipboardPaste, NotebookPen, Plus, Trash2 } from 'lucide-react'
import { joinsSetup, joinsTeardown, milestones, type Job, type Mark, type Span } from './model.ts'
import { summary, showEvent, validate, duration, stateNames, status, findDuplicate, plannedAssembly, plannedTeardown, finalize } from './domain.ts'
import { minskToday } from './time.ts'
import { parseJob, importJob, supplementJob } from './parse.ts'
import { StaffList } from './Staff.tsx'
import { History, JobDetails, fieldNames, fieldValue } from './JobDetails.tsx'
import { Payment } from './Payment.tsx'
import { phases, type Block } from './timeline.ts'
import { TimeLabel, TimeTrack, type TrackPoint } from './TimeTrack.tsx'
import './editor.css'

type MainMark = 'load'|'ready'|'start'|'end'|'tearStart'|'unload'
type TrackMark = MainMark | Mark
const labels: Record<Mark | MainMark, string> = {
  load: 'Загрузка на складе', setup: 'Старт монтажа', ready: 'Готовность',
  start: 'Начало ивента', end: 'Конец ивента', warehouse: 'Прибытие на склад', unload: 'Конец выгрузки', tearStart: 'Начало демонтажа',
}
const metrics = [
  ['mass', 'Масса, кг'], ['power', 'Мощность, Вт'], ['volume', 'Объём, м³'],
] as const
const blank = (): Span => ({ start: '', end: '' })
const day = (value: string) => value.slice(0, 10).split('-').reverse().join('.')

type Props = { job?: Job; jobs: Job[]; onSave: (job: Job) => Promise<void>; onClose: () => void }

function Schedule({ data, blocks, change }: {
  data: Job; blocks: Block[]; change: (key: TrackMark, value: string) => void
}) {
  const tear = data.teardown ?? plannedTeardown(data)
  const first = data.assembly[0] ?? plannedAssembly(data)
  const fallback = !data.load && !!data.setup
  const points: TrackPoint[] = []
  const secondary: Mark[] = []
  function mark(id:TrackMark,value:string,limits:Partial<TrackPoint>={}){
    points.push({id,label:labels[id],value,...limits})
  }
  if(joinsSetup(data)){
    mark(fallback?'setup':'load',first.start,{max:fallback?undefined:data.setup})
    mark('ready',first.end,{min:data.setup,near:data.setup||first.start||data.start||data.end||tear.start})
    secondary.push(fallback?'load':'setup')
  }
  if(showEvent(data)){
    mark('start',data.start)
    mark('end',data.end)
  }
  if(joinsTeardown(data)){
    mark('tearStart',tear.start,{near:data.end||data.start||first.end||first.start||data.warehouse})
    mark('unload',tear.end,{hint:!data.teardown && tear.end?'Прогноз':undefined})
    secondary.push('warehouse')
  }
  return <>
    <TimeTrack points={points} blocks={blocks} locked={false}
      onChange={(id,value) => change(id as TrackMark,value)}/>
    {!!secondary.length && <details className="ed-secondary">
      <summary>{secondary.map(id=>labels[id]).join(' · ')} <ChevronDown size={16}/></summary>
      <div className="ed-location">
        {secondary.map(id => <TimeLabel key={id} point={{id,label:labels[id],value:data[id],
          near:id==='warehouse'?tear.start||data.end||first.start:first.start||first.end||data.start||tear.start,
          after:id==='warehouse'?tear.start:id==='setup'?data.load:undefined}}
          locked={false} onChange={value => change(id,value)}/>)}
      </div>
    </details>}
  </>
}

type IntervalKind = 'extra' | 'duty'
const titles = { extra:'Домонтаж', duty:'Дежурство' }
function Interval({ data, kind, span, change, remove, blocks }: {
  data: Job; kind: IntervalKind; span: Span; change: (value: Span) => void
  remove?: () => void; blocks: Block[]
}) {
  const title = titles[kind]
  const mins = duration(span.start, span.end)
  const parts = [mins >= 60 && Math.floor(mins / 60) + ' ч', mins % 60 > 0 && mins % 60 + ' мин']
  const range = kind === 'duty' ? {start:data.start, end:data.end}
    : kind === 'extra' && data.ready && data.ready < data.start ? {start:data.ready, end:data.start}
    : plannedAssembly(data)
  const points = (['start','end'] as const).map(id => ({
    id, value:span[id], label:title + (id === 'start' ? ', начало' : ', окончание'),
    short:id === 'start' ? 'Начало' : 'Окончание',
    min:kind === 'duty' ? data.start : undefined, max:kind === 'duty' ? data.end : undefined,
  }))
  const colors = blocks.filter(b => {
    if (kind === 'duty') return b.phase === 'duty'
    return (b.phase === 'setup' || b.phase === 'load') && b.start >= span.start && b.end <= span.end
  })
  return <div className="ed-interval" data-kind={kind}>
    <div className="ed-row">
      <strong>{title}</strong>
      {mins > 0 && <small>{parts.filter(Boolean).join(' ')}</small>}
      {remove && <button className="icon-btn" type="button" aria-label={'Убрать ' + title} onClick={remove}><Trash2 size={16}/></button>}
    </div>
    <TimeTrack compact points={points} range={range} blocks={colors} locked={false}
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
        <p>Вставьте заявку вместе со списком сотрудников. Перед сохранением можно проверить и исправить данные.</p>
        <textarea value={text} aria-label="Текст заявки" placeholder="Описание, площадка, даты, время и сотрудники…"
          onChange={e => setText(e.target.value)}/>
        <div className="ed-import-actions">
          <button className="btn" onClick={() => open(parseJob())}><NotebookPen size={17}/>Ввести вручную</button>
          <button className="btn primary" disabled={!text.trim()} onClick={() => open(importJob(text))}>Проверить <ArrowRight size={17}/></button>
        </div>
      </div>
    </div>
  </section>
}

function Supplement({job,onApply,onClose}:{job:Job;onApply:(changes:Partial<Job>)=>void;onClose:()=>void}){
  const [text,setText]=useState('')
  const [changes,setChanges]=useState<Partial<Job>>()
  const entries=Object.entries(changes??{})
  return <section className="ed">
    <header className="ed-header">
      <button className="icon-btn" type="button" aria-label="Назад к работе" onClick={onClose}><ArrowLeft/></button>
      <h2>Дополнить · {job.venue}</h2>
    </header>
    <div className="ed-scroll">
      <div className="ed-import">
        <p>Вставьте обновлённую заявку, её часть или сотрудников. Пустые и отсутствующие поля сохранят прежние значения.</p>
        <textarea aria-label="Дополнение к работе" value={text} placeholder="Заявка или новые сведения…"
          onChange={e=>{setText(e.target.value);setChanges(undefined)}}/>
        <button className="btn" disabled={!text.trim()} onClick={()=>setChanges(supplementJob(job,text))}>Проверить изменения</button>
        {changes && <>
          {entries.length ? <div className="ed-update-preview">
            {entries.map(([key,after])=><div key={key}>
              <strong>{fieldNames[key]??key}</strong>
              <span>{fieldValue(key,job[key as keyof Job])} → {fieldValue(key,after)}</span>
            </div>)}
          </div> : <p role="status">Новых распознанных данных нет.</p>}
          {!!entries.length && <>
            <p>Изменения попадут в редактор. Для сохранения нажмите «Готово».</p>
            <button className="btn primary" onClick={()=>onApply(changes)}>Применить изменения</button>
          </>}
        </>}
      </div>
    </div>
  </section>
}

function Participation({job,patch}:{job:Job;patch:(changes:Partial<Job>)=>void}){
  const setup=joinsSetup(job), tear=joinsTeardown(job)
  const choice=(a:boolean,b:boolean)=>patch({participation:a?(b?'both':'setup'):(b?'teardown':'none')})
  const options:[string,boolean,()=>void][]=[
    ['Монтаж',setup,()=>choice(!setup,tear)],
    ['Демонтаж',tear,()=>choice(setup,!tear)],
    ['Дежурство',!!job.duty,()=>patch({duty:job.duty?undefined:{start:job.start,end:job.end}})],
    ['Водитель',!!job.driver,()=>patch({driver:!job.driver})],
  ]
  return <section className="ed-facts">
    <h3>Личное участие</h3>
    <div>{options.map(([name,active,toggle])=>
      <button key={name} type="button" role="checkbox" aria-checked={active} onClick={toggle}>{name}</button>)}</div>
  </section>
}

export default function Editor({ job, jobs, onSave, onClose }: Props) {
  const [draft, setDraft] = useState<Job | undefined>(job)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [duplicate, setDuplicate] = useState<{ match: Job; confirm: boolean }>()
  const [editing,setEditing] = useState(!job?.confirmed)
  const [paying,setPaying] = useState(false)
  const [supplementing,setSupplementing] = useState(false)
  if (!draft) return <Import open={setDraft} onClose={onClose}/>
  if (supplementing) return <Supplement job={draft} onClose={()=>setSupplementing(false)}
    onApply={changes=>{setDraft({...draft,...changes});setSupplementing(false);setEditing(true);setError('');setDuplicate(undefined)}}/>
  const data = draft
  const totals = summary(data)
  const blocks = phases(data)
  const hasSetup = joinsSetup(data)
  const hasTeardown = joinsTeardown(data)
  // Derived spans are for display. Only a personal edit or confirmation
  // materializes them, so an ordinary save keeps the forecast responsive.
  const assembly = data.assembly.length ? data.assembly : [plannedAssembly(data)]
  const state = job ? stateNames[status(job, minskToday())] : ''
  function patch(changes: Partial<Job>) {
    setError('')
    setDuplicate(undefined)
    setDraft({ ...data, ...changes })
  }
  function changeMark(mark: TrackMark, value: string) {
    if (mark === 'unload' || mark === 'tearStart') {
      const current=data.teardown??plannedTeardown(data)
      patch({teardown:{...current,[mark==='unload'?'end':'start']:value}})
      return
    }
    const changes: Partial<Job> = { [mark]: value }
    if (data.assembly.length && (mark === 'load' || mark === 'ready' || (mark === 'setup' && !data.load))) {
      const field = mark === 'ready' ? 'end' : 'start'
      changes.assembly = [{...data.assembly[0], [field]: value}, ...data.assembly.slice(1)]
    }
    if (data.duty && (mark==='start'||mark==='end') && (!data.duty[mark] || data.duty[mark]===data[mark])) {
      changes.duty={...data.duty,[mark]:value}
    }
    if (mark === 'end' && data.teardown && data.teardown.start === data.end) {
      changes.teardown = {...data.teardown, start: value}
    }
    patch(changes)
  }
  async function save(confirm: boolean, acceptDuplicate = false) {
    if (busy) return
    let updated: Job = { ...data, venue:data.venue.trim(), address:data.address.trim(), earnings:data.earnings.trim() }
    if (!hasTeardown) delete updated.teardown
    if (!hasSetup) updated.assembly = []
    if (confirm || updated.confirmed) updated = finalize(updated)
    const reason = validate(updated)
    if (reason) { setError(reason); return }
    if (!acceptDuplicate && (!job || job.venue !== updated.venue || milestones.some(m => job[m] !== updated[m]))) {
      const match = findDuplicate(updated, jobs)
      if (match) { setDuplicate({ match, confirm }); return }
    }
    setDuplicate(undefined)
    setBusy(true)
    try { await onSave(updated) }
    catch (e) { setError(e instanceof Error ? e.message : 'Не удалось сохранить работу') }
    finally { setBusy(false) }
  }

  return <section className="ed">
    <header className="ed-header">
      <button className="icon-btn" disabled={busy} onClick={onClose} aria-label="Назад"><ArrowLeft size={20}/></button>
      <h2>{job ? job.venue : 'Новая работа'}</h2>
      {state && <span className="ed-state">{state}</span>}
      {editing && !data.confirmed && job && <button className="btn" disabled={busy || !!duplicate} onClick={() => save(true)}><CheckCheck size={17}/>Завершить</button>}
      {editing && <button className="btn primary" disabled={busy || !!duplicate} onClick={() => save(false)}>{busy ? 'Сохранение…' : 'Готово'}</button>}
      {!editing && <button className={data.paidOn?'btn primary':'btn'} onClick={()=>setEditing(true)}>Изменить</button>}
      {!editing && !data.paidOn && <button className="btn primary" onClick={()=>setPaying(true)}>Внести оплату</button>}
    </header>
    {paying && <Payment jobs={[data]} today={minskToday()} onSave={rows=>onSave(rows[0])} onClose={()=>setPaying(false)}/>}
    {!editing && <JobDetails job={data} onSupplement={()=>setSupplementing(true)}/>}
    {error && <div role="alert" className="ed-error">{error}</div>}
    {duplicate && <div className="ed-row ed-duplicate" role="alert">
      <span>Возможный дубль · {duplicate.match.venue} · {day(data.start && duplicate.match.start ? duplicate.match.start : duplicate.match.load)}</span>
      <button className="btn" onClick={() => setDuplicate(undefined)}>Вернуться</button>
      <button className="btn primary" onClick={() => save(duplicate.confirm, true)}>Сохранить всё равно</button>
    </div>}
    {editing && <div className="ed-scroll">
      <fieldset className="ed-layout" disabled={busy || !!duplicate}>
        <fieldset className="ed-panel ed-main">
          <div className="ed-location">
            <label>Площадка<input value={data.venue} onChange={e => patch({venue:e.target.value})} placeholder="Название"/></label>
            <label>Адрес<input value={data.address} onChange={e => patch({address:e.target.value})} placeholder="Улица, дом"/></label>
          </div>
          <Participation job={data} patch={patch}/>
          <div className="ed-row ed-totals">
            <h3>Расписание</h3>
            {hasSetup && <span>Монтаж <b>{totals.setup}</b></span>}
            {hasTeardown && <span>Демонтаж <b>{totals.teardown}</b></span>}
            {data.duty && <span>Дежурство <b>{totals.duty}</b></span>}
            {hasSetup && <button className="btn" onClick={()=>patch({assembly:[...assembly,blank()]})}><Plus/>Домонтаж</button>}
          </div>
          <Schedule data={data} blocks={blocks} change={changeMark}/>
          {hasSetup && assembly.slice(1).map((span,i)=>
            <Interval key={i} data={data} blocks={blocks} kind="extra" span={span}
              change={value=>patch({assembly:assembly.map((s,k)=>k===i+1?value:s)})}
              remove={()=>patch({assembly:assembly.filter((_,k)=>k!==i+1)})}/>)}
          {data.duty && <Interval data={data} blocks={blocks} kind="duty" span={data.duty} change={duty=>patch({duty})}/>}
        </fieldset>
        <section className="ed-panel ed-info">
          <label className="ed-description">Описание
            <textarea aria-label="Описание" value={data.description ?? ''} rows={4} onChange={e => patch({description:e.target.value})}/>
          </label>
          <details>
            <summary><NotebookPen size={16}/> Заметка <ChevronDown size={16}/></summary>
            <textarea aria-label="Заметка" rows={3} value={data.note} onChange={e => patch({note:e.target.value})}/>
          </details>
        </section>
        <section className="ed-panel ed-vol">
          <h3>Объём работы</h3>
          <div className="ed-figures">
            {metrics.map(([key, title]) => <label key={key}>{title}
              <input inputMode="decimal" placeholder="—" value={data[key]}
                onChange={e => patch({ [key]: e.target.value })}/></label>)}
          </div>
          <StaffList job={data} onChange={patch}/>
          <div className="ed-figures">
            <label>Приоритет проекта<input placeholder="—" value={data.projectValue ?? ''} onChange={e => patch({projectValue:e.target.value})}/></label>
            <label>Цена, BYN<input inputMode="decimal" placeholder="—" value={data.earnings} onChange={e => patch({earnings:e.target.value})}/></label>
          </div>
          {data.paidOn && <button type="button" className="btn" onClick={()=>setPaying(true)}>Изменить оплату</button>}
          {data.previousEarnings !== undefined && <small className="ed-previous">Прежняя сумма · {data.previousEarnings ? data.previousEarnings + ' BYN' : 'не указана'}</small>}
          {data.paymentChange && <small>{data.paymentChange === 'cancelled' ? 'Оплата отменена' : 'Дата оплаты изменена'}</small>}
        </section>
        <section className="ed-panel ed-actions">
          <button type="button" className="btn" onClick={()=>setSupplementing(true)}><ClipboardPaste/>Дополнить</button>
          <History job={data}/>
        </section>
      </fieldset>
    </div>}
  </section>
}
