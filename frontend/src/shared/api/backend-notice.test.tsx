import {expect,it,vi} from 'vitest'
import {fireEvent,render,screen} from '@testing-library/react'
import {BackendNotice} from './backend'
import {BackendContext,type BackendState} from './backend-state'

vi.mock('../auth',()=>({useAuth:()=>({userId:'signed-in'})}))

it('keeps startup silent and offers retry only when offline',()=>{
  const retry=vi.fn()
  const notice=(phase:BackendState['phase'])=><BackendContext.Provider value={{phase,ready:phase==='ready',retry}}><BackendNotice/></BackendContext.Provider>
  const view=render(notice('waking'))
  expect(view.container).toBeEmptyDOMElement()
  view.rerender(notice('offline'))
  fireEvent.click(screen.getByRole('button',{name:'Retry'}))
  expect(retry).toHaveBeenCalledOnce()
  view.rerender(notice('ready'))
  expect(view.container).toBeEmptyDOMElement()
})
