import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { withHistory } from '../src/domain.ts'
import { configured, init, save } from '../src/storage.ts'
import type { Job } from '../src/model.ts'

function fixture(id: string): Job {
  return {
    id, venue: 'Зал', address: '', mass: '', volume: '', crew: '', power: '', note: '',
    earnings: '', participation: 'setup', confirmed: false, assembly: [],
    load: '2034-05-01T10:00', setup: '2034-05-01T12:00', ready: '2034-05-01T13:00',
    start: '2034-05-01T16:00', end: '2034-05-01T19:00', warehouse: '2034-05-01T22:00',
  }
}

const legacy = fixture('legacy')
const locked = { ...fixture('old-locked'), confirmed: true, earnings: '76',
  assembly: [{ start: legacy.load, end: legacy.ready }] }
assert.equal(configured, false)
await init([legacy, locked])

async function read(id: string) {
  const found = (await init([]))?.find(row => row.id === id)
  assert.ok(found)
  return found
}

test('capture the initial dates before editing a legacy job and reject snapshot replacement', async () => {
  const updated = withHistory({ ...legacy, ready: legacy.start }, legacy)
  assert.equal(updated.originalPlan?.ready, legacy.ready)
  const forged = { ...updated, originalPlan: { ...updated.originalPlan!, ready: legacy.start } }
  await assert.rejects(save([forged]), /расписание/)
  const [saved] = await save([updated])
  await assert.rejects(save([forged]), /расписание/)
  await assert.rejects(save([{ ...updated, originalPlan: undefined }]), /расписание/)
  assert.deepEqual(await read(legacy.id), saved)
})

test('save the six original values even when some dates have not been entered', async () => {
  const first = withHistory({ ...fixture('incomplete'), warehouse: '' })
  await assert.rejects(save([{ ...first, originalPlan: { ...first.originalPlan!, warehouse: legacy.warehouse } }]))
  await save([first])
  const completed = withHistory({ ...first, warehouse: legacy.warehouse }, first)
  await save([completed])
  assert.equal((await read(first.id)).originalPlan?.warehouse, '')
})

test('project value is optional, independent of income and preserved when closing a job', async () => {
  const first = withHistory({ ...fixture('value'), projectValue: '5', earnings: '120,50' })
  await save([first])
  const draft = await read(first.id)
  assert.equal(draft.projectValue, '5')
  assert.equal(draft.earnings, '120,50')
  const closed = withHistory({ ...draft, confirmed:true, assembly:[{ start:draft.load, end:draft.ready }] }, draft)
  const [stored]=await save([closed])
  await save([withHistory({...stored,earnings:'130'},stored)])
  assert.equal((await read(first.id)).projectValue,'5')
  assert.equal((await read(locked.id)).projectValue, undefined)
})

test('edit confirmed and paid work while retaining payment, initial dates and prior values', async () => {
  const [updated] = await save([withHistory({ ...locked, earnings: '100' }, locked)])
  assert.equal(updated.previousEarnings, '76')
  const [paid] = await save([{ ...updated, paidOn: '2034-05-05' }])
  const corrected = withHistory({ ...paid, earnings: '120', projectValue:'3', venue:'Другой зал',
    assembly:[{start:legacy.load,end:legacy.start}] }, paid)
  assert.equal(corrected.previousEarnings, '100')
  for (const change of [{ history:[] },{ assembly: [] },{ previousEarnings: '0' }, { originalPlan: undefined }]) {
    await assert.rejects(save([{ ...corrected, ...change }]))
  }
  assert.deepEqual(await read(paid.id), paid)
  const [stored]=await save([corrected])
  assert.equal(stored.paidOn,paid.paidOn)
  assert.deepEqual(stored.history?.at(-1)?.changes.assembly,[paid.assembly,corrected.assembly])
  assert.deepEqual(stored.history?.at(-1)?.changes.earnings,['100','120'])
  assert.deepEqual(await read(paid.id), stored)
  await assert.rejects(save([{ ...stored, previousEarnings: undefined }]))
})

test('empty former earnings are preserved as an explicit marker, including after payment cancellation', async () => {
  const original = withHistory({ ...locked, id: 'empty', earnings: '', paidOn: '2034-05-07' })
  await save([original])
  const edited = withHistory({ ...original, earnings: '15' }, original)
  const [stored]=await save([edited])
  await save([{ ...stored, paidOn: undefined, paymentChange: 'cancelled' }])
  assert.equal((await read(original.id)).previousEarnings, '')
})
