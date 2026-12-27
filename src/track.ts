import type {Stamp} from './model.ts'
import {addDays} from './domain.ts'

export function wheelStamp(day:string,hour:number,minute:number,after?:Stamp){
  const time='T'+String(hour).padStart(2,'0')+':'+String(minute).padStart(2,'0')
  return (after&&day===after.slice(0,10)&&day+time<after?addDays(day,1):day)+time
}

export type TrackPoint = {
  id: string
  label: string
  short?: string
  value: Stamp
  min?: Stamp
  max?: Stamp
  hint?: string
  near?: Stamp
  after?: Stamp
}

export const minutes = (value: Stamp) => Date.parse(value + 'Z') / 60000

const step = 10

export function movedStamp(points: TrackPoint[], index: number, anchor: number,
  movement: number | 'previous' | 'next', interval: boolean) {
  const point = points[index]
  if (movement === 0) return point.value
  const before = points.slice(0,index).filter(p => p.value).at(-1)?.value
  const after = points.slice(index + 1).find(p => p.value)?.value
  let lower = Math.max(before ? minutes(before) : -Infinity, point.min ? minutes(point.min) : -Infinity)
  let upper = Math.min(after ? minutes(after) : Infinity, point.max ? minutes(point.max) : Infinity)
  // Personal intervals have positive length. Stop at the last available step
  // even when a quick swipe crosses the other handle in a single event.
  if (interval && before) {
    const boundary = minutes(before)
    const next = (Math.floor(boundary / step) + 1) * step
    lower = Math.max(lower,anchor > boundary ? Math.min(anchor,next) : next)
  }
  if (interval && after) {
    const boundary = minutes(after)
    const previous = (Math.ceil(boundary / step) - 1) * step
    upper = Math.min(upper,anchor < boundary ? Math.max(anchor,previous) : previous)
  }
  if (lower > upper) return
  const snapped = typeof movement === 'number' ? Math.floor((anchor + movement) / step) * step
    : movement === 'previous' ? (Math.ceil(anchor / step) - 1) * step
    : (Math.floor(anchor / step) + 1) * step
  const low=Math.ceil(lower/step)*step, high=Math.floor(upper/step)*step
  if(low>high)return point.value
  const value = Math.max(low, Math.min(high, snapped))
  if((movement==='next'&&value<anchor)||(movement==='previous'&&value>anchor))return point.value
  if (!Number.isFinite(value)) return
  if (!point.value && value === anchor) return ''
  return new Date(value * 60000).toISOString().slice(0,16)
}
