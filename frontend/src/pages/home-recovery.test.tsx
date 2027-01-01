import {afterEach,beforeEach,expect,it,vi} from 'vitest'
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react'
import {QueryClient,QueryClientProvider} from '@tanstack/react-query'
import {MemoryRouter} from 'react-router-dom'
import {HomePage} from './public'
import {fromAniList} from '../shared/api/anilist'
import {setTokenProvider,type Media} from '../shared/api/client'
import {candidateResponse} from '../features/recommendations/candidate-fixture'

const account=vi.hoisted(()=>({userId:'a' as string|null,phase:'waking',retry:vi.fn()}))
vi.mock('../shared/auth',()=>({useAuth:()=>({userId:account.userId})}))
vi.mock('../shared/api/backend',()=>({useBackend:()=>({phase:account.phase,ready:account.phase==='ready',retry:account.retry})}))
vi.mock('../features/preferences',()=>({usePreferences:()=>({data:undefined})}))
vi.mock('../widgets/continue',()=>({ContinueSections:()=>null}))
vi.mock('../widgets/home-hero',()=>({HomeHero:({items}:{items:Media[]})=><h1>{items[0]?.title}</h1>}))
vi.mock('../features/recommendations/views',()=>({HomePersonalShelves:()=>null}))
vi.mock('../entities/media',()=>({MediaGrid:({items}:{items:Media[]})=><>{items.map(item=><span key={item.id}>{item.title}</span>)}</>}))
vi.mock('../features/catalogue/shelf',()=>({BrowseShelf:({title}:{title:string})=><h2>{title}</h2>}))
const titles=[1,2].map(id=>fromAniList({id,type:'ANIME',title:{english:'Title '+id},status:'FINISHED'}))
const notice=/Personal filtering is temporarily unavailable/
function mount(partial=true){
  const queries=new QueryClient({defaultOptions:{queries:{retry:false}}})
  queries.setQueryData(['public','anilist','home'],{anime:titles,manga:[],genres:[],is_partial:partial})
  for(const [kind,keys] of Object.entries({'home-discovery':['trending','airing','upcoming'],'home-highlights':['newMovies','topAnime']})){
    queries.setQueryData(['public','anilist','shelf-window',kind,1],Object.fromEntries(keys.map(key=>[key,{items:titles,hasMore:false}])))
  }
  const tree=()=> <QueryClientProvider client={queries}><MemoryRouter><HomePage/></MemoryRouter></QueryClientProvider>
  const view=render(tree())
  return ()=>view.rerender(tree())
}
beforeEach(()=>{
  account.phase='waking';account.userId='a';account.retry.mockReset()
  setTokenProvider(async()=>({token:'test-only',userId:account.userId!}))
})
afterEach(()=>{cleanup();vi.unstubAllGlobals();setTokenProvider(async()=>null)})
it('keeps the hero, consolidates retries, and defers to the layout offline notice',()=>{
  const fetcher=vi.fn();vi.stubGlobal('fetch',fetcher)
  const refresh=mount()
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
  expect(screen.getAllByText(notice)).toHaveLength(1)
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  expect(account.retry).toHaveBeenCalledOnce()
  expect(fetcher).not.toHaveBeenCalled()
  account.phase='offline';refresh()
  expect(screen.queryByText(notice)).toBeNull()
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
})
it('recovers in place and retains verified exclusions only for the current user',async()=>{
  let resolve!:(result:Response)=>void
  const fetcher=vi.fn<typeof fetch>(()=>new Promise(done=>{resolve=done}))
  vi.stubGlobal('fetch',fetcher)
  const refresh=mount(false)
  account.phase='ready';refresh()
  await waitFor(()=>expect(fetcher).toHaveBeenCalledOnce())
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
  resolve(candidateResponse(fetcher.mock.calls[0][1],[1]))
  await screen.findByRole('heading',{name:'Title 2'})
  expect(screen.queryByText(notice)).toBeNull()
  account.phase='waking';refresh()
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 2')
  expect(screen.queryByText('Title 1')).toBeNull()
  account.userId='b';refresh()
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
  account.userId=null;refresh()
  expect(screen.queryByText(notice)).toBeNull()
})
it('shows general titles if the history lookup fails and retries the affected read',async()=>{
  account.phase='ready'
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('{}',{status:503}))
    .mockImplementation(async(_,options)=>candidateResponse(options,[1]))
  vi.stubGlobal('fetch',fetcher)
  mount(false)
  await screen.findByText(notice)
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  await screen.findByRole('heading',{name:'Title 2'})
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('keeps independent shelves mounted while all popular anime await replacement',async()=>{
  let requested=false
  vi.stubGlobal('fetch',vi.fn<typeof fetch>(async(url,options)=>{
    if(String(url).includes('graphql.anilist.co')){
      requested=true
      return new Promise<Response>(()=>{})
    }
    return candidateResponse(options,[1,2])
  }))
  const refresh=mount()
  expect(screen.getByText('Trending now')).toBeVisible()
  account.phase='ready';refresh()
  await waitFor(()=>expect(requested).toBe(true))
  expect(screen.getByText('Trending now')).toBeVisible()
  expect(screen.getByText('Popular anime')).toBeVisible()
  expect(screen.queryByText('Title 1')).toBeNull()
})

it('keeps public cards during sign-in without reporting a failed initial check',async()=>{
  vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(()=>{})))
  account.userId=null
  const refresh=mount(false)
  account.userId='a';account.phase='ready';refresh()
  expect(screen.getByRole('heading',{level:1})).toHaveTextContent('Title 1')
  expect(screen.queryByText(notice)).toBeNull()
  expect(screen.getByText(/Checking your history/)).toBeVisible()
})

it('starts independent shelves before the initial popular history read completes',async()=>{
  account.phase='ready'
  vi.stubGlobal('fetch',vi.fn(()=>new Promise<Response>(()=>{})))
  mount()
  expect(screen.getByText('Trending now')).toBeVisible()
  expect(screen.queryByText('Title 1')).toBeNull()
})
