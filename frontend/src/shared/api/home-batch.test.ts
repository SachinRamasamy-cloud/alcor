import {afterEach,expect,it,vi} from 'vitest'
import {QueryClient} from '@tanstack/react-query'
import {loadHomeBatch} from './home-batch'

afterEach(()=>{vi.unstubAllGlobals();vi.unstubAllEnvs()})
const page={media:[{id:20,type:'ANIME',isAdult:false,title:{english:'Naruto'}}],pageInfo:{hasNextPage:true}}
const data={anime:page,manga:{media:[]},genres:['Action','Hentai'],newMovies:page,
  topAnime:page,trending:page,upcoming:page,airing:page}

it('seeds both public windows with one credential-free read',async()=>{
  const send=vi.fn<typeof fetch>(async()=>Response.json({data}))
  vi.stubGlobal('fetch',send)
  const client=new QueryClient()
  const home=await loadHomeBatch(client,true,new AbortController().signal)
  expect(home.genres).toEqual(['Action'])
  expect(send).toHaveBeenCalledOnce()
  expect(send.mock.calls[0][1]?.credentials).toBe('omit')
  for(const key of ['home-discovery','home-highlights']){
    expect(client.getQueryData(['public','anilist','shelf-window',key,1])).toBeDefined()
  }
})
it('uses the optional shared cache without asking for member rows as a guest',async()=>{
  vi.stubEnv('VITE_SHARED_HOME_CACHE','true')
  const send=vi.fn<typeof fetch>(async()=>Response.json(data))
  vi.stubGlobal('fetch',send)
  const client=new QueryClient()
  const home=await loadHomeBatch(client,false,new AbortController().signal)
  expect(home.anime[0].title).toBe('Naruto')
  expect(send).toHaveBeenCalledWith('/api/v1/public/home-batch?expanded=false',expect.objectContaining({credentials:'omit'}))
  expect(client.getQueryData(['public','anilist','shelf-window','home-discovery',1])).toBeUndefined()
})
it('keeps browser discovery working on cache outage',async()=>{
  vi.stubEnv('VITE_SHARED_HOME_CACHE','true')
  const send=vi.fn<typeof fetch>(async()=>Response.json({data})).mockResolvedValueOnce(new Response(null,{status:503}))
  vi.stubGlobal('fetch',send)
  const home=await loadHomeBatch(new QueryClient(),false,new AbortController().signal)
  expect(home.anime[0].title).toBe('Naruto')
  expect(send).toHaveBeenCalledTimes(2)
})

it('includes spare popular anime in the first request for account filtering',async()=>{
  const send=vi.fn<typeof fetch>(async()=>Response.json({data}))
  vi.stubGlobal('fetch',send)
  await loadHomeBatch(new QueryClient(),true,new AbortController().signal)
  expect(JSON.parse(String(send.mock.calls[0][1]?.body)).query).toContain('anime: Page(perPage: 24)')
  expect(send).toHaveBeenCalledOnce()
})
