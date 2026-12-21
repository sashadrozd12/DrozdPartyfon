import assert from 'node:assert/strict'
import {test} from 'node:test'
import {daily,phases} from '../src/timeline.ts'
import {parseJob} from '../src/parse.ts'
import {offset,days,rangeLabel} from '../src/time.ts'
import {summary} from '../src/domain.ts'

const work={...parseJob(), venue:'Тестовый зал', load:'2032-12-31T08:00', setup:'2032-12-31T10:00',
  ready:'2033-01-01T02:00',start:'2033-01-01T18:00',end:'2033-01-01T22:00',warehouse:'2033-01-01T23:59'}
test('split across New Year keeps the display and accounting consistent',()=>{
  const [dec,jan]=days('2032-12-31',7)
  assert.deepEqual(daily(work,dec).map(p=>p.to-p.from),[120,840])
  assert.deepEqual(daily(work,jan).map(p=>p.to-p.from),[120,420,540,240,120])
  assert.deepEqual(daily(work,'2033-01-02').map(p=>[p.phase,p.to-p.from]),[['tear',410],['back',120],['buffer',240]])
  assert.equal(summary(work).setup,'18–25 ч')
  assert.equal(offset(work.load,18*60),work.ready)
  assert.equal(rangeLabel(dec,7),'31 декабря 2032 – 6 января 2033')
})
test('actual assembly takes precedence over reserve and preserves breaks',()=>{
  const j={...work,assembly:[{start:work.load,end:'2033-01-01T03:15'},{start:'2033-01-01T11:00',end:'2033-01-01T12:15'}]}
  assert.equal(phases(j).some(p=>p.phase==='buffer'&&p.start<work.start),false)
  assert.deepEqual(phases(j).filter(p=>p.phase==='wait').map(p=>[p.start.slice(11),p.end.slice(11)]),[['03:15','11:00'],['12:15','18:00']])
  assert.equal(summary(j).setup,'20 ч 30 мин')
})
test('reserves keep their source color even when clipped at midnight',()=>{
  const j={...work,ready:'2032-12-31T23:00',start:'2033-01-01T10:00',end:'2033-01-01T14:00',warehouse:''}
  const reserves=(day:string)=>daily(j,day).filter(p=>p.phase==='buffer').map(p=>p.reserveFor)
  assert.deepEqual(reserves('2032-12-31'),['setup'])
  assert.deepEqual(reserves('2033-01-01'),['setup','back'])
  assert.deepEqual(reserves('2033-01-02'),['back'])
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
  assert.deepEqual(daily(j,'2033-01-02').map(p=>[p.phase,p.from,p.to]),[['back',0,45]])
  assert.equal(summary(j).teardown,'2 ч 45 мин')
})
