import type {Stamp} from './model.ts'

export type TrackPoint = {
  id: string
  label: string
  short?: string
  value: Stamp
  min?: Stamp
  max?: Stamp
  hint?: string
}

export const minutes = (value: Stamp) => Date.parse(value + 'Z') / 60000

// Keep the imported minutes, even for an off-grid time like 23:59.
export function movedStamp(points: TrackPoint[], index: number, anchor: number, delta: number, interval: boolean) {
  const point = points[index]
  const before = points.slice(0,index).filter(p => p.value).at(-1)?.value
  const after = points.slice(index + 1).find(p => p.value)?.value
  let lower = Math.max(before ? minutes(before) : -Infinity, point.min ? minutes(point.min) : -Infinity)
  let upper = Math.min(after ? minutes(after) : Infinity, point.max ? minutes(point.max) : Infinity)
  // Personal intervals have positive length. Stop at the last available step
  // even when a quick swipe crosses the other handle in a single event.
  if (interval && before) lower = Math.max(lower,anchor + 10 * (Math.floor((minutes(before)-anchor)/10) + 1))
  if (interval && after) upper = Math.min(upper,anchor + 10 * (Math.ceil((minutes(after)-anchor)/10) - 1))
  if (lower > upper) return
  const value = Math.max(lower, Math.min(upper, anchor + Math.round(delta / 10) * 10))
  if (!Number.isFinite(value)) return
  if (!point.value && value === anchor) return ''
  return new Date(value * 60000).toISOString().slice(0,16)
}

// Overlapping milestones still need separate touch targets. Only the handles
// move apart, the actual phase boundaries always stay at the correct times.
export function handleCenters(positions: number[], width: number) {
  const gap = Math.min(44, width / Math.max(1, positions.length))
  const order = positions.map((x,i) => ({x,i})).sort((a,b) => a.x - b.x)
  const result: number[] = []
  let minimum = gap / 2
  for (let k = 0; k < order.length; k++) {
    const {x,i} = order[k]
    const maximum = width - gap * (order.length - k - .5)
    result[i] = Math.min(maximum, Math.max(minimum, x))
    minimum = result[i] + gap
  }
  return result
}
