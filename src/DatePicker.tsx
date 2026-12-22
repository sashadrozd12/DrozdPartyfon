import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { addDays } from './domain.ts'
import type { Day } from './model.ts'
import { dateOf, days, monthStart, numberOf, shiftMonth, weekDay } from './time.ts'

export type DateRange = { from: Day; to: Day }
const ordered = (a: Day, b: Day) => a <= b ? { from: a, to: b } : { from: b, to: a }
const format = (day: Day) => day.split('-').reverse().join('.')
export function dateLabel({from, to}: DateRange) {
  if (from === to) return format(from)
  const length = from.slice(0,7) === to.slice(0,7) ? 2 : from.slice(0,4) === to.slice(0,4) ? 5 : 10
  return format(from).slice(0,length) + ' – ' + format(to)
}

type Props = {
  today: Day
  single?: boolean
  value?: DateRange
  onChange: (selection: DateRange) => void
  onClose: () => void
}

export default function DatePicker({today, value, onChange, onClose, single = false}: Props) {
  const [month, setMonth] = useState(monthStart(value?.from ?? today))
  const [selection, select] = useState(value)
  const [preview, show] = useState<DateRange>()
  const anchor = useRef<Day | null>(null)
  const drag = useRef<{ id: number; start: Day; end: Day } | null>(null)
  const dialog = useRef<HTMLElement>(null)
  const range = preview ?? selection
  const first = addDays(month, -((dateOf(month).getDay() + 6) % 7))
  const cells = days(first, 42)

  useEffect(() => {
    const previous = document.activeElement
    dialog.current?.focus()
    return () => { if (previous instanceof HTMLElement) previous.focus() }
  }, [])

  function choose(day: Day) {
    select(ordered(anchor.current ?? day, day))
    anchor.current = anchor.current ? null : day
  }
  function start(e: PointerEvent<HTMLButtonElement>, day: Day) {
    if (!e.isPrimary || e.button !== 0 || drag.current) return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current = { id:e.pointerId, start:day, end:day }
    show(ordered(anchor.current ?? day, day))
  }
  function move(e: PointerEvent<HTMLButtonElement>) {
    const p = drag.current
    if (!p || e.pointerId !== p.id) return
    // Viewport hit testing also works when the whole app is rotated.
    const day = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-day]')?.dataset.day
    if (day && day !== p.end) {
      p.end = day
      show(ordered(p.start, day))
    }
  }
  function finish(e: PointerEvent<HTMLButtonElement>) {
    const p = drag.current
    if (!p || e.pointerId !== p.id) return
    if (e.type === 'pointerup') {
      move(e)
      if (p.start === p.end) choose(p.start)
      else {
        select(ordered(p.start, p.end))
        anchor.current = null
      }
    }
    drag.current = null
    show(undefined)
  }

  return createPortal(<div className="shade" onClick={e => { if (e.target === e.currentTarget) onClose() }}>
    <section className={'lg-picker' + (single ? ' lg-single' : '')} role="dialog" aria-modal="true"
      aria-label={single ? 'Выбрать дату' : 'Выбрать даты'} ref={dialog} tabIndex={-1}
      onKeyDown={e => {
        if (e.key === 'Escape') { e.stopPropagation(); onClose() }
        if (e.key !== 'Tab') return
        const buttons = e.currentTarget.querySelectorAll<HTMLButtonElement>('button:enabled')
        const first = buttons[0], last = buttons[buttons.length - 1]
        if (e.shiftKey && (e.target === e.currentTarget || e.target === first)) { e.preventDefault(); last.focus() }
        else if (!e.shiftKey && e.target === last) { e.preventDefault(); first.focus() }
      }}>
      <div>
        <header>
          <button type="button" className="icon-btn" aria-label="Предыдущий месяц" onClick={() => setMonth(shiftMonth(month,-1))}><ChevronLeft/></button>
          <strong>{dateOf(month).toLocaleDateString('ru', {month:'long'})} {month.slice(0,4)}</strong>
          <button type="button" className="icon-btn" aria-label="Следующий месяц" onClick={() => setMonth(shiftMonth(month,1))}><ChevronRight/></button>
          {single && <button type="button" className="icon-btn" aria-label="Закрыть календарь" onClick={onClose}><X size={18}/></button>}
        </header>
        <div className="lg-days">
          {cells.slice(0,7).map(d => <small key={d}>{weekDay(d)}</small>)}
          {cells.map(d => <button key={d} type="button" data-day={d} aria-label={format(d)}
            aria-current={d === today ? 'date' : undefined}
            aria-pressed={!!range && d >= range.from && d <= range.to}
            className={d === range?.from || d === range?.to ? 'lg-edge' : monthStart(d) !== month ? 'lg-outside' : ''}
            onPointerDown={single ? undefined : e => start(e,d)} onPointerMove={move} onPointerUp={finish}
            onPointerCancel={finish} onLostPointerCapture={finish}
            onClick={e => {
              if (single) onChange({from:d,to:d})
              else if (e.detail === 0) choose(d)
            }}>{numberOf(d)}</button>)}
        </div>
      </div>
      {!single && <div className="lg-selection">
        <strong aria-live="polite">{range ? dateLabel(range) : 'День или период'}</strong>
        <p>Нажмите на день или протяните от первой даты до последней. Можно выбрать две даты по очереди.</p>
        <button className="btn primary" disabled={!selection} onClick={() => selection && onChange(selection)}>Применить</button>
        <button className="btn" onClick={onClose}>Отмена</button>
      </div>}
    </section>
  </div>, document.getElementById('root')!)
}
