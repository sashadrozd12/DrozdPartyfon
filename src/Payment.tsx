import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import type { Day, Job } from './model.ts'
import { amount } from './amount.ts'
import { SingleDay } from './SingleDay.tsx'
import './ledger.css'

type Props = {
  jobs: Job[]
  today: Day
  onSave: (jobs: Job[]) => Promise<void>
  onClose: () => void
}

export function Payment({jobs, today, onSave, onClose}: Props) {
  const single = jobs.length === 1
  const original = single ? jobs[0].paidOn : undefined
  const [day, setDay] = useState(original ?? today)
  const [values, setValues] = useState(() => new Map(jobs.map(j => [j.id, j.earnings])))
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const dialog = useRef<HTMLFormElement>(null)

  useEffect(() => {
    const previous = document.activeElement
    dialog.current?.focus()
    return () => { if (previous instanceof HTMLElement) previous.focus() }
  }, [])

  async function save(cancel = false) {
    if (saving) return
    if (!jobs.length || jobs.length !== values.size ||
      jobs.some(job => !job.confirmed || job.paidOn !== original || !values.has(job.id))) {
      setError('Список работ изменился. Выберите работы ещё раз.')
      return
    }
    if (!cancel) {
      const invalid = jobs.findIndex(job => amount(values.get(job.id)!) === undefined)
      if (invalid >= 0) {
        setError('Введите сумму в BYN с точностью до копейки.')
        dialog.current?.querySelectorAll('input')[invalid]?.focus()
        return
      }
    }
    setSaving(true)
    try {
      await onSave(jobs.map(job => ({
        ...job,
        paidOn: cancel ? undefined : day,
        earnings: cancel ? job.earnings : values.get(job.id)!.trim(),
        paymentChange: cancel ? 'cancelled'
          : original && day !== original ? 'changed' : job.paymentChange,
      })))
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Не удалось сохранить оплату')
    } finally { setSaving(false) }
  }

  return createPortal(<div className="shade">
    <form className="lg-payment" role="dialog" aria-modal="true" aria-labelledby="lg-payment-title"
      tabIndex={-1} ref={dialog} onSubmit={e => {e.preventDefault(); void save()}}
      onKeyDown={e => {
        if (e.key === 'Escape' && !saving) {e.stopPropagation(); onClose()}
        if (e.key !== 'Tab' || !e.currentTarget.contains(e.target as Node)) return
        const fields = e.currentTarget.querySelectorAll<HTMLElement>('button:enabled,input:enabled')
        const first = fields[0], last = fields[fields.length - 1]
        if (e.shiftKey && (e.target === e.currentTarget || e.target === first)) {e.preventDefault(); last?.focus()}
        else if (!e.shiftKey && e.target === last) {e.preventDefault(); first?.focus()}
      }}>
      <header>
        <strong id="lg-payment-title">{original ? 'Изменить оплату' : 'Внести оплату'}</strong>
        <button className="icon-btn" type="button" aria-label="Закрыть" disabled={saving} onClick={onClose}><X size={18}/></button>
      </header>
      <div className="lg-payment-fields">
        <div><span>Дата оплаты</span>
          <SingleDay value={day} label="Дата оплаты" disabled={saving} onChange={setDay}/>
        </div>
        {jobs.map(job => <label key={job.id}>
          <span>{single ? 'Сумма, BYN' : 'Сумма, BYN · ' + job.venue}</span>
          <input type="text" inputMode="decimal" autoComplete="off" disabled={saving} placeholder="0,00"
            value={values.get(job.id) ?? ''} onChange={e => {
              setError('')
              setValues(new Map(values).set(job.id,e.target.value))
            }}/>
        </label>)}
      </div>
      {error && <small role="alert">{error}</small>}
      <footer>
        {original && <button type="button" className="btn" disabled={saving} onClick={() => void save(true)}>Отменить оплату</button>}
        <button type="submit" className="btn primary" disabled={!day || saving}>Сохранить</button>
      </footer>
    </form>
  </div>, document.getElementById('root')!)
}
