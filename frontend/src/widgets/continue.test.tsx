import {act,cleanup,render,screen} from '@testing-library/react'
import {afterEach,expect,it,vi} from 'vitest'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter} from 'react-router-dom'
import {ContinueSections} from './continue'

const reads=vi.hoisted(()=>({media:vi.fn(),episodes:vi.fn()}))
vi.mock('../features/catalogue',()=>({useMedia:reads.media,useEpisodes:reads.episodes}))
vi.mock('../features/playback/library',()=>({useRecent:()=>({data:[1,2].map(id=>({
  reference:'anilist-'+id,media_id:String(id),episode_key:'1',title:'Story '+id,position_seconds:8,duration_seconds:20
}))}),watchPath:()=>'/watch',resumeText:()=>'0:08'}))
vi.mock('../shared/auth',()=>({useAuth:()=>({userId:'a'})}))
vi.mock('../shared/api/client',()=>({api:async()=>[]}))
afterEach(()=>{cleanup();vi.unstubAllGlobals()})

it('shows resume links immediately but only enriches nearby cards',()=>{
  const callbacks:IntersectionObserverCallback[]=[]
  vi.stubGlobal('IntersectionObserver',class {
    constructor(cb:IntersectionObserverCallback){callbacks.push(cb)}
    observe(){}
    disconnect(){}
  })
  reads.media.mockImplementation((_:string,id:string,enabled:boolean)=>({data:enabled?{id}:null}))
  reads.episodes.mockReturnValue({})
  render(<QueryClientProvider client={new QueryClient()}><MemoryRouter><ContinueSections/></MemoryRouter></QueryClientProvider>)
  expect(screen.getAllByRole('link')).toHaveLength(2)
  expect(reads.media).toHaveBeenCalledWith('anime','anilist-2',false)
  act(()=>callbacks[0]([{isIntersecting:true} as IntersectionObserverEntry],{} as IntersectionObserver))
  expect(reads.episodes).toHaveBeenCalledWith('anilist-1',true)
  expect(reads.episodes).not.toHaveBeenCalledWith('anilist-2',true)
})
