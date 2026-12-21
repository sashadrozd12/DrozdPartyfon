import {useLayoutEffect, useRef, useState, type PointerEvent} from 'react'
import type {Span} from './model.ts'
import type {Block} from './timeline.ts'
import {PhaseBar} from './PhaseBar.tsx'
import {handleCenters, minutes, movedStamp, type TrackPoint} from './track.ts'
import './timeTrack.css'

export type {TrackPoint} from './track.ts'
type LabelProps = {point: TrackPoint; locked: boolean; onChange: (value: string) => void}
const date = (value: string) => value.slice(8,10) + '.' + value.slice(5,7)
const clock = (value: string) => value.slice(11,16)

export function TimeLabel({point,locked,onChange}: LabelProps) {
  const [editing,setEditing] = useState(false)
  const {id,label,value,short,hint} = point
  const readout = value ? date(value) + ' ' + clock(value) : '—'
  return <span className="time-stamp">
    <button type="button" className="time-label" data-id={id} disabled={locked}
      aria-label={label + ' · ' + readout} title={label} onClick={() => setEditing(true)}>
      <span>{short || label}</span>
      <time dateTime={value || undefined}><b>{value ? clock(value) : '—'}</b>{value && ' ' + date(value)}</time>
      {hint && <em>{hint}</em>}
    </button>
    {editing && !locked && <input autoFocus type="datetime-local" aria-label={label}
      defaultValue={value} min={point.min || undefined} max={point.max || undefined}
      onBlur={event => {
        setEditing(false)
        const input = event.currentTarget
        if (!input.validity.badInput && input.value !== value) onChange(input.value)
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') {
          event.preventDefault()
          event.currentTarget.value = value
          event.currentTarget.blur()
        }
        if (event.key === 'Enter') {
          event.preventDefault()
          event.currentTarget.blur()
        }
      }}/>}
  </span>
}

type Props = {
  points: TrackPoint[]
  blocks: Block[]
  locked: boolean
  onChange: (id: string, value: string) => void
  compact?: boolean
  range?: Span
}

type Drag = {
  pointer: number; angle: number; origin: number; id: string; anchor: number
  first: number; length: number; width: number; points: TrackPoint[]
}

function along(event: PointerEvent, angle: number) {
  const coord = angle % 180 ? event.clientY : event.clientX
  return angle >= 180 ? -coord : coord
}

export function TimeTrack({points,blocks,locked,onChange,compact=false,range}: Props) {
  const rail = useRef<HTMLDivElement>(null)
  const [width,setWidth] = useState(0)
  const [drag,setDrag] = useState<Drag>()
  useLayoutEffect(() => {
    const node = rail.current!
    const measure = () => setWidth(node.clientWidth)
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(node)
    return () => observer.disconnect()
  },[])

  // An unknown personal interval may be dragged from its planned boundaries.
  // These positions never get saved until the corresponding handle moves.
  const handles = points.map((point,index) => ({
    point,index,at: minutes(point.value || (compact && (index ? range?.end : range?.start)) || ''),
  })).filter(item => Number.isFinite(item.at))
  const times = [...handles.map(h => h.at), ...blocks.flatMap(b => [minutes(b.start),minutes(b.end)]),
    minutes(range?.start || ''),minutes(range?.end || '')].filter(Number.isFinite)
  const min = times.length ? Math.min(...times) : 0
  const max = times.length ? Math.max(...times) : 0
  // A single timestamp still has a useful axis, without inventing a second date.
  const padding = max === min ? 720 : (max - min) * (compact ? .1 : .045)
  const first = drag?.first ?? min - padding
  const length = drag?.length ?? max - min + 2 * padding
  const clamp = (n: number) => Math.min(length,Math.max(0,n - first))
  const positions = handles.map(({at}) => clamp(at) * width / length)
  const centers = handleCenters(positions,width)
  const parts = blocks.map(block => ({...block,from:clamp(minutes(block.start)),to:clamp(minutes(block.end))}))

  function move(index: number, anchor: number, delta: number) {
    const value = movedStamp(drag?.points ?? points,index,anchor,delta,compact)
    if (value !== undefined && points[index].value !== value) onChange(points[index].id,value)
  }
  function begin(event: PointerEvent<HTMLButtonElement>, id: string, anchor: number) {
    if (drag || !width || event.button !== 0 || !event.isPrimary) return
    const angle = Number(document.documentElement.dataset.angle || 0)
    event.currentTarget.setPointerCapture(event.pointerId)
    setDrag({pointer:event.pointerId,angle,origin:along(event,angle),id,anchor,first,length,width,points})
  }
  return <div className={'time-track' + (compact ? ' compact' : '')}>
    <div className="time-rail" ref={rail}>
      <div className="time-band"><PhaseBar parts={parts} max={length} confirmed={locked}/></div>
      {width > 0 && <svg aria-hidden="true" width="100%" height="100%">
        {handles.map(({point,index},i) => <polyline key={point.id}
          points={positions[i]+',21 '+centers[i]+',36 '+(index+.5)*width/points.length+',54'}/>)}
      </svg>}
      {handles.map(({point,index,at},i) => <button key={point.id} type="button"
        className={'time-handle' + (drag?.id === point.id ? ' moving' : '')} data-id={point.id}
        data-empty={!point.value} style={{left:centers[i]}} disabled={locked}
        aria-label={'Передвинуть · ' + point.label} title={point.label}
        onKeyDown={event => {
          if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
          event.preventDefault()
          move(index,at,event.key === 'ArrowLeft' ? -10 : 10)
        }}
        onPointerDown={event => begin(event,point.id,at)}
        onPointerMove={event => {
          if (drag?.pointer !== event.pointerId) return
          move(index,drag.anchor,(along(event,drag.angle)-drag.origin)*drag.length/drag.width)
        }}
        onLostPointerCapture={event => { if (drag?.pointer === event.pointerId) setDrag(undefined) }}>
        {drag?.id === point.id && point.value && <span style={{
          left: centers[i] < 115 ? 0 : 'auto', right: centers[i] > width - 115 ? 0 : 'auto',
        }}>{point.label} · {date(point.value)} {clock(point.value)}</span>}
      </button>)}
    </div>
    <div className="time-labels">
      {points.map(point => <TimeLabel key={point.id} point={point} locked={locked}
        onChange={value => onChange(point.id,value)}/>)}
    </div>
  </div>
}
