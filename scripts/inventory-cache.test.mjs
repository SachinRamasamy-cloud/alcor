import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inventoryCache} from './inventory-cache.mjs'

test('share same-title requests, refresh LRU and expire independently', async () => {
  let now = 0
  const calls = []
  const get = inventoryCache(async id => {
    calls.push(id)
    return {test:{episodes:{sub:[{number:1}]}}}
  }, 2, () => now)
  const [first, second] = await Promise.all([get('/episodes/1'), get('/episodes/1')])
  assert.equal(first, second)
  await get('/episodes/2')
  await get('/episodes/1')
  await get('/episodes/3')
  await get('/episodes/2')
  now += 300001
  await get('/episodes/3')
  assert.deepEqual(calls, ['1', '2', '3', '2', '3'])
})

test('empty and failed responses are retried and watch URLs never enter the cache', async () => {
  let calls = 0
  const get = inventoryCache(async () => {
    if (++calls === 1) throw Error('down')
    return calls === 2 ? {} : {test:{episodes:{sub:[{number:1}]}}}
  })
  await assert.rejects(get('/episodes/7'))
  await get('/episodes/7')
  await get('/episodes/7')
  await assert.rejects(get('/watch/provider/7/sub/provider-1'))
  assert.equal(calls, 3)
})
