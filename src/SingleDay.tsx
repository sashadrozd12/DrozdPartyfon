import { useState, type ReactNode } from 'react'
import { ChevronDown } from 'lucide-react'
import DatePicker, { dateLabel } from './DatePicker.tsx'
import type { Day } from './model.ts'
import { minskToday } from './time.ts'
import './ledger.css'

type Props = {
  value: Day
  onChange: (day: Day) => void
  label: string
  children?: ReactNode
  className?: string
  disabled?: boolean
}

export function SingleDay({value, onChange, label, children, className, disabled}: Props) {
  const [open, setOpen] = useState(false)
  const range = {from:value, to:value}
  return <>
    <button type="button" className={className ?? 'lg-day-trigger btn'} aria-label={label} title={label}
      disabled={disabled} aria-expanded={open} aria-haspopup="dialog" onClick={() => setOpen(true)}>
      {children ?? <>{dateLabel(range)}<ChevronDown size={16}/></>}
    </button>
    {open && <DatePicker single value={range} today={minskToday()} onClose={() => setOpen(false)}
      onChange={({from}) => { setOpen(false); onChange(from) }}/>}
  </>
}
