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

export function reserve(job: Job): number {
  if (job.participation === 'teardown' || job.assembly.length) return 0
  // 40% of 150 minutes is one hour. Discard only the fractional reserve.
  const extra = Math.floor(duration(job.load, job.ready) / 150) * 60
  return job.start ? Math.min(extra, duration(job.ready, job.start)) : extra
}

function hours(minutes: number): string {
  const h = Math.floor(minutes / 60)
  const m = minutes % 60
  if (!h) return m ? m + ' мин' : '0 ч'
  return h + ' ч' + (m ? ' ' + m + ' мин' : '')
}

const spanTime = (span: Span) => duration(span.start, span.end)

function setupLabel(job: Job): string {
  if (job.participation === 'teardown') return 'Не участвовал'
  if (job.assembly.length) {
    return hours(job.assembly.reduce((sum, span) => sum + spanTime(span), 0))
  }
  if (!job.load || !job.ready) return '—'
  const plan = duration(job.load, job.ready)
  const extra = reserve(job)
  if (!extra) return hours(plan)
  const lower = plan % 60 || extra % 60 ? hours(plan) : String(plan / 60)
  return lower + '–' + hours(plan + extra)
}

export function summary(job: Job) {
  return {
    setup: setupLabel(job),
    teardown: job.participation === 'setup' ? 'Не участвовал'
      : job.teardown ? hours(spanTime(job.teardown)) : '—',
    duty: job.duty ? hours(spanTime(job.duty)) : '—',
  }
}

export function recordedDates(job: Job): Stamp[] {
  const spans = [...job.assembly, job.teardown, job.duty]
  return [...milestones.map(k=>job[k]), ...spans.flatMap(s=>s?[s.start,s.end]:[])].filter(Boolean).sort()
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
  if(known.length)result.push({start:known[0],end:known.at(-1)!})
  if (job.participation !== 'teardown') result.push(...job.assembly)
  if (job.participation !== 'setup' && job.teardown) result.push(job.teardown)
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
    const knownEnd = job.participation==='setup' ? job.assembly.length || job.ready : job.warehouse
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
  const entered=milestones.map(key=>job[key]).filter(Boolean)
  if (entered.some(stamp=>!validStamp(stamp))) return 'Проверьте даты и время'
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
