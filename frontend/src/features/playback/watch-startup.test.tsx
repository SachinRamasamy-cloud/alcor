import type {ReactNode} from 'react'
import {afterEach,expect,it,vi} from 'vitest'
import {act,cleanup,fireEvent,render,waitFor} from '@testing-library/react'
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
vi.mock('../../shared/ui',()=>({Button:({children,onClick}:{children:ReactNode;onClick:()=>void})=><button onClick={onClick}>{children}</button>,Loading:()=>null,ErrorState:()=><p role="alert">failure</p>,Pagination:()=>null}))
vi.mock('../../shared/ui/select-menu',()=>({SelectMenu:()=>null}))
vi.mock('./provider-options',()=>({ProviderOptions:()=>null}))
vi.mock('../catalogue',()=>({
  useMedia:()=>({data:{title:'Anime',status:'FINISHED',total_units:1}}),
  useEpisodes:()=>state.metadataPending?{isPending:true}:{data:{data:[{...inventory[0],image_url:'/episode.png'}]}},
}))

const first={audio:'ja',mode:'sub',server:'first',url:'/first',type:'video/mp4'}
const second={...first,url:'/second',server:'second'}
function start(){
  vi.spyOn(window,'scrollTo').mockImplementation(()=>{})
  const events:Record<string,()=>void>={}
  const currentTime=vi.fn(()=>12)
  const player={
    play:()=>Promise.reject(new DOMException("User gesture required","NotAllowedError")),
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
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  state.metadataPending=state.signedIn=false
})
const inventory=[{key:'1',label:'1',kind:'regular',released_at:'2020-01-01'}]
it('starts a verified inventory entry before optional metadata and ignores late poster changes',async()=>{
  state.metadataPending=true
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first],subtitles:[]})
  const {refresh}=start()
  await waitFor(()=>expect(state.api).toHaveBeenCalledWith('/playback/resolve',expect.anything()))
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(1))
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

it('does not start an unreleased inventory entry when metadata is pending',async()=>{
  state.metadataPending=true
  state.api.mockResolvedValue([{...inventory[0],released_at:'2999-01-01'}])
  start()
  await waitFor(()=>expect(document.querySelector('[role=alert]')).not.toBeNull())
  expect(state.video).not.toHaveBeenCalled()
  expect(state.api.mock.calls.some(([path])=>path.includes('/resolve'))).toBe(false)
})

it('tries each distinct compatible URL once, including a fourth mirror',async()=>{
  const sources=[first,{...first,server:'mirror'},second,{...first,url:'/third'},{...first,url:'/fourth'}]
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources,subtitles:[]})
  const {events}=start()
  for(const [index,url] of ['/first','/second','/third','/fourth'].entries()){
    await waitFor(()=>expect(state.video.mock.calls[index]?.[1].sources[0].src).toBe(url))
    await act(async()=>{events.error()})
  }
  expect(state.video).toHaveBeenCalledTimes(4)
  expect(document.body.textContent).toContain('playback.failed')
})

it('never silently changes a manually selected server',async()=>{
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first,second],subtitles:[]})
  const {events}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledOnce())
  fireEvent.click(document.querySelector('.watch-overlay-trigger')!)
  fireEvent.click(document.querySelectorAll('.watch-server-list button')[1])
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(2))
  await act(async()=>{events.error()})
  expect(state.video).toHaveBeenCalledTimes(2)
  expect(document.body.textContent).toContain('playback.failed')
})

it('aborts a stalled resolver after the startup deadline',async()=>{
  vi.stubEnv('VITE_PLAYBACK_STARTUP_MS','500')
  let resolution:AbortSignal|undefined
  state.api.mockImplementation(async(path:string,options:{signal:AbortSignal})=>{
    if(path.endsWith('/episodes'))return inventory
    resolution=options.signal
    return new Promise(()=>{})
  })
  start()
  await waitFor(()=>expect(resolution?.aborted).toBe(true),{timeout:2000})
  expect(document.querySelector('[role=alert]')).not.toBeNull()
  expect(state.video).not.toHaveBeenCalled()
})

it('keeps metadata-only playback ready for a user choosing when to play',async()=>{
  vi.stubEnv('VITE_PLAYBACK_STARTUP_MS','500')
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first],subtitles:[]})
  const {events}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledOnce())
  act(()=>{events.loadedmetadata()})
  await act(async()=>{await new Promise(done=>setTimeout(done,550))})
  expect(document.querySelector('[role=alert]')).toBeNull()
  act(()=>{events.play()})
  await waitFor(()=>expect(document.querySelector('[role=alert]')).not.toBeNull(),{timeout:2000})
})

it('issues a fresh source lookup on explicit retry and never loops on failed completion',async()=>{
  let resolves=0
  state.api.mockImplementation(async(path:string)=>{
    if(path.endsWith('/episodes'))return inventory
    if(path.endsWith('?complete=true'))throw Error('Unavailable')
    return {sources:[++resolves===1?first:second],subtitles:[],pending:resolves===1}
  })
  const {events}=start()
  await waitFor(()=>expect(state.api).toHaveBeenCalledWith('/playback/resolve?complete=true',expect.anything()))
  await act(async()=>{await events.error()})
  expect(state.api.mock.calls.filter(([url])=>url.endsWith('?complete=true'))).toHaveLength(1)
  fireEvent.click(document.querySelector('.watch-recovery button')!)
  await waitFor(()=>expect(state.video.mock.calls[1]?.[1].sources[0].src).toBe('/second'))
  expect(resolves).toBe(2)
})
it('plays an exact entry from the partial inventory while other providers are pending',async()=>{
  state.api.mockImplementation(async(path:string,options:{onHeaders?:(headers:Headers)=>void})=>{
    if(path.endsWith('/episodes')){
      options.onHeaders?.(new Headers({'X-Alcor-Pending':'1'}))
      return inventory
    }
    if(path.endsWith('/episodes?complete=true'))return new Promise(()=>{})
    return {sources:[first],subtitles:[]}
  })
  start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledOnce())
  expect(state.api.mock.calls.filter(([url])=>url.endsWith('/episodes?complete=true'))).toHaveLength(1)
})

it('recovers on a silent stall once and cancels the next timer on playback',async()=>{
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first,second],subtitles:[]})
  const timers=vi.spyOn(window,'setTimeout')
  const cleared=vi.spyOn(window,'clearTimeout')
  const {events}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledOnce())
  const firstTimer=timers.mock.calls.find(([,ms])=>ms===8000)![0] as ()=>void
  await act(async()=>{firstTimer();events.error()})
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(2))
  expect(state.video.mock.calls[1][1].sources[0].src).toBe('/second')
  const index=timers.mock.calls.map(([,ms])=>ms).lastIndexOf(8000)
  act(()=>events.playing())
  expect(cleared).toHaveBeenCalledWith(timers.mock.results[index].value)
})

it('waits for a gesture when the browser refuses auto-resume on a mirror',async()=>{
  vi.stubEnv('VITE_PLAYBACK_STARTUP_MS','500')
  state.api.mockImplementation(async(path:string)=>path.endsWith('/episodes')?inventory:{sources:[first,second],subtitles:[]})
  const {events}=start()
  await waitFor(()=>expect(state.video).toHaveBeenCalledOnce())
  await act(async()=>{events.play();events.error()})
  await waitFor(()=>expect(state.video).toHaveBeenCalledTimes(2))
  await act(async()=>{events.loadedmetadata()})
  await act(async()=>{await new Promise(done=>setTimeout(done,550))})
  expect(document.querySelector('[role=alert]')).toBeNull()
  expect(state.video).toHaveBeenCalledTimes(2)
})

it('waits for consent and accepts progress only from the active player',async()=>{
  state.signedIn=true
  state.api.mockImplementation(async(path:string,opts:{method?:string})=>path.endsWith('/episodes')?inventory:
    path==='/playback/resolve'?{embed:'megaplay',mal_id:1}:opts.method==='PUT'?{version:1}:[])
  start()
  await waitFor(()=>expect(document.body.textContent).toContain('Load MegaPlay'))
  expect(document.querySelector('iframe')).toBeNull()
  fireEvent.click([...document.querySelectorAll('button')].find(b=>b.textContent==='Load MegaPlay')!)
  await waitFor(()=>expect(document.querySelector('iframe')).toBeTruthy())
  const frame=document.querySelector('iframe')!
  expect(frame.src).toBe('https://megaplay.buzz/stream/ani/1/1/sub')
  expect(frame.getAttribute('referrerpolicy')).toBe('strict-origin')
  expect(state.video).not.toHaveBeenCalled()
  const send=(origin:string,source:Window|null,data:unknown)=>fireEvent(window,new MessageEvent('message',{origin,source,data}))
  const origin='https://megaplay.buzz'
  const tick={event:'time',time:30,duration:120}
  const writes=()=>state.api.mock.calls.filter(([,opts])=>opts.method==='PUT')
  send(origin+'.example',frame.contentWindow,tick)
  send(origin,window,tick)
  send(origin,frame.contentWindow,{...tick,time:150})
  expect(writes()).toHaveLength(0)
  send(origin,frame.contentWindow,JSON.stringify(tick))
  await waitFor(()=>expect(writes()).toHaveLength(1))
  expect(JSON.parse(writes()[0][1].body)).toMatchObject({position_seconds:30,version:0,episode_key:'1'})
  const previous=frame.contentWindow
  fireEvent.click([...document.querySelectorAll('button')].find(b=>b.textContent==='DUB')!)
  expect(document.querySelector('iframe')!.src).toMatch(/\/1\/dub$/)
  send(origin,previous,{event:'error'})
  expect(document.querySelector('[role="alert"]')).toBeNull()
  send(origin,document.querySelector('iframe')!.contentWindow,{event:'error'})
  expect(document.querySelector('[role="alert"]')).toBeTruthy()
})

it('serializes watching logs and completion against the existing private version',async()=>{
  state.signedIn=true
  state.api.mockImplementation(async(path:string,opts:{method?:string;body?:string})=>path.endsWith('/episodes')?inventory:
    path==='/playback/resolve'?{embed:'megaplay',mal_id:null}:opts.method==='PUT'?{version:JSON.parse(opts.body!).version+1}:
      [{reference:'anilist-1',episode_key:'1',position_seconds:20,duration_seconds:100,version:3,audio_language:'en'}])
  start()
  await waitFor(()=>expect(document.body.textContent).toContain('Load MegaPlay'))
  fireEvent.click([...document.querySelectorAll('button')].find(b=>b.textContent==='Load MegaPlay')!)
  const frame=document.querySelector('iframe')!
  expect(frame.src).toMatch(/\/dub$/)
  const send=(data:unknown)=>fireEvent(window,new MessageEvent('message',{origin:'https://megaplay.buzz',source:frame.contentWindow,data}))
  const writes=()=>state.api.mock.calls.filter(([,opts])=>opts.method==='PUT').map(([,opts])=>JSON.parse(opts.body))
  send({type:'watching-log',currentTime:2,duration:100})
  send({type:'watching-log',currentTime:31,duration:100})
  send({event:'complete',channel:'megacloud'})
  send({event:'complete',channel:'megacloud'})
  await waitFor(()=>expect(writes()).toHaveLength(2))
  expect(writes()).toMatchObject([{version:3,position_seconds:31,audio_language:'en'},{version:4,position_seconds:100}])
})
