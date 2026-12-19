import { milestones, type Day, type Job, type Span, type Stamp } from './model.ts'
import {amount} from './amount.ts'

// Use a uniform daylight-saving-independent axis for the civil times in a job.
const DAY = 86_400_000
const dayTime = (day: Day) => Date.parse(day + 'T00:00Z')
const firstPay = '2026-12-16'
export const stateNames = {
  due: 'К выплате', paid: 'Оплачена', review: 'Уточнить часы',
  active: 'В работе', upcoming: 'Предстоит', incomplete: 'Уточнить даты',
}

export function addDays(day: Day, n: number): Day {
  return new Date(dayTime(day) + n * DAY).toISOString().slice(0, 10)
}

export function nextPay(today: Day): Day {
  const offset = (dayTime(firstPay) - dayTime(today)) / DAY
  return addDays(today, ((offset % 14) + 14) % 14)
}

function validStamp(value: Stamp): boolean {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)) return false
  const ms = Date.parse(value + 'Z')
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 16) === value
}

export function duration(start: Stamp, end: Stamp): number {
  const minutes = (Date.parse(end + 'Z') - Date.parse(start + 'Z')) / 60_000
  return Number.isFinite(minutes) ? Math.max(0, minutes) : 0
}

export function shiftMinutes(stamp:Stamp, minutes:number):Stamp {
  const date = new Date(Date.parse(stamp+'Z') + minutes*60_000)
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0,16) : ''
}

export function plannedAssembly(job: Job): Span {
  return {start: job.load || job.setup, end: job.ready}
}

// Initial approximation based on the duration from loading to readiness.
// Round the estimate, never the CRM timestamps or explicitly entered hours.
function estimatedMinutes(job:Job) {
  const setup = spanTime(plannedAssembly(job))
  return Math.round(setup * 0.6 / 10) * 10
}

// Keep the CRM return as a milestone. The final time is the end of unloading.
export function plannedTeardown(job: Job): Span {
  const start = job.end
  const loading = duration(job.load,job.setup)
  const arrival = duration(start,job.warehouse)
  const minutes = Math.max(estimatedMinutes(job), arrival + loading)
  return {start, end: start && minutes ? shiftMinutes(start,minutes) : ''}
}

export function returnBoundary(job: Job, span: Span): Stamp {
  const loading = duration(job.load,job.setup)
  const total = duration(span.start,span.end)
  if (!total) return ''
  if (loading && loading < total) return shiftMinutes(span.end,-loading)
  if (span.start<job.warehouse && job.warehouse<span.end) return job.warehouse
  return span.end
}

// Only the explicit "Завершить" action turns the displayed times into facts.
export function finalize(job: Job): Job {
  return {
    ...job, confirmed: true,
    assembly: job.participation === 'teardown' ? []
      : job.assembly.length ? job.assembly : [plannedAssembly(job)],
    teardown: job.participation === 'setup' ? undefined : job.teardown ?? plannedTeardown(job),
  }
}

export function reserve(job: Job): number {
  if (job.participation === 'teardown' || job.assembly.length) return 0
  // 40% of 150 minutes is one hour. Discard only the fractional reserve.
  const extra = Math.floor(spanTime(plannedAssembly(job)) / 150) * 60
  return job.start ? Math.min(extra, duration(job.ready, job.start)) : extra
}

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return m ? m + ' мин' : '0 ч'
  return h + ' ч' + (m ? ' ' + m + ' мин' : '')
}

const spanTime = (span: Span) => duration(span.start, span.end)

export function teardownReserve(job: Job): number {
  if (job.participation === 'setup' || job.teardown || job.confirmed) return 0
  return Math.floor(spanTime(plannedTeardown(job)) / 150) * 60
}

export function workMinutes(job: Job) {
  return {
    setup: job.participation === 'teardown' ? 0 : job.assembly.length
      ? job.assembly.reduce((sum, span) => sum + spanTime(span), 0)
      : spanTime(plannedAssembly(job)),
    teardown: job.participation === 'setup' ? 0 : spanTime(job.teardown ?? plannedTeardown(job)),
    duty: job.duty ? spanTime(job.duty) : 0,
  }
}

const decimals = new Intl.NumberFormat('ru-RU', {maximumFractionDigits: 2})
function hourLabel(plan: number, extra: number, confirmed: boolean): string {
  if (!plan) return '—'
  if (confirmed) return decimals.format(plan/60) + ' ч'
  if (!extra) return hours(plan)
  return decimals.format(plan/60) + '–' + decimals.format((plan+extra)/60) + ' ч'
}

export function summary(job: Job) {
  const minutes = workMinutes(job)
  return {
    setup: job.participation === 'teardown' ? 'Не участвовал'
      : hourLabel(minutes.setup, reserve(job), job.confirmed),
    teardown: job.participation === 'setup' ? 'Не участвовал'
      : hourLabel(minutes.teardown, teardownReserve(job), job.confirmed),
    duty: hourLabel(minutes.duty, 0, job.confirmed),
  }
}

export function recordedDates(job: Job): Stamp[] {
  return spans(job).flatMap(s=>[s.start,s.end]).filter(Boolean).sort()
}

export function withHistory(job:Job,previous?:Job):Job{
  const first=previous??job
  const originalPlan=first.originalPlan??Object.fromEntries(milestones.map(k=>[k,first[k]])) as Job['originalPlan']
  const saved={...job,originalPlan}
  if(previous && previous.earnings!==job.earnings)saved.previousEarnings=previous.earnings
  return saved
}

export function findDuplicate(job:Job,jobs:Job[]):Job|undefined{
  const normalize=(text:string)=>text.trim().toLocaleLowerCase('ru').replace(/\s+/g,' ')
  const venue=normalize(job.venue)
  return jobs.find(other=>{
    if(other.id===job.id||!venue||normalize(other.venue)!==venue)return false
    const field=job.start&&other.start?'start':'load'
    return Boolean(job[field]) && job[field].slice(0,10)===other[field].slice(0,10)
  })
}

export function startOfWeek(jobs:Job[], today:Day):Day {
  let start=today
  for(const job of jobs){
    const dates=recordedDates(job)
    if(dates.length && dates[0].slice(0,10)<start && dates.at(-1)!.slice(0,10)>=today && intersects(job,today,today)){
      start=dates[0].slice(0,10)
    }
  }
  return start
}

function spans(job: Job): Span[] {
  const result:Span[]=[]
  const known=milestones.map(k=>job[k]).filter(Boolean)
  if (job.warehouse && (job.teardown || job.participation==='setup' || job.warehouse<=job.end)) known.pop()
  if(known.length)result.push({start:known[0],end:known.at(-1)!})
  if (job.participation !== 'teardown') result.push(...job.assembly)
  if (job.participation !== 'setup') {
    const span = job.teardown ?? plannedTeardown(job)
    if (span.start && span.end) result.push({...span,end:shiftMinutes(span.end,teardownReserve(job))})
  }
  if (job.duty) result.push(job.duty)
  return result
}

export function intersects(job: Job, from: Day, to: Day): boolean {
  const left = from + 'T00:00'
  const right = to + 'T23:59'
  return from <= to && spans(job).some(s => s.start <= right && (s.end > left || s.start === left && s.end === left))
}

export function status(job: Job, today: Day): keyof typeof stateNames {
  if (job.paidOn) return 'paid'
  if (job.confirmed) return 'due'
  const intervals = spans(job)
  if(!intervals.length)return 'incomplete'
  if(job.participation!=='setup' && job.teardown?.end){
    if(job.teardown.end.slice(0,10)<today)return 'review'
    if(intervals.some(s=>s.start.slice(0,10)<=today))return 'active'
  }
  if (intervals.every(s => s.end.slice(0, 10) < today)) {
    const knownEnd = job.participation==='setup' ? job.assembly.length || job.ready : plannedTeardown(job).end || job.warehouse
    return knownEnd ? 'review' : 'incomplete'
  }
  if (intervals.every(s => s.start.slice(0, 10) > today)) return 'upcoming'
  return 'active'
}

function overlaps(a: Span, b: Span): boolean {
  return a.start < b.end && b.start < a.end
}

export function validate(job: Job): string {
  if (!job.venue.trim()) return 'Укажите площадку'
  if(job.earnings.trim() && amount(job.earnings)===undefined)return 'Введите сумму в BYN с точностью до копейки'
  if (milestones.some(key=>job[key]&&!validStamp(job[key]))) return 'Проверьте даты и время'
  // CRM may put a placeholder return time at or before the end of the show.
  const entered=milestones.filter(k=>k!=='warehouse'||!job.end).map(key=>job[key]).filter(Boolean)
  if (entered.some((stamp, i) => i > 0 && stamp < entered[i - 1])) {
    return 'Проверьте порядок дат от загрузки до прибытия на склад'
  }
  const assembly = job.participation === 'teardown' ? [] : job.assembly
  const teardown = job.participation === 'setup' ? undefined : job.teardown
  for (const span of [...assembly, teardown, job.duty]) {
    if (span && (!validStamp(span.start) || !validStamp(span.end) || span.start >= span.end)) {
      return 'Укажите начало и конец каждого выхода в хронологическом порядке'
    }
  }
  const duty = job.duty
  if (duty) {
    if(!job.start || !job.end) return 'Для дежурства укажите начало и конец мероприятия'
    if (duty.start < job.start || duty.end > job.end) return 'Дежурство должно быть в пределах мероприятия'
    if (assembly.some(span => overlaps(span, duty))) return 'Монтаж и дежурство пересекаются'
  }
  if (job.confirmed) {
    if (job.participation !== 'teardown' && !assembly.length) return 'Укажите фактические часы монтажа'
    if (job.participation !== 'setup' && !teardown) return 'Укажите начало демонтажа и конец выгрузки'
  } else if (job.paidOn) return 'Сначала завершите работу'
  return ''
}
