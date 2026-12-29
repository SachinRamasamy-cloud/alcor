import { afterEach, expect, it, vi } from 'vitest'
import { AniListTransport, cardFields, fields } from './anilist'
import { cacheableShelf, shelfFreshness, cachedShelf } from './shelf-cache'

afterEach(()=>{vi.useRealTimers();vi.unstubAllGlobals()})

it('dispatches interactive traffic ahead of waiting shelves and coalesces duplicates',async()=>{
  vi.useFakeTimers()
  const calls:string[]=[]
  const client=new AniListTransport(async(_,init)=>{
    calls.push(JSON.parse(String(init?.body)).query)
    return Response.json({data:{ok:true}})
  })
  const home=client.query('query AlcorHome')
  await vi.advanceTimersByTimeAsync(0)
  const slow=client.query('query AlcorShelfWindow')
  const duplicate=client.query('query AlcorShelfWindow')
  const fast=client.query('query AlcorDetails')
  await vi.advanceTimersByTimeAsync(1001)
  expect(calls).toEqual(['query AlcorHome','query AlcorDetails','query AlcorShelfWindow'])
  await Promise.all([home,slow,duplicate,fast])
})

it('paces a low remaining quota and rejects pending reads on exhaustion', async()=>{
  vi.useFakeTimers()
  const fetcher=vi.fn<typeof fetch>(async()=>Response.json({data:{ok:true}},{headers:{'X-RateLimit-Remaining':'1'}}))
  const client=new AniListTransport(fetcher)
  await client.query('query AlcorHome')
  const next=client.query('query AlcorBrowse')
  await vi.advanceTimersByTimeAsync(2000)
  expect(fetcher).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(101)
  await next
  fetcher.mockResolvedValueOnce(Response.json({data:{ok:true}},{headers:{'X-RateLimit-Remaining':'0'}}))
  const last=client.query('query AlcorDetails')
  const blocked=expect(client.query('query AlcorShelfWindow')).rejects.toMatchObject({status:429})
  await vi.advanceTimersByTimeAsync(2101)
  await Promise.all([last,blocked])
  expect(fetcher).toHaveBeenCalledTimes(3)
})

it('limits tab traffic even when quota headers are absent',async()=>{
  vi.useFakeTimers()
  const fetcher=vi.fn<typeof fetch>(async()=>Response.json({data:{ok:true}}))
  const client=new AniListTransport(fetcher)
  const results=Promise.allSettled(Array.from({length:31},(_,i)=>client.query('query AlcorCatalogue',{page:i+1})))
  await vi.advanceTimersByTimeAsync(59999)
  expect(fetcher).toHaveBeenCalledTimes(30)
  expect((await results)[30]).toMatchObject({status:'rejected',reason:{status:429}})
  await vi.advanceTimersByTimeAsync(1)
  await client.query('query AlcorDetails')
  expect(fetcher).toHaveBeenCalledTimes(31)
})

it('limits browser persistence to short-lived fixed public shelves',()=>{
  expect(cacheableShelf('query AlcorHomeBatch($page:Int)',{page:1})).toBe(true)
  expect(cacheableShelf('query AlcorShelfWindow',{page:2})).toBe(false)
  for(const name of ['AlcorDetails','AlcorCatalogue','AlcorRecommendations'])expect(cacheableShelf('query '+name,{})).toBe(false)
  expect(cacheableShelf('query AlcorBrowse',{search:'personal'})).toBe(false)
  expect(shelfFreshness(0)).toBe('fresh')
  expect(shelfFreshness(240000)).toBe('refresh')
  expect(shelfFreshness(-1)).toBe('expired')
  expect(shelfFreshness(300000)).toBe('expired')
  expect(cardFields).toContain('coverImage')
  expect(cardFields).not.toContain('tags')
  expect(fields).toContain('tags')
})

it('reuses good shelf data, refreshes late hits, evicts expired rows and skips incomplete results',async()=>{
  vi.useFakeTimers()
  const entries=new Map<string,unknown>()
  function success<T>(result:T){
    const request={result,onsuccess:()=>{}}
    void Promise.resolve().then(()=>request.onsuccess())
    return request
  }
  const pages={
    get:(key:string)=>success(entries.get(key)),
    put:(value:unknown,key:string)=>entries.set(key,value),
    delete:(key:string)=>entries.delete(key),
    index:()=>({openCursor:()=>success(null)}),
  }
  const db={transaction:()=>({objectStore:()=>pages}),close:()=>{}}
  vi.stubGlobal('indexedDB',{open:()=>success(db)})
  const key=JSON.stringify({query:'query AlcorHome { anime: Page(perPage: 12) { media { id title { english } isAdult } } }'})
  const data={anime:{media:[{id:20,title:{english:'Naruto'},isAdult:false}]}}
  const load=vi.fn(async()=>data)
  expect(await cachedShelf(key,load)).toEqual(data)
  await vi.advanceTimersByTimeAsync(10)
  expect(await cachedShelf(key,load)).toEqual(data)
  expect(load).toHaveBeenCalledOnce()
  await vi.advanceTimersByTimeAsync(240000)
  const incomplete=vi.fn(async()=>({}))
  expect(await cachedShelf(key,incomplete)).toEqual(data)
  await vi.advanceTimersByTimeAsync(10)
  expect(incomplete).toHaveBeenCalledOnce()
  expect(entries.get(key)).toMatchObject({data})
  await vi.advanceTimersByTimeAsync(60000)
  await cachedShelf(key,incomplete)
  expect(entries.size).toBe(0)
})
