import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, expect, it, vi } from 'vitest'
import { BackendProvider, useBackend } from './backend'
import { api, setBackendReady, setTokenProvider } from './client'

afterEach(() => { cleanup(); setBackendReady(true); setTokenProvider(async()=>null); vi.unstubAllGlobals(); vi.useRealTimers() })
function Probe() { const {ready,phase,retry}=useBackend(); return <><p>{ready?'Personal ready':'Personal waking'}</p><p>{phase}</p><button onClick={retry}>Wake services</button></> }
it('keeps private writes off the network until dependencies become ready',async()=>{
  vi.useFakeTimers()
  let probes=0
  const fetcher=vi.fn<typeof fetch>().mockImplementation(async url=>{
    if(String(url).endsWith('/ready')) { probes++; return probes===1?new Response('{}',{status:503}):new Response('{"status":"ready"}') }
    return new Response('{"saved":true}')
  })
  vi.stubGlobal('fetch',fetcher)
  setTokenProvider(async()=>({token:'test-token',userId:'owner'}))
  render(<QueryClientProvider client={new QueryClient()}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
  await act(async()=>{await vi.advanceTimersByTimeAsync(1)})
  expect(screen.getByText('Personal waking')).toBeVisible()
  await expect(api('/me/library/example',{accountId:'owner',method:'PUT'})).rejects.toMatchObject({code:'BACKEND_WAKING'})
  expect(fetcher.mock.calls.filter(([url])=>String(url).includes('/me/'))).toHaveLength(0)
  await act(async()=>{await vi.advanceTimersByTimeAsync(12000)})
  expect(screen.getByText('Personal ready')).toBeVisible()
  // Becoming ready does not replay a rejected write; only the next explicit call saves.
  expect(fetcher.mock.calls.filter(([url])=>String(url).includes('/me/'))).toHaveLength(0)
  await expect(api('/me/library/example',{accountId:'owner',method:'PUT'})).resolves.toEqual({saved:true})
  expect(fetcher.mock.calls.filter(([url])=>String(url).includes('/me/'))).toHaveLength(1)
})

it('stops at the existing startup deadline and retries on an explicit request',async()=>{
  vi.useFakeTimers()
  const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>new Response('{}',{status:503}))
  vi.stubGlobal('fetch',fetcher)
  render(<QueryClientProvider client={new QueryClient()}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
  await act(async()=>{await vi.advanceTimersByTimeAsync(300001)})
  expect(screen.getByText('offline')).toBeVisible()
  const attempts=fetcher.mock.calls.length
  await act(async()=>{await vi.advanceTimersByTimeAsync(60000)})
  expect(fetcher).toHaveBeenCalledTimes(attempts)
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Wake services'}));await vi.advanceTimersByTimeAsync(1)})
  expect(fetcher).toHaveBeenCalledTimes(attempts+1)
  expect(screen.getByText('waking')).toBeVisible()
})

it('accepts a slow cold readiness response within the 15 second transport budget',async()=>{
  vi.useFakeTimers()
  const timeout=vi.spyOn(AbortSignal,'timeout')
  const fetcher=vi.fn<typeof fetch>().mockImplementation(async(_url,options)=>{
    await new Promise<void>(resolve=>setTimeout(resolve,9143))
    options?.signal?.throwIfAborted()
    return new Response('{"status":"ready"}')
  })
  vi.stubGlobal('fetch',fetcher)
  try{
    render(<QueryClientProvider client={new QueryClient()}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
    await act(async()=>{await vi.advanceTimersByTimeAsync(9143)})
    expect(timeout).toHaveBeenCalledWith(15000)
    expect(screen.getByText('Personal ready')).toBeVisible()
    expect(fetcher).toHaveBeenCalledOnce()
  }finally{timeout.mockRestore()}
})

it('retries at 2, 4 and 8 seconds, then backs off and refreshes private reads once',async()=>{
  vi.useFakeTimers()
  const client=new QueryClient()
  const invalidate=vi.spyOn(client,'invalidateQueries')
  const calls:number[]=[],start=Date.now()
  vi.stubGlobal('fetch',vi.fn(async()=>{
    calls.push(Date.now()-start)
    return calls.length===5?new Response('{"status":"ready"}'):new Response('{}',{status:503})
  }))
  render(<QueryClientProvider client={client}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
  await act(async()=>{await vi.advanceTimersByTimeAsync(26001)})
  expect(calls).toEqual([0,2000,6000,14000,26000])
  expect(invalidate).toHaveBeenCalledOnce()
  expect(invalidate).toHaveBeenCalledWith({queryKey:['private']})
  expect(screen.getByText('Personal ready')).toBeVisible()
})

it('coalesces duplicate private failures without restarting the active recovery probe',async()=>{
  vi.useFakeTimers()
  const fetcher=vi.fn<typeof fetch>().mockResolvedValueOnce(new Response('{"status":"ready"}'))
    .mockImplementation(async()=>new Promise(()=>{}))
  vi.stubGlobal('fetch',fetcher)
  const {unmount}=render(<QueryClientProvider client={new QueryClient()}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
  await act(async()=>{await vi.advanceTimersByTimeAsync(1)})
  expect(screen.getByText('Personal ready')).toBeVisible()
  for(let i=0;i<3;i++)await act(async()=>{window.dispatchEvent(new Event('alcor:backend-unavailable'))})
  expect(fetcher).toHaveBeenCalledTimes(2)
  const probe=fetcher.mock.calls[1][1]?.signal
  expect(probe?.aborted).toBe(false)
  unmount()
  expect(probe?.aborted).toBe(true)
})

it.each(['online','focus','visibilitychange'])('resumes one stopped cycle on %s and leaves healthy probes alone',async(event)=>{
  vi.useFakeTimers()
  let available=false
  const fetcher=vi.fn<typeof fetch>().mockImplementation(async()=>available
    ?new Response('{"status":"ready"}'):new Response('{}',{status:503}))
  vi.stubGlobal('fetch',fetcher)
  const trigger=()=> (event==='visibilitychange'?document:window).dispatchEvent(new Event(event))
  render(<QueryClientProvider client={new QueryClient()}><BackendProvider><Probe/></BackendProvider></QueryClientProvider>)
  await act(async()=>{await vi.advanceTimersByTimeAsync(1);trigger()})
  expect(fetcher).toHaveBeenCalledTimes(1)
  await act(async()=>{await vi.advanceTimersByTimeAsync(300000)})
  expect(screen.getByText('offline')).toBeVisible()
  const stopped=fetcher.mock.calls.length
  available=true
  await act(async()=>{trigger();trigger();await vi.advanceTimersByTimeAsync(1)})
  expect(screen.getByText('Personal ready')).toBeVisible()
  await act(async()=>{trigger();await vi.advanceTimersByTimeAsync(300000)})
  expect(fetcher).toHaveBeenCalledTimes(stopped+1)
})
