import {afterEach,expect,it,vi} from 'vitest'
import {api,setTokenProvider} from './client'

afterEach(()=>{vi.unstubAllGlobals();setTokenProvider(async()=>null)})
it('drops a superseded playback lookup and sends the surviving request without an account',async()=>{
  const token=vi.fn(async()=>({token:'test',userId:'one'}))
  setTokenProvider(token)
  const fetcher=vi.fn<typeof fetch>().mockResolvedValue(new Response('[]',{headers:{'X-Alcor-Pending':'1'}}))
  vi.stubGlobal('fetch',fetcher)
  const controller=new AbortController()
  const stale=api('/playback/resolve',{method:'POST',signal:controller.signal})
  controller.abort()
  await expect(stale).rejects.toMatchObject({name:'AbortError'})
  const onHeaders=vi.fn()
  await api('/playback/media/anilist-20/episodes',{onHeaders})
  expect(fetcher).toHaveBeenCalledOnce()
  expect(onHeaders.mock.calls[0][0].get('X-Alcor-Pending')).toBe('1')
  expect(token).not.toHaveBeenCalled()
})
