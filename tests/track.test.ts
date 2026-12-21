import {strict as assert} from 'node:assert'
import {test} from 'node:test'
import {handleCenters,minutes,movedStamp} from '../src/track.ts'

const start = {id:'start',label:'Начало',value:'2027-01-03T23:59'}
const end = {id:'end',label:'Конец',value:'2027-01-04T00:29'}
const tick = minutes(start.value)

test('drag keeps CRM precision across midnight and skips missing marks', () => {
  const points = [start,{...start,value:''},end]
  assert.equal(movedStamp(points,0,tick,11,false),'2027-01-04T00:09')
  assert.equal(movedStamp(points,0,tick,100,false),end.value)
  assert.equal(movedStamp([{...start,max:'2027-01-04T00:05'}],0,tick,12,false),'2027-01-04T00:05')
})

test('personal ranges stay positive, clip to show bounds and preserve empty placeholders', () => {
  const points = [{...start,min:start.value},{...end,max:end.value}]
  assert.equal(movedStamp(points,0,tick,-100,true),start.value)
  assert.equal(movedStamp(points,0,tick,100,true),'2027-01-04T00:19')
  assert.equal(movedStamp(points,1,tick+30,-100,true),'2027-01-04T00:09')
  assert.equal(movedStamp(points,1,tick+30,100,true),end.value)
  const blank = [{...start,value:''},{...end,value:''}]
  assert.equal(movedStamp(blank,0,tick,0,true),'')
  assert.equal(movedStamp(blank,0,tick,10,true),'2027-01-04T00:09')
})

test('coincident handles can be grabbed independently at either edge', () => {
  for (const x of [0,250,500]) {
    const centers = handleCenters([x,x,x,x,x],500)
    assert.ok(centers[0] >= 22 && centers[4] <= 478)
    assert.ok(centers.slice(1).every((v,i) => v - centers[i] >= 44))
  }
})
