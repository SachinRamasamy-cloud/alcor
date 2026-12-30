import {afterEach,expect,it,vi} from 'vitest'
import {act,cleanup,fireEvent,render,screen} from '@testing-library/react'
import {MemoryRouter} from 'react-router-dom'
import {MotionConfig} from 'motion/react'
import {fromAniList} from '../shared/api/anilist'
import {HomeHero} from './home-hero'
vi.mock('../features/library',()=>({SaveButton:()=>null}))
vi.mock('../features/preferences',()=>({SpoilerText:({children}:{children:React.ReactNode})=>children}))
afterEach(()=>{cleanup();vi.useRealTimers()})
const items=[1,2,3].map(id=>fromAniList({id,type:'ANIME',title:{english:'Story '+id},description:'Synopsis',status:id===1?'NOT_YET_RELEASED':'FINISHED',coverImage:{large:'https://s4.anilist.co/test.jpg'},bannerImage:'https://s4.anilist.co/banner.jpg'}))
it('omits ineligible features and never starts automatic movement under reduced motion',()=>{
  vi.useFakeTimers()
  const view=render(<MemoryRouter><HomeHero items={items.slice(0,1)}/></MemoryRouter>)
  expect(screen.queryByRole('heading')).toBeNull()
  view.rerender(<MemoryRouter><MotionConfig reducedMotion="always"><HomeHero items={items}/></MotionConfig></MemoryRouter>)
  act(()=>vi.advanceTimersByTime(60000))
  expect(screen.getByRole('link',{name:'View details'})).toHaveAttribute('href','/anime/anilist-2')
  fireEvent.error(view.container.querySelector('img')!)
  expect(view.container.querySelector('img')).toHaveAttribute('src',items[1].image_url)
  fireEvent.click(screen.getByRole('button',{name:'Previous featured anime'}))
  expect(screen.getByRole('heading')).toHaveTextContent('Story 3')
})
it('pauses rotation until explicitly resumed',()=>{
  vi.useFakeTimers()
  render(<MemoryRouter><MotionConfig reducedMotion="never"><HomeHero items={items}/></MotionConfig></MemoryRouter>)
  fireEvent.click(screen.getByRole('button',{name:'Pause slideshow'}))
  act(()=>vi.advanceTimersByTime(30000))
  expect(screen.getByRole('heading')).toHaveTextContent('Story 2')
  fireEvent.click(screen.getByRole('button',{name:'Resume slideshow'}))
  act(()=>vi.advanceTimersByTime(8000))
  expect(screen.getByRole('heading')).toHaveTextContent('Story 3')
})
