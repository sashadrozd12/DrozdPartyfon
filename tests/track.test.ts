import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {minutes,movedStamp,wheelStamp} from '../src/track.ts'
import {importJob} from '../src/parse.ts'

test('import preserves raw CRM data, rounds down and rolls overnight across years',()=>{
  const j=importJob('Дата окончания ивента 31.12.2031 23:59')
  assert.equal(j.end,'2031-12-31T23:50')
  assert.equal(j.crmPlan?.end,'2031-12-31T23:59')
  assert.equal(wheelStamp('2031-12-31',1,0,j.end),'2032-01-01T01:00')
})

const start = {id:'start',label:'Начало',value:'2027-01-03T23:59'}
const end = {id:'end',label:'Конец',value:'2027-01-04T00:29'}
const tick = minutes(start.value)

test('drag snaps across midnight and preserves exact limits and untouched CRM times', () => {
  const points = [start,{...start,value:''},end]
  assert.equal(movedStamp(points,0,tick,0,false),start.value)
  assert.equal(movedStamp(points,0,tick,11,false),'2027-01-04T00:10')
  assert.equal(movedStamp(points,0,tick,100,false),'2027-01-04T00:20')
  assert.equal(movedStamp([{...start,max:'2027-01-04T00:05'}],0,tick,12,false),'2027-01-04T00:00')
})

test('drag and arrow keys move off-grid times onto absolute ten-minute marks', () => {
  const offGrid = {...start,value:'2027-01-03T18:05'}
  const onGrid = {...start,value:'2027-01-03T18:00'}
  const anchor = minutes(offGrid.value)
  assert.equal(movedStamp([offGrid],0,anchor,-5,false),onGrid.value)
  assert.equal(movedStamp([offGrid],0,anchor,5,false),'2027-01-03T18:10')
  assert.equal(movedStamp([offGrid],0,anchor,'previous',false),onGrid.value)
  assert.equal(movedStamp([offGrid],0,anchor,'next',false),'2027-01-03T18:10')
  assert.equal(movedStamp([onGrid],0,minutes(onGrid.value),'previous',false),'2027-01-03T17:50')
  assert.equal(movedStamp([onGrid],0,minutes(onGrid.value),'next',false),'2027-01-03T18:10')
})

test('personal ranges stay positive, clip to show bounds and preserve empty placeholders', () => {
  const points = [{...start,min:start.value},{...end,max:end.value}]
  assert.equal(movedStamp(points,0,tick,-100,true),'2027-01-04T00:00')
  assert.equal(movedStamp(points,0,tick,100,true),'2027-01-04T00:20')
  assert.equal(movedStamp(points,1,tick+30,-100,true),'2027-01-04T00:00')
  assert.equal(movedStamp(points,1,tick+30,100,true),'2027-01-04T00:20')
  const blank = [{...start,value:''},{...end,value:''}]
  assert.equal(movedStamp(blank,0,tick,0,true),'')
  assert.equal(movedStamp(blank,0,tick,10,true),'2027-01-04T00:00')
})

test('a short personal range keeps its exact endpoints when a step would cross them', () => {
  const shortEnd = {...end,value:'2027-01-04T00:01'}
  const points = [start,shortEnd]
  assert.equal(movedStamp(points,0,tick,'next',true),'2027-01-04T00:00')
  assert.equal(movedStamp(points,1,tick+2,'previous',true),'2027-01-04T00:00')
  const sameDate = {...start,value:'2027-01-04T00:02'}
  const later = {...end,value:'2027-01-04T00:03'}
  assert.equal(movedStamp([sameDate,later],0,minutes(sameDate.value),'next',true),sameDate.value)
  assert.equal(movedStamp([sameDate,later],1,minutes(later.value),'previous',true),later.value)
})

test('coincident milestones can move apart or stop at the exact shared boundary', () => {
  const teardown = {...end,value:start.value}
  const points = [start,teardown]
  assert.equal(movedStamp(points,0,tick,'previous',false),'2027-01-03T23:50')
  assert.equal(movedStamp(points,0,tick,'next',false),start.value)
  assert.equal(movedStamp(points,1,tick,'previous',false),teardown.value)
  assert.equal(movedStamp(points,1,tick,'next',false),'2027-01-04T00:00')
})
