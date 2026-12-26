import test from 'node:test'
import assert from 'node:assert/strict'
import {addDays,findDuplicate,intersects,recordedDates,status,validate,withHistory} from '../src/domain.ts'
import {minskNow,minskToday} from '../src/time.ts'
import {parseJob} from '../src/parse.ts'
import {calendarPlan,daily,startOfWeek} from '../src/timeline.ts'
import {amount,income} from '../src/money.ts'
import {milestones} from '../src/model.ts'

const draft={...parseJob(),venue:'Зал А'}
const load='2030-01-30T08:00'
const start='2030-01-31T18:00'
const end='2030-01-31T23:00'
const job={...draft,load,start,end,setup:'2030-01-30T10:00',ready:'2030-01-31T02:00',warehouse:'2030-01-31T23:50'}
test('Minsk midnight is independent of the timezone of the browser',()=>{
  assert.equal(minskNow(new Date('2026-12-15T20:59:59Z')),'2026-12-15T23:59')
  assert.equal(minskToday(new Date('2026-12-15T21:00:00Z')),'2026-12-16')
})
test('every subset of planned dates can be saved and displayed safely',()=>{
  for(let mask=0;mask<64;mask++){
    const partial={...job}
    milestones.forEach((key,i)=>{if(!(mask&(1<<i)))partial[key]=''})
    assert.equal(validate(partial),'')
    for(const day of ['2030-01-30','2030-01-31']){
      for(const part of daily(calendarPlan(partial),day))assert.ok(part.from>=0&&part.to<=1440&&part.to>part.from)
    }
  }
  assert.equal(status(draft,'2030-01-30'),'incomplete')
  assert.equal(recordedDates(draft).length,0)
  assert.ok(intersects({...draft,start},'2030-01-31','2030-01-31'))
  assert.ok(validate({...draft,start,end:load}))
})
test('a possible duplicate warns on same venue/day, not the current record',()=>{
  assert.equal(findDuplicate(job,[job]),undefined)
  const second={...job,id:'second',venue:' ЗАЛ   а ',start:'2030-01-31T19:00'}
  assert.equal(findDuplicate(second,[job]),job)
  assert.equal(findDuplicate({...second,start:'2030-02-01T10:00'},[job]),undefined)
  assert.equal(findDuplicate({...second,start:''},[job]),job)
})
test('day two and three start from day one, unloading controls the review date',()=>{
  const work={...job,teardown:{start:end,end:'2030-02-01T02:00'}}
  const plans=[calendarPlan(work)]
  assert.equal(startOfWeek(plans,'2030-01-31'),'2030-01-30')
  assert.equal(startOfWeek(plans,'2030-02-01'),'2030-01-30')
  assert.equal(startOfWeek(plans,'2030-02-02'),'2030-02-02')
  assert.equal(status(work,'2030-02-01'),'active')
  assert.equal(status(work,'2030-02-02'),'review')
  assert.equal(status({...work,warehouse:'2030-02-05T00:00'},'2030-02-02'),'review')
})
test('original plan, incomplete dates and previous earnings remain distinct',()=>{
  const first=withHistory({...job,ready:''})
  const next=withHistory({...first,ready:job.ready,earnings:'50,25'},first)
  const final=withHistory({...next,earnings:'70'},next)
  assert.equal(final.originalPlan?.ready,'')
  assert.equal(final.previousEarnings,'50,25')
  assert.equal(next.previousEarnings,'')
})
test('amounts in kopecks, separate receipts, expectations and unknowns',()=>{
  assert.equal(amount('1 123,4'),112340)
  assert.equal(amount('12.05'),1205)
  assert.equal(amount(''),undefined)
  assert.equal(amount('2,015'),undefined)
  assert.ok(validate({...draft,earnings:'abc'}))
  const jobs=[{...job,earnings:'100,15'},{...job,id:'paid',paidOn:'2030-02-05',earnings:'80,51'},
    {...job,id:'missing'},{...job,id:'zero',earnings:'0'}]
  const jan=income(jobs,'2030-01-01','2030-01-31')
  assert.equal(jan.received,0)
  assert.equal(jan.expected,10015)
  assert.equal(jan.unknown,1)
  const feb=income(jobs,'2030-02-01',addDays('2030-02-01',10))
  assert.equal(feb.received,8051)
  // The forecast for this late show extends into the following month.
  assert.equal(feb.expected,10015)
  assert.equal(feb.rows.length,4)
  const afterUnload=income(jobs,'2030-02-02','2030-02-10')
  assert.equal(afterUnload.expected,0)
  assert.equal(afterUnload.rows.length,1)
})
