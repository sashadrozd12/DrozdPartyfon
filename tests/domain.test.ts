import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import type { Job } from '../src/model.ts'
import {
  addDays, duration, intersects, nextPay, reserve, status, summary, validate, finalize,
  plannedTeardown, teardownReserve, workMinutes,
} from '../src/domain.ts'
import { configured, init, save } from '../src/storage.ts'

const job: Job = {
  id: 'a', venue: 'Тестовый зал', address: '', mass: '', volume: '', crew: '',
  power: '', note: '', earnings: '', participation: 'both', confirmed: false,
  load: '2031-02-01T07:00', setup: '2031-02-01T09:00', ready: '2031-02-02T01:00',
  start: '2031-02-02T17:00', end: '2031-02-02T22:00', warehouse: '2031-02-02T23:10',
  assembly: [],
}
const done: Job = {
  ...job, confirmed: true,
  assembly: [
    { start: job.load, end: '2031-02-01T22:00' },
    { start: '2031-02-02T16:00', end: job.start },
  ],
  duty: { start: job.start, end: '2031-02-02T19:30' },
  teardown: { start: job.end, end: '2031-02-03T00:20' },
}

test('duration across midnight and year boundaries preserves minutes', () => {
  assert.equal(duration('2031-12-31T23:59', '2032-01-01T00:01'), 2)
  assert.equal(addDays('2032-02-28', 1), '2032-02-29')
  assert.equal(addDays('2032-01-01', -1), '2031-12-31')
})

test('reserve uses loading, rounds down, then clips at event start', () => {
  assert.equal(reserve(job), 420)
  assert.equal(summary(job).setup, '18–25 ч')
  assert.equal(summary({ ...job, setup: job.ready }).setup, '18–25 ч')
  const short = { ...job, ready: '2031-02-01T17:00' }
  assert.equal(summary(short).setup, '10–14 ч')
  assert.equal(summary({ ...short, start: '2031-02-01T19:00' }).setup, '10–12 ч')
  assert.equal(reserve({ ...short, start: '2031-02-01T18:35' }), 95)
  assert.equal(reserve({ ...short, start: short.ready }), 0)
})

test('actual intervals replace the estimate and exclude breaks', () => {
  assert.equal(validate(done), '')
  assert.equal(reserve(done), 0)
  assert.deepEqual(summary(done), { setup: '16 ч', teardown: '2,33 ч', duty: '2,5 ч' })
  assert.equal(summary({ ...job, assembly: [{ start: job.load, end: '2031-02-02T02:15' }] }).setup, '19 ч 15 мин')
})

test('participation controls which actual hours are required to confirm', () => {
  assert.equal(validate(job), '')
  assert.ok(validate({ ...job, confirmed: true }))
  assert.ok(validate({ ...done, teardown: undefined }))
  assert.equal(validate({ ...done, participation: 'setup', teardown: undefined }), '')
  assert.equal(validate({ ...done, participation: 'teardown', assembly: [] }), '')
  assert.equal(summary({ ...job, participation: 'teardown' }).setup, 'Не участвовал')
  assert.notEqual(summary({ ...job, participation: 'setup' }).teardown, summary(job).teardown)
})

test('duty lies wholly in the event and can touch but never overlap assembly', () => {
  assert.equal(validate({ ...done, duty: { start: job.start, end: job.end } }), '')
  assert.ok(validate({ ...done, duty: { start: job.ready, end: job.end } }))
  assert.ok(validate({ ...done, duty: { start: job.start, end: job.warehouse } }))
  assert.ok(validate({ ...done, assembly: [{ start: job.load, end: '2031-02-02T17:01' }] }))
})

test('invalid dates, reversed spans and unconfirmed payments are rejected', () => {
  assert.ok(validate({ ...job, ready: '2031-02-30T09:00' }))
  assert.ok(validate({ ...job, ready: job.load }))
  assert.ok(validate({ ...done, teardown: { start: job.end, end: job.start } }))
  assert.ok(validate({ ...job, paidOn: '2031-02-03' }))
})

test('period membership includes overnight teardown without duplicating a record', () => {
  assert.ok(intersects(done, '2031-02-01', '2031-02-01'))
  assert.ok(intersects(done, '2031-02-03', '2031-02-03'))
  assert.ok(!intersects(done, '2031-02-04', '2031-02-04'))
  assert.ok(!intersects({ ...done, teardown: { start: job.end, end: '2031-02-03T00:00' } }, '2031-02-03', '2031-02-03'))
})

test('status changes the day after the last interval, confirmed jobs remain final', () => {
  assert.equal(status(job, '2031-01-31'), 'upcoming')
  assert.equal(status(job, '2031-02-02'), 'active')
  assert.equal(status(job, '2031-02-03'), 'active')
  assert.equal(status(job, '2031-02-04'), 'review')
  assert.equal(status({ ...done, confirmed: false }, '2031-02-03'), 'active')
  assert.equal(status(done, '2031-02-05'), 'due')
  assert.equal(status({ ...done, paidOn: '2031-02-05' }, '2032-02-01'), 'paid')
})

test('confirming the schedule uses edited milestones once, preserving personal overrides', () => {
  const edited = {...job, ready:'2031-02-02T01:10',teardown:done.teardown}
  const closed=finalize(edited)
  assert.equal(validate(closed),'')
  assert.deepEqual(closed.assembly,[{start:edited.load,end:edited.ready}])
  assert.deepEqual(workMinutes(closed),{setup:1090,teardown:140,duty:0})
  assert.equal(summary(closed).setup,'18,17 ч')
  assert.equal(reserve(closed)+teardownReserve(closed),0)
  assert.deepEqual(finalize(done),done)
  assert.equal(validate(finalize({...job,load:''})),'')
  assert.ok(validate(finalize({...job,load:'',setup:''})))
})

test('forecast covers a late return plus unloading, ignores impossible arrival and never moves the show',()=>{
  const same={...job,warehouse:job.end}
  assert.deepEqual(plannedTeardown(same),{start:job.end,end:'2031-02-03T08:50'})
  assert.equal(teardownReserve(same),240)
  assert.equal(summary(same).teardown,'10,83–14,83 ч')
  assert.equal(validate({...same,warehouse:job.start}),'')
  assert.deepEqual(plannedTeardown({...same,warehouse:job.start}),plannedTeardown(same))
  assert.equal(plannedTeardown({...same,warehouse:'2031-02-03T10:00'}).end,'2031-02-03T12:00')
  assert.equal(intersects(same,'2031-02-03','2031-02-03'),true)
  assert.equal(finalize(same).teardown?.end,plannedTeardown(same).end)
  assert.equal(summary(finalize(same)).teardown,'10,83 ч')
  assert.equal(teardownReserve({...same,participation:'setup'}),0)
})

test('biweekly payout date advances on Thursday including over New Year', () => {
  assert.equal(nextPay('2026-12-01'), '2026-12-02')
  assert.equal(nextPay('2026-12-16'), '2026-12-16')
  assert.equal(nextPay('2026-12-17'), '2026-12-30')
  assert.equal(nextPay('2026-12-31'), '2027-01-13')
})

test('in-memory preview rejects edits to locked jobs without partial batch changes', async () => {
  assert.equal(configured, false)
  const second = { ...done, id: 'b' }
  await init([done, second])
  const paid = [done, second].map(row => ({ ...row, paidOn: '2031-02-05' }))
  await assert.rejects(save([paid[0], { ...paid[1], venue: 'Другой зал' }]))
  assert.deepEqual(await init([]), [done, second])
  await save(paid)
  assert.deepEqual(await init([]), paid)
  await save([{ ...done, paymentChange: 'cancelled' }])
  assert.equal((await init([]))?.[0].paidOn, undefined)
})
