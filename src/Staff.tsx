import { useState } from 'react'
import { ArrowLeft, ArrowRight, ChevronDown, Plus, Users } from 'lucide-react'
import type { Job, StaffMember } from './model.ts'
import { parseStaff } from './parse.ts'
import './staff.css'

type ChangeStaff = (patch: Partial<Job>) => void

function StaffRows({staff}: {staff: StaffMember[]}) {
  return <ul className="staff-rows">
    {staff.map(({name, nickname, role, grade, task}, i) =>
      <li className="staff-row" key={i}>
        <div><b>{name || '—'}</b>{nickname && <small>@{nickname}</small>}</div>
        <div>{role}{task && <small>{task}</small>}</div>
        {grade && <span>Грейд {grade}</span>}
      </li>)}
  </ul>
}

function StaffPaste({job, onChange}: {job: Job; onChange: ChangeStaff}) {
  const [message,setMessage] = useState('')
  function read(text: string) {
    const incoming = parseStaff(text).staff
    if (!incoming.length) {
      setMessage('Сотрудники не распознаны. Скопируйте строки вместе с ролями.')
      return
    }
    // A CRM paste may include the whole roster again. Match each existing
    // position at most once to preserve multiple identical unnamed positions.
    const existing = job.staff ?? []
    const unmatched = [...existing]
    const additions = incoming.filter(person => {
      const index = unmatched.findIndex(other => other.name === person.name &&
        other.nickname.toLowerCase() === person.nickname.toLowerCase() &&
        other.role === person.role && other.grade === person.grade && other.task === person.task)
      if (index < 0) return true
      unmatched.splice(index,1)
      return false
    })
    if (additions.length) {
      const staff = [...existing,...additions]
      onChange({staff,crew:String(staff.length)})
    }
    setMessage(additions.length ? 'Добавлено сотрудников · ' + additions.length : 'Все сотрудники уже в списке')
  }
  return <div className="staff-paste">
    <textarea rows={2} aria-label="Таблица сотрудников" placeholder="Вставьте список сотрудников из CRM"
      value="" onChange={event => read(event.target.value)}
      onPaste={event => {
        const table = event.clipboardData.getData('text/plain')
        if (table) { event.preventDefault(); read(table) }
      }}/>
    <small role="status">{message}</small>
  </div>
}

export function StaffList({job, onChange}: {job: Job; onChange?: ChangeStaff}) {
  const [adding, setAdding] = useState(false)
  return <details className="staff-list">
    <summary><Users/>Сотрудники <b>{job.staff?.length || job.crew || '—'}</b><ChevronDown/></summary>
    {job.staff?.length ? <StaffRows staff={job.staff}/> :
      onChange ? <label>Число сотрудников
        <input aria-label="Сотрудники" inputMode="numeric" placeholder="—" value={job.crew}
          onChange={event => onChange({crew:event.target.value})}/>
      </label> : <p>Список сотрудников не добавлен</p>}
    {onChange && <button className="staff-add" type="button" aria-expanded={adding}
      onClick={() => setAdding(!adding)}><Plus/>Добавить</button>}
    {adding && onChange && <StaffPaste job={job} onChange={onChange}/>}
  </details>
}

export function StaffStep({job,onNext,onBack}: {
  job: Job; onNext: (job: Job) => void; onBack: () => void
}) {
  const [draft,setDraft] = useState(job)
  return <section className="ed staff-step">
    <header className="ed-header">
      <button className="icon-btn" type="button" aria-label="Назад" onClick={onBack}><ArrowLeft/></button>
      <h2>Добавление работы · 2 из 2</h2>
      <button className="btn primary" type="button" onClick={() => onNext(draft)}>Продолжить <ArrowRight/></button>
    </header>
    <div className="ed-scroll">
      <div className="ed-import">
        <div className="ed-lead"><Users/><h3>Персонал</h3>{!!draft.staff?.length && <b>{draft.staff.length}</b>}</div>
        <StaffPaste job={draft} onChange={changes => setDraft(prev => ({...prev,...changes}))}/>
        {!!draft.staff?.length && <StaffRows staff={draft.staff}/>}
      </div>
    </div>
  </section>
}
