import { useState } from 'react'
import { ChevronDown, Plus, Users } from 'lucide-react'
import type { Job, StaffMember } from './model.ts'
import { mergeStaff, parseStaff } from './parse.ts'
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
    const existing = job.staff ?? []
    const staff = mergeStaff(existing,incoming)
    const changed = JSON.stringify(staff) !== JSON.stringify(existing)
    if (changed) onChange({staff,crew:String(staff.length)})
    const added = staff.length - existing.length
    setMessage(added ? 'Добавлено сотрудников · ' + added : changed ? 'Сведения сотрудников обновлены' : 'Все сотрудники уже в списке')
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
