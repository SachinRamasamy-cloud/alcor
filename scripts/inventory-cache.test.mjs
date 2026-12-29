import {test} from 'node:test'
import assert from 'node:assert/strict'
import {inventoryCache, nativeLoader, mappingCache} from './inventory-cache.mjs'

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

function fixture(overrides={}, options={}) {
  return nativeLoader({
    providers:async () => ['first','second','first','../bad'],
    media:async id => ({id:Number(id)}),
    mapping:async () => ({shared:true}),
    ...overrides,
  }, options)
}
const available = {episodes:{sub:[{number:1}]}}
const empty = {episodes:{sub:[], dub:[]}}

test('first inventory returns while the full lookup is pending, and all callers share work', async () => {
  const calls = []
  let release, mappings = 0, pending = 0
  const second = new Promise(resolve => { release = resolve })
  const get = inventoryCache(fixture({
    mapping:async () => { mappings++; return {shared:true} },
    episodes:async (id,[name],title,mapping) => {
      calls.push([id,name,title.id,mapping.shared])
      if (name === 'second') await second
      return {[name]:available}
    },
  }))
  const path = '/episodes/1535'
  const complete = get(path,{complete:true})
  const early = await get(path,{onPending:() => pending++})
  assert.deepEqual(early,{first:available})
  assert.equal(pending,1)
  release()
  const final = await complete
  assert.deepEqual(final,{first:available,second:available})
  assert.equal(await get(path,{onPending:() => pending++}),final)
  assert.equal(pending,1)
  assert.deepEqual(early,{first:available})
  assert.deepEqual(calls,[['1535','first',1535,true],['1535','second',1535,true]])
  assert.equal(mappings,1)
})

test('empty, malformed, failed, or wholly timed-out inventory are distinguishable', async () => {
  const query = episodes => inventoryCache(fixture({episodes},{budgetMs:40}))('/episodes/1')
  const result = await query(async (_, [name]) => ({[name]:empty}))
  assert.deepEqual(result,{first:empty,second:empty})
  await assert.rejects(query(async () => { throw Error('offline') }), /unavailable/)
  await assert.rejects(query(async () => ({})), /unavailable/)
  await assert.rejects(query(() => new Promise(() => {})), /unavailable/)
  await assert.rejects(inventoryCache(fixture({media:async () => ({id:2})}))('/episodes/1'), /Invalid/)
  await assert.rejects(inventoryCache(fixture({providers:() => new Promise(() => {})},
    {dependencyMs:40}))('/episodes/1'), /timed out/)
})

test('missing mappings do not block a viable provider; late results cannot mutate cached snapshots', async () => {
  let now = 0, release, calls = 0
  const held = new Promise(resolve => { release = resolve })
  const get = inventoryCache(fixture({
    mapping:() => new Promise(() => {}),
    episodes:async (_, [name], title, mapping) => {
      calls++
      if (mapping !== null) throw Error('Unexpected mapping')
      if (name === 'second') await held
      return {[name]:available}
    },
  }, {budgetMs:65,mappingMs:5}),32,()=>now)
  const early = await get('/episodes/1',{complete:true})
  assert.deepEqual(early,{first:available})
  release()
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(await get('/episodes/1'),{first:available})
  now = 15001
  assert.deepEqual(await get('/episodes/1',{complete:true}),{first:available,second:available})
  assert.equal(calls,4)
})

test('an empty provider cannot win discovery ahead of an available one', async () => {
  const get=inventoryCache(fixture({episodes:async (_, [name]) => ({
    [name]:name==='first'?empty:available,
  })}))
  const result = await get('/episodes/1')
  assert.deepEqual(result,{first:empty,second:available})
})

test('bounded mappings share pending requests and expire independently', async () => {
  let now=0, calls=0
  const get = mappingCache(async url => {
    calls++
    const id = new URL(url).searchParams.get('anilist_id')
    return Response.json({mappings:{anilist_id:Number(id)},episodes:{}})
  },2,()=>now)
  const [first,second] = await Promise.all([get('20'),get('20')])
  assert.equal(first,second)
  assert.equal(calls,1)
  await get('21')
  await get('20')
  await get('22')
  await get('21')
  assert.equal(calls,4)
  now += 300001
  await get('21')
  assert.equal(calls,5)
  await assert.rejects(get('/watch/20'))
  assert.equal(calls,5)
})

test('bad IDs, oversized mappings and failures never poison a retry', async () => {
  const replies = [
    new Response(null,{status:404}),
    new Response(null,{status:503}),
    Response.json({mappings:{anilist_id:10},episodes:{}}),
    new Response(' '.repeat(4000001)),
    Response.json({mappings:{anilist_id:20},episodes:{}}),
  ]
  const get = mappingCache(async () => replies.shift())
  assert.equal(await get('20'),null)
  await assert.rejects(get('20'),/unavailable/)
  await assert.rejects(get('20'),/Invalid mapping/)
  await assert.rejects(get('20'),/too large/)
  assert.equal((await get('20')).mappings.anilist_id,20)
})

test('late AniZip enriches exact undated matches without rewriting evidence or refetching', async () => {
  let release, calls=0
  const gate = new Promise(resolve => { release=resolve })
  const mapping = mappingCache(async () => {
    calls++
    await gate
    return Response.json({mappings:{anilist_id:20},episodes:{
      1:{episode:'1',airDateUtc:'2026-01-01T12:00:00Z'},
      2:{episode:'2',airDate:'2024-02-01'},
      3:{episode:'4',airDate:'2024-03-01'},
    }})
  })
  const get = inventoryCache(fixture({
    providers:async()=>['first'],mapping,
    episodes:async()=>({first:{episodes:{sub:[
      {number:1},{number:2,airDate:'2027-01-01'},{number:3},
    ]}}}),
  },{mappingMs:5}))
  const first=await get('/episodes/20')
  const browser=mapping('20')
  release()
  await browser
  const final=await get('/episodes/20',{complete:true})
  assert.equal(calls,1)
  assert.equal(first.first.episodes.sub[0].airDateUtc,undefined)
  assert.equal(final.first.episodes.sub[0].airDateUtc,'2026-01-01T12:00:00Z')
  assert.equal(final.first.episodes.sub[1].airDate,'2027-01-01')
  assert.equal(final.first.episodes.sub[2].airDate,undefined)
})
