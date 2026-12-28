import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {act,cleanup,renderHook,waitFor} from '@testing-library/react'
import {QueryClientProvider} from '@tanstack/react-query'
import type {ReactNode} from 'react'
import {createAppQueryClient} from '../../shared/api/query-client'
import {fromAniList} from '../../shared/api/anilist'
import {ALGORITHM_VERSION} from '../../core/recommendations/contracts'
import {loadFeed,type FeedCursor} from './feed'
import {useInfiniteRecommendationFeed} from './hooks'

vi.mock('../../shared/auth',()=>({useAuth:()=>({userId:'A'})}))
vi.mock('../../shared/api/backend',()=>({useBackend:()=>({ready:true})}))
vi.mock('./feed',()=>({loadFeed:vi.fn()}))

const seed=fromAniList({id:20832,type:'ANIME',title:{english:'Seed'}})
const item={media:fromAniList({id:1,type:'ANIME',title:{english:'Candidate'}}),origins:[],ratings:{}}
const cursor=(page:number):FeedCursor=>({algorithm:ALGORITHM_VERSION,page,offset:0,seen:[]})
let queries:ReturnType<typeof createAppQueryClient>
beforeEach(()=>{queries=createAppQueryClient();vi.mocked(loadFeed).mockReset()})
afterEach(()=>{cleanup();queries.clear()})
const wrapper=({children}:{children:ReactNode})=><QueryClientProvider client={queries}>{children}</QueryClientProvider>
const options={kind:'similar' as const,type:'anime' as const,mode:'new_to_me' as const,filters:new URLSearchParams(),seeds:[seed]}

it('continues a mounted feed after the temporary cursor store is cleared',async()=>{
  const next=cursor(2)
  vi.mocked(loadFeed).mockImplementation(async({cursor:position})=>({items:[item],hasMore:!position,next:position?null:next,limited:false}))
  const {result}=renderHook(()=>useInfiniteRecommendationFeed(options),{wrapper})
  await waitFor(()=>expect(result.current.isSuccess).toBe(true))
  queries.removeQueries({queryKey:['private','A','recommendation-cursors']})
  await act(async()=>{await result.current.fetchNextPage()})
  await waitFor(()=>expect(result.current.data?.pages).toHaveLength(2))
  expect(vi.mocked(loadFeed).mock.calls[1][0].cursor).toEqual(next)
  expect(result.current.error).toBeNull()
  expect(queries.getQueryCache().findAll({queryKey:['private','A','recommendation-cursors']})).toHaveLength(0)
})

it('rebuilds continuations sequentially from fresh pages after owned-state invalidation',async()=>{
  let revision=0
  vi.mocked(loadFeed).mockImplementation(async({cursor:position})=>({items:[item],hasMore:!position,next:position?null:cursor(revision?3:2),limited:false}))
  const {result}=renderHook(()=>useInfiniteRecommendationFeed(options),{wrapper})
  await waitFor(()=>expect(result.current.isSuccess).toBe(true))
  await act(async()=>{await result.current.fetchNextPage()})
  revision=1
  await act(async()=>{
    queries.removeQueries({queryKey:['private','A','recommendation-cursors']})
    await queries.invalidateQueries({queryKey:['private','A','recommendations']})
  })
  expect(vi.mocked(loadFeed).mock.calls.map(([request])=>request.cursor?.page)).toEqual([undefined,2,undefined,3])
  expect(result.current.data?.pageParams[1]).toEqual(cursor(3))
  expect(result.current.error).toBeNull()
})
