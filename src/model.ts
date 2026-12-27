/** Minsk civil time, minute precision. A missing milestone is an empty string. */
export type Day = string
export type Stamp = string
export type Span = { start: Stamp; end: Stamp }
export type StaffMember = {name:string; nickname:string; role:string; grade:string; task:string}
export type Revision = {at: Stamp; changes: Record<string, [unknown,unknown]>}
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
  staff?: StaffMember[]
  driver?: boolean
  history?: Revision[]
  reviewRequested?: boolean
  projectValue?: string
  note: string
  earnings: string
  previousEarnings?: string
  originalPlan?: Record<Mark, Stamp>
  crmPlan?: Record<Mark, Stamp>
  participation: 'both'|'setup'|'teardown'|'none'
  assembly: Span[]
  teardown?: Span
  duty?: Span
  confirmed: boolean
  paidOn?: Day
  paymentChange?: 'changed'|'cancelled'
}
export const joinsSetup = (job: Job) => job.participation === 'both' || job.participation === 'setup'
export const joinsTeardown = (job: Job) => job.participation === 'both' || job.participation === 'teardown'
