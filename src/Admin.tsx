import { useEffect, useRef, useState, type FormEvent } from 'react'
import { ClipboardCopy, Pencil, Plus, Shield, X } from 'lucide-react'
import { adminAction } from './storage'
import { minskNow } from './time'
import './admin.css'

type Directory = Awaited<ReturnType<typeof adminAction>>
type Member = Directory['members'][number]
type Invitation = Directory['invites'][number]

function stamp(value: string) {
  const date = minskNow(new Date(value))
  return date.slice(8, 10) + '.' + date.slice(5, 7) + '.' + date.slice(0, 4) + ' · ' + date.slice(11)
}

function invitationUrl(token: string) {
  const url = new URL(location.pathname, location.origin)
  url.hash = 'invite=' + token
  return url.href
}

export default function Admin({close}: {close: () => void}) {
  const [directory, setDirectory] = useState<Directory>()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [editing, edit] = useState<Member>()
  const [link, setLink] = useState('')
  const [copied, setCopied] = useState(false)
  const focus = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    let active = true
    const previous = document.activeElement
    focus.current?.focus()
    void adminAction('list').then(data => {
      if (active) setDirectory(data)
    }).catch((failure: unknown) => {
      if (active) setError(failure instanceof Error ? failure.message : 'Не удалось загрузить список.')
    })
    return () => {
      active = false
      if (previous instanceof HTMLElement) previous.focus()
    }
  }, [])

  async function run(op: string, args: Record<string, string | boolean> = {}) {
    if (busy) return false
    setBusy(true)
    setError('')
    try {
      setDirectory(await adminAction(op, args))
      return true
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Не удалось сохранить изменения.')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!editing) return
    const form = new FormData(event.currentTarget)
    const password = String(form.get('password') ?? '')
    if (password && (Array.from(password).length < 8 || new TextEncoder().encode(password).length > 72)) {
      setError('Пароль должен содержать минимум 8 символов и занимать не больше 72 байт.')
      return
    }
    if (await run('edit', {
      id: editing.id,
      name: String(form.get('name') ?? '').trim(),
      email: String(form.get('email') ?? '').trim(),
      password,
    })) edit(undefined)
  }

  async function copy(invite: Invitation) {
    if (!invite.token) return
    const url = invitationUrl(invite.token)
    setLink(url)
    setCopied(false)
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
    } catch {
      // The visible link can also be selected and copied manually.
    }
  }

  function memberName(id: string) {
    return directory?.members.find(member => member.id === id)?.name ?? 'Зарегистрирован'
  }

  return <div className="shade" onClick={() => { if (!busy) close() }}>
    <section className="prefs admin-panel" role="dialog" aria-modal="true" aria-labelledby="admin-title" onClick={event => event.stopPropagation()}>
      <header>
        <Shield/>
        <h2 id="admin-title">Администрирование</h2>
        <button ref={focus} type="button" className="icon-btn" aria-label="Закрыть" onClick={close} disabled={busy}><X/></button>
      </header>
      {error && <p role="alert" className="admin-error">{error}</p>}
      {!directory && (error ? <button className="btn" onClick={() => void run('list')} disabled={busy}>Повторить</button> : <p role="status">Загрузка…</p>)}
      {directory && <>
        <h3>Аккаунты</h3>
        {editing && <form className="admin-edit" onSubmit={save} key={editing.id}>
          <label>Имя<input autoFocus name="name" required maxLength={100} defaultValue={editing.name}/></label>
          <label>Электронная почта<input name="email" type="email" required maxLength={254} defaultValue={editing.email}/></label>
          <label>Новый пароль<input name="password" type="password" minLength={8} autoComplete="new-password" placeholder="Оставить текущий"/></label>
          <div className="admin-actions">
            <button type="button" className="btn" onClick={() => {edit(undefined); setError('')}} disabled={busy}>Отмена</button>
            <button type="submit" className="btn primary" disabled={busy}>Сохранить</button>
          </div>
        </form>}
        {directory.members.length ? <div className="admin-table-scroll">
          <table aria-label="Аккаунты">
            <thead><tr><th>Имя</th><th>Логин</th><th>Регистрация</th><th>Статус</th><th>Действия</th></tr></thead>
            <tbody>{directory.members.map(member => <tr key={member.id}>
              <td>{member.name}</td>
              <td>{member.email}</td>
              <td className="admin-date">{stamp(member.created_at)}</td>
              <td>{member.blocked ? 'Заблокирован' : 'Активен'}</td>
              <td><div className="admin-actions">
                <button type="button" className="icon-btn" aria-label={'Изменить · ' + member.email} onClick={() => {edit(member); setError('')}} disabled={busy}><Pencil/></button>
                <button type="button" className="btn" aria-label={(member.blocked ? 'Разблокировать · ' : 'Заблокировать · ') + member.email}
                  onClick={() => void run('block', {id: member.id, blocked: !member.blocked})} disabled={busy}>
                  {member.blocked ? 'Разблокировать' : 'Заблокировать'}
                </button>
              </div></td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="admin-empty">Приглашённых аккаунтов пока нет.</p>}

        <div className="admin-section-head">
          <h3>Приглашения</h3>
          <button type="button" className="btn primary" onClick={() => void run('invite')} disabled={busy || !!editing}><Plus/>Создать ссылку</button>
        </div>
        {link && <label className="admin-link">
          <span role="status">{copied ? 'Ссылка скопирована' : 'Ссылка приглашения'}</span>
          <input value={link} readOnly onFocus={event => event.currentTarget.select()}/>
        </label>}
        {directory.invites.length ? <div className="admin-table-scroll">
          <table aria-label="Приглашения">
            <thead><tr><th>Создано</th><th>Статус</th><th>Участник</th><th>Действия</th></tr></thead>
            <tbody>{directory.invites.map(invite => <tr key={invite.id}>
              <td className="admin-date">{stamp(invite.created_at)}</td>
              <td>{invite.used_by ? 'Использовано' : invite.revoked ? 'Отозвано' : 'Действует'}</td>
              <td>{invite.used_by ? memberName(invite.used_by) : '—'}</td>
              <td>{invite.token && !invite.used_by && !invite.revoked && <div className="admin-actions">
                <button type="button" className="btn" onClick={() => void copy(invite)} disabled={busy}><ClipboardCopy/>Копировать</button>
                <button type="button" className="btn" onClick={() => {
                  void run('revoke', {id: invite.id}).then(ok => {
                    if (ok && invite.token && link === invitationUrl(invite.token)) setLink('')
                  })
                }} disabled={busy}>Отозвать</button>
              </div>}</td>
            </tr>)}</tbody>
          </table>
        </div> : <p className="admin-empty">Приглашений пока нет.</p>}
      </>}
    </section>
  </div>
}
