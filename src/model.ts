/** Minsk civil time, minute precision. A missing milestone is an empty string. */
export type Day = string
export type Stamp = string
export type Span = { start: Stamp; end: Stamp }
export const milestones = ['load','setup','ready','start','end','warehouse'] as const
export type Mark = typeof milestones[number]
export type Job = Record<Mark, Stamp> & {
  id: string
  venue: string
  address: string
  description?: string
  mass: string
  power: string
  volume: string
  crew: string
  projectValue?: string
  note: string
  earnings: string
  previousEarnings?: string
  originalPlan?: Record<Mark, Stamp>
  participation: 'both'|'setup'|'teardown'
  assembly: Span[]
  teardown?: Span
  duty?: Span
  confirmed: boolean
  paidOn?: Day
  paymentChange?: 'changed'|'cancelled'
}
