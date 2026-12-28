import assert from 'node:assert/strict'
import {test} from 'node:test'
import {busyRanges,calendarPlan,daily,inDay,phases,startOfWeek} from '../src/timeline.ts'
import {parseJob} from '../src/parse.ts'
import {offset,days,rangeLabel} from '../src/time.ts'
import {summary} from '../src/domain.ts'

const work={...parseJob(), venue:'Тестовый зал', load:'2032-12-31T08:00', setup:'2032-12-31T10:00',
  ready:'2033-01-01T02:00',start:'2033-01-01T18:00',end:'2033-01-01T22:00',warehouse:'2033-01-01T23:59'}
test('split across New Year keeps the display and accounting consistent',()=>{
  const [dec,jan]=days('2032-12-31',7)
  const plan=calendarPlan(work)
  assert.deepEqual(daily(plan,dec).map(p=>p.to-p.from),[120,840])
  assert.deepEqual(daily(plan,jan).map(p=>[p.phase,p.to-p.from]),[['setup',120],['tear',120]])
  assert.deepEqual(busyRanges(daily(plan,jan)),['00:00 – 02:00','22:00 – 24:00'])
  assert.deepEqual(daily(plan,'2033-01-02').map(p=>[p.phase,p.to-p.from]),[['tear',400],['back',120]])
  assert.equal(summary(work).setup,'18 ч')
  assert.equal(offset(work.load,18*60),work.ready)
  assert.equal(rangeLabel(dec,7),'31 декабря 2032 – 6 января 2033')
})
test('actual assembly takes precedence over reserve and preserves breaks',()=>{
  const j={...work,assembly:[{start:work.load,end:'2033-01-01T03:15'},{start:'2033-01-01T11:00',end:'2033-01-01T12:15'}]}
  assert.deepEqual(phases(j).filter(p=>p.phase==='wait').map(p=>[p.start.slice(11),p.end.slice(11)]),[['03:15','11:00'],['12:15','18:00']])
  assert.deepEqual(busyRanges(daily(calendarPlan(j),'2033-01-01')),['00:00 – 03:15','11:00 – 12:15','22:00 – 24:00'])
  assert.equal(summary(j).setup,'20 ч 30 мин')
})
test('excluded stages do not occupy space or generate phantom days',()=>{
  const teardown={...work,participation:'teardown' as const}
  assert.deepEqual(calendarPlan(teardown).blocks.map(b=>b.phase),['tear','back'])
  assert.deepEqual(daily(calendarPlan(teardown),'2032-12-31'),[])
  assert.deepEqual(phases(teardown).map(p=>p.phase),['tear','back'])
  assert.deepEqual(phases({...work,participation:'setup'}).map(p=>p.phase),['load','setup'])
  assert.deepEqual(phases({...work,participation:'none',duty:{start:work.start,end:work.end}}).map(p=>p.phase),['show','duty'])
})
test('waiting begins at the actual finish even if the team finished early',()=>{
  const end='2033-01-01T00:45'
  const j={...work,assembly:[{start:work.load,end}]}
  assert.deepEqual(phases(j).filter(p=>p.phase==='wait'),[{phase:'wait',start:end,end:work.start}])
  assert.equal(summary(j).setup,'16 ч 45 мин')
})
test('moving only the end of an extra interval does not draw a fictitious shift',()=>{
  const first={start:work.load,end:work.ready}
  assert.deepEqual(phases({...work,assembly:[first,{start:'',end:work.start}]}),
    phases({...work,assembly:[first]}))
})
test('warehouse arrival and later unloading are separate boundaries',()=>{
  const j={...work,teardown:{start:work.end,end:'2033-01-02T00:45'}}
  assert.deepEqual(daily(calendarPlan(j),'2033-01-02').map(p=>[p.phase,p.from,p.to]),[['back',0,45]])
  assert.equal(summary(j).teardown,'2 ч 45 мин')
})

test('calendar skips a whole free day and only fills the actual part of an overnight duty',()=>{
  const j={...work,ready:'2032-12-31T14:00',end:'2033-01-02T03:00',warehouse:'2033-01-02T04:00'}
  const free=calendarPlan(j)
  assert.deepEqual(inDay([free],'2033-01-01'),[])
  assert.equal(startOfWeek([free],'2033-01-01'),'2033-01-01')
  assert.ok(phases(j).some(p=>p.phase==='show'))
  const duty={start:'2033-01-01T22:15',end:'2033-01-02T00:45'}
  const booked=calendarPlan({...j,duty})
  assert.deepEqual(daily(booked,'2033-01-01').map(p=>[p.phase,p.from,p.to]),[['duty',1335,1440]])
  assert.equal(startOfWeek([booked],'2033-01-01'),'2032-12-31')
  assert.deepEqual(busyRanges(daily(booked,'2033-01-02')),['00:00 – 00:45','03:00 – 06:30'])
  const onlyDuty=calendarPlan({...j,duty,participation:'none'})
  assert.equal(onlyDuty.first,'2033-01-01')
  assert.deepEqual(busyRanges(daily(onlyDuty,'2033-01-02')),['00:00 – 00:45'])
  assert.deepEqual(inDay([calendarPlan({...j,participation:'none',driver:true})],'2033-01-01'),[])
})

test('incomplete work has a dated marker without turning the whole event into a shift',()=>{
  const partial=calendarPlan({...parseJob(),start:work.start,participation:'setup'})
  assert.equal(partial.first,'2033-01-01')
  assert.equal(inDay([partial],'2033-01-01')[0].mark,work.start)
  assert.deepEqual(daily(partial,'2033-01-01'),[])
  const midnight=calendarPlan({...work,participation:'setup',ready:'2033-01-01T00:00'})
  assert.deepEqual(inDay([midnight],'2033-01-01'),[])
})
