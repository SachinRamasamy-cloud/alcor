import {afterEach,expect,it,vi} from 'vitest'
import {act,cleanup,render,waitFor} from '@testing-library/react'
import {MemoryRouter,Route,Routes} from 'react-router-dom'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import Watch from './watch'

const state=vi.hoisted(()=>({
  api:vi.fn(),video:vi.fn(),metadataPending:false,signedIn:false,
}))
vi.mock('video.js',()=>({default:state.video}))
vi.mock('../../shared/api/client',()=>({api:state.api}))
vi.mock('../../shared/api/identity',()=>({resolveMediaId:async()=>'12345678-1234-1234-1234-123456789abc'}))
vi.mock('../../shared/auth',()=>({useAuth:()=>({userId:state.signedIn?'account':null,loading:false})}))
vi.mock('../../shared/api/backend',()=>({useBackend:()=>({ready:true})}))
vi.mock('../../shared/content',()=>({t:(key:string)=>key}))
vi.mock('../../shared/ui',()=>({Button:()=>null,Loading:()=>null,ErrorState:()=>null,Pagination:()=>null}))
vi.mock('../../shared/ui/select-menu',()=>({SelectMenu:()=>null}))
vi.mock('./provider-options',()=>({ProviderOptions:()=>null}))
vi.mock('../catalogue',()=>({
  useMedia:()=>({data:{title:'Anime',status:'FINISHED',total_units:1}}),
  useEpisodes:()=>({isPending:state.metadataPending}),
}))

const first={audio:'ja',mode:'sub',server:'first',url:'/first',type:'video/mp4'}
const second={...first,url:'/second',server:'second'}
function start(){
  vi.spyOn(window,'scrollTo').mockImplementation(()=>{})
  const events:Record<string,()=>void>={}
  const currentTime=vi.fn(()=>12)
  const player={
    one:(event:string,fn:()=>void)=>{events[event]=fn},
    on:(event:string,fn:()=>void)=>{events[event]=fn},
    off:vi.fn(),dispose:vi.fn(),isDisposed:()=>false,paused:()=>true,
    duration:()=>120,currentTime,playbackRate:()=>1,tech:()=>undefined,textTracks:()=>[],error:()=>null,
  }
  state.video.mockReturnValue(player)
  const client=new QueryClient()
  const view=()=> <QueryClientProvider client={client}><MemoryRouter initialEntries={['/anime/anilist-1/watch?episode=1']}>
    <Routes><Route path="/anime/:id/watch" element={<Watch/>}/></Routes>
  </MemoryRouter></QueryClientProvider>
  const screen=render(view())
  return {events,currentTime,refresh:()=>screen.rerender(view())}
}
afterEach(()=>{
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  state.metadataPending=state.signedIn=false
})
const inventory=[{key:'1',label:'1',kind:'regular',released_at:'2020-01-01'}]
it('overlaps resolution with episode metadata but gates the player on identity checks',async()=>{
  state.metadataPending=true
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first],subtitles:[]})
  const {refresh}=start()
  await waitFor(()=>expect(state.api).toHaveBeenCalledWith('/playback/resolve',expect.anything()))
  expect(state.video).not.toHaveBeenCalled()
  state.metadataPending=false
  refresh()
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(1))
})
it('uses one completion request for pending alternatives and fails over without restarting a healthy player',async()=>{
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:
    path.endsWith('?complete=true')?{sources:[first,second],subtitles:[]}:{sources:[first],subtitles:[],pending:true})
  const {events}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(1))
  await waitFor(()=>expect(state.api).toHaveBeenCalledWith('/playback/resolve?complete=true',expect.anything()),{timeout:3300})
  expect(state.video).toHaveBeenCalledTimes(1)
  await act(async()=>{events.error()})
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(2))
  expect(state.video.mock.calls[1][1].sources[0].src).toBe('/second')
  expect(state.api.mock.calls.filter(([url])=>url.endsWith('?complete=true'))).toHaveLength(1)
})
it('initializes before history and restores an untouched session without restarting playback',async()=>{
  state.signedIn=true
  let finish!:(rows:unknown[])=>void
  const history=new Promise(resolve=>{finish=resolve})
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:
    path.startsWith('/me/')?history:{sources:[first],subtitles:[]})
  const {events,currentTime}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(1))
  act(()=>{events.loadedmetadata()})
  finish([{episode_key:'1',reference:'anilist-1',position_seconds:42,duration_seconds:120,version:1}])
  await waitFor(()=>expect(currentTime).toHaveBeenCalledWith(42))
  expect(state.video).toHaveBeenCalledTimes(1)
})
it('protects late progress until the viewer catches up and saves the correct version',async()=>{
  state.signedIn=true
  let finish!:(rows:unknown[])=>void
  const history=new Promise(resolve=>{finish=resolve})
  state.api.mockImplementation(async(path:string,options:{method?:string})=>path.endsWith('/episodes')?inventory:
    options.method==='PUT'?{version:4}:path.startsWith('/me/')?history:{sources:[first],subtitles:[]})
  const {events,currentTime}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(1))
  const writes=()=>state.api.mock.calls.filter(([,options])=>options.method==='PUT')
  act(()=>{events.loadedmetadata();events.play();events.playing();events.pause()})
  expect(writes()).toHaveLength(0)
  finish([{episode_key:'1',reference:'anilist-1',position_seconds:42,duration_seconds:120,version:3}])
  await waitFor(()=>{
    act(()=>{events.pause()})
    expect(document.body.textContent).toContain('playback.unsaved')
  })
  expect(currentTime).not.toHaveBeenCalledWith(42)
  expect(writes()).toHaveLength(0)
  currentTime.mockReturnValue(55)
  act(()=>{events.pause()})
  await waitFor(()=>expect(writes()).toHaveLength(1))
  expect(JSON.parse(writes()[0][1].body)).toMatchObject({position_seconds:55,version:3,episode_key:'1'})
})
