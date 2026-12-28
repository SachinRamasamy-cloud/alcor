import { afterEach, describe, expect, it, vi } from 'vitest'
import { aniHome,aniBrowse,aniCatalogue,browseSections, AniListTransport, fromAniList } from './anilist'

afterEach(() => {vi.useRealTimers();vi.unstubAllEnvs();vi.unstubAllGlobals()})
describe('public AniList transport', () => {
  it('retrieves distinct member discovery sources and omits unused variables for subset refills',async()=>{
    vi.resetModules()
    const {aniShelfWindow}=await import('./anilist')
    const fetcher=vi.fn<typeof fetch>(async(_url,options)=>{
      const body=JSON.parse(String(options?.body))
      expect(body.query).not.toContain('$tomorrow')
      expect(body.query).not.toContain('latest:')
      expect(body.query).toContain('status: RELEASING')
      return new Response(JSON.stringify({data:{airing:{media:[],pageInfo:{hasNextPage:false}}}}))
    });vi.stubGlobal('fetch',fetcher)
    expect(await aniShelfWindow('home-discovery',2,undefined,['airing'])).toEqual({airing:{items:[],hasMore:false}})
    await expect(aniShelfWindow('home-discovery',1,undefined,['unknown'])).rejects.toMatchObject({code:'INVALID_REQUEST'})
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('batches bounded refill windows with source continuation and unchanged shelf filters',async()=>{
    vi.resetModules()
    const {aniShelfWindow}=await import('./anilist')
    const fetcher=vi.fn<typeof fetch>(async(_url,options)=>{
      const body=JSON.parse(String(options?.body))
      expect(body.variables.page).toBe(1)
      expect(body.query.match(/Page\(page: \$page, perPage: 24\)/g)).toHaveLength(5)
      expect(body.query).toContain('sort: SCORE_DESC')
      expect(body.query).toContain('sort: TRENDING_DESC')
      expect(body.query).toContain('status: NOT_YET_RELEASED')
      expect(body.query).toContain('status_not: NOT_YET_RELEASED, startDate_lesser: $tomorrow')
      expect(new Headers(options?.headers).has('Authorization')).toBe(false)
      return new Response(JSON.stringify({data:Object.fromEntries(browseSections('anime').map(({key})=>[key,{media:[],pageInfo:{hasNextPage:key==='popular'}}]))}))
    });vi.stubGlobal('fetch',fetcher)
    const result=await aniShelfWindow('anime',1)
    expect(result.popular.hasMore).toBe(true);expect(result.top.hasMore).toBe(false)
    await expect(aniShelfWindow('anime',4)).rejects.toMatchObject({code:'INVALID_CURSOR'})
    expect(fetcher).toHaveBeenCalledOnce()
  })
  it('loads five shelves in one request and preserves their View all filters',async()=>{
    vi.useFakeTimers()
    const fetcher=vi.fn<typeof fetch>().mockImplementation(async(_url,options)=>{
      const body=JSON.parse(String(options?.body))
      if(body.query.includes('AlcorBrowse')){
        expect(body.variables.type).toBe('ANIME')
        expect(body.query).toContain('status_not: NOT_YET_RELEASED')
        return new Response(JSON.stringify({data:Object.fromEntries(browseSections('anime').map(({key})=>[key,{media:[{id:1,type:'ANIME',title:{english:key}},{id:2,type:'ANIME',title:{english:'Adult'},isAdult:true}]}]))}))
      }
      expect(body.variables).toMatchObject({type:'ANIME',sort:'START_DATE_DESC',status_not:'NOT_YET_RELEASED'})
      expect(body.query.match(/\$startDate_lesser: FuzzyDateInt/g)).toHaveLength(1)
      return new Response(JSON.stringify({data:{Page:{media:[],pageInfo:{hasNextPage:false,total:0,lastPage:1}}}}))
    })
    vi.stubGlobal('fetch',fetcher)
    const shelves=await aniBrowse('anime')
    expect(Object.keys(shelves)).toHaveLength(5);expect(shelves.latest).toHaveLength(1)
    expect(fetcher).toHaveBeenCalledOnce()
    const params=browseSections('anime')[0].params;params.set('year_to','2020')
    const request=aniCatalogue('/anime',params);await vi.advanceTimersByTimeAsync(2101);await request
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('keeps unapproved production provider use disabled',async()=>{
    vi.stubEnv('PROD',true)
    vi.stubEnv('VITE_ANILIST_USE_APPROVED','false')
    await expect(aniHome()).rejects.toMatchObject({code:'PROVIDER_NOT_CONFIGURED'})
  })
  it('deduplicates reads and never sends account credentials', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(new Response(JSON.stringify({ data: { result: 1 } })))
    const client = new AniListTransport(fetcher, 0)
    const results = await Promise.all([client.query('query { result }'), client.query('query { result }')])
    expect(results).toEqual([{ result: 1 }, { result: 1 }])
    expect(fetcher).toHaveBeenCalledTimes(1)
    const [, options] = fetcher.mock.calls[0]
    expect(options?.credentials).toBe('omit')
    expect(new Headers(options?.headers).has('Authorization')).toBe(false)
  })
  it('honors cooldown without sending queued requests or retry storms', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response('{}', { status: 429, headers: { 'Retry-After': '30' } }))
    const client = new AniListTransport(fetcher, 0)
    await expect(client.query('query { first }')).rejects.toMatchObject({ status: 429 })
    await expect(client.query('query { second }')).rejects.toMatchObject({ status: 429 })
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(30001)
    await expect(client.query('query { third }')).rejects.toMatchObject({ status: 429 })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('spaces distinct requests and treats GraphQL errors as failure', async () => {
    vi.useFakeTimers()
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({ data: null, errors: [{ message: 'Unavailable' }] })))
    const client = new AniListTransport(fetcher)
    await expect(client.query('query { first }')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' })
    const second = expect(client.query('query { second }')).rejects.toMatchObject({ code: 'UPSTREAM_UNAVAILABLE' })
    await vi.advanceTimersByTimeAsync(2000)
    expect(fetcher).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(101)
    await second
    expect(fetcher).toHaveBeenCalledTimes(2)
  })
  it('renders descriptions as plain text and keeps source measures distinct', () => {
    const media = fromAniList({ id: 1, type: 'ANIME', title: { english: 'Example' }, averageScore: 85, popularity: 999, description: '<b>Safe</b><script>bad()</script><br>Text', coverImage: { large: 'javascript:alert(1)' } })
    expect(media.synopsis).toBe('Safe\nText')
    expect(media.image_url).toBeNull()
    expect(media.score).toBe(8.5)
    expect(media.rating_count).toBeNull()
    expect(media.popularity).toBeNull()
  })
  it('drops abandoned searches before they consume upstream quota', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({data:{ok:true}})))
    const client = new AniListTransport(fetcher, 0)
    const abandoned = new AbortController()
    const result = expect(client.query('query { abandoned }', {}, abandoned.signal)).rejects.toMatchObject({name:'AbortError'})
    abandoned.abort()
    await result
    await expect(client.query('query { active }')).resolves.toEqual({ok:true})
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
  it('keeps a shared request alive while another consumer still needs it', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async () => new Response(JSON.stringify({data:{ok:true}})))
    const client = new AniListTransport(fetcher, 0)
    const abandoned = new AbortController()
    const first = expect(client.query('query { shared }', {}, abandoned.signal)).rejects.toMatchObject({name:'AbortError'})
    const second = client.query('query { shared }')
    abandoned.abort()
    await first
    await expect(second).resolves.toEqual({ok:true})
    expect(fetcher).toHaveBeenCalledTimes(1)
  })
})

it('includes filtered official viewing links on approved production anime details',async()=>{
  vi.stubEnv('PROD',true)
  vi.stubEnv('DEV',false)
  vi.stubEnv('VITE_ANILIST_USE_APPROVED','true')
  vi.stubEnv('VITE_PLAYBACK_ENABLED','')
  vi.resetModules()
  const {aniDetails}=await import('./anilist')
  const link={site:'Netflix',url:'https://www.netflix.com/title/123'}
  const media={id:20,type:'ANIME',title:{english:'Naruto'},status:'FINISHED',isAdult:false,
    externalLinks:[{...link,type:'STREAMING'},{...link,type:'STREAMING',url:'https://other.example/'}]}
  const fetcher=vi.fn<typeof fetch>(async()=>Response.json({data:{Media:media}}))
  vi.stubGlobal('fetch',fetcher)
  const result=await aniDetails('anime','anilist-20')
  const query=JSON.parse(String(fetcher.mock.calls[0][1]?.body)).query
  expect(query).toContain('streamingEpisodes')
  expect(query).toContain('externalLinks')
  expect(result.providerLinks).toEqual([link])
})
