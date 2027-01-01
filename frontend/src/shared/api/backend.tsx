import { useCallback, useEffect, useState, type ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { setBackendReady } from './client'
import { t } from '../content'
import { Button } from '../ui'
import { useAuth } from '../auth'
import { BackendContext, useBackend, type BackendState } from './backend-state'
export { useBackend } from './backend-state'

export function BackendProvider({ children }: { children: ReactNode }) {
  const [phase, setPhase] = useState<BackendState['phase']>('waking')
  const [checking,setChecking]=useState(true)
  const [attempt, setAttempt] = useState(0)
  const queries = useQueryClient()
  useEffect(() => {
    let ready = false, failures = 0, timer: ReturnType<typeof setTimeout>
    const controller = new AbortController()
    const delays = [2000, 4000, 8000]
    // Retain a hard five-minute cap, including any in-flight request.
    const deadline = setTimeout(() => {
      clearTimeout(timer)
      controller.abort()
      setPhase('offline')
    }, 300000)
    setBackendReady(false)
    async function check() {
      try {
        // A development remount can cancel this probe before dispatch.
        await Promise.resolve()
        if (controller.signal.aborted) return
        const response = await fetch(`${import.meta.env.VITE_API_BASE_URL ?? ''}/api/v1/ready`, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]), credentials: 'omit', cache: 'no-store',
        })
        const body = response.ok ? await response.json() : null
        if (body?.status !== 'ready') throw new Error('not ready')
        if (controller.signal.aborted) return
        clearTimeout(deadline)
        ready = true
        setChecking(false); setBackendReady(true); setPhase('ready')
        void queries.invalidateQueries({ queryKey: ['private'] })
      } catch {
        if (controller.signal.aborted) return
        setChecking(false)
        timer = setTimeout(() => { void check() }, delays[failures++] ?? 12000)
      }
    }
    void check()
    const lost = () => {
      // Several private reads may fail together. Keep one recovery cycle.
      if (!ready) return
      ready = false
      setBackendReady(false); setPhase('waking'); setAttempt(value => value + 1)
    }
    window.addEventListener('alcor:backend-unavailable', lost)
    return () => { controller.abort(); clearTimeout(deadline); clearTimeout(timer); window.removeEventListener('alcor:backend-unavailable', lost) }
  }, [attempt, queries])
  const retry = useCallback(() => { setPhase('waking'); setAttempt(value => value + 1) }, [])
  useEffect(() => {
    if (phase !== 'offline') return
    // No polling after the deadline. A return to this tab or a restored
    // connection can start one new bounded cycle without reloading the app.
    let resumed = false
    function resume() {
      if (resumed) return
      resumed = true
      retry()
    }
    function visible() {
      if (document.visibilityState === 'visible') resume()
    }
    window.addEventListener('online', resume)
    window.addEventListener('focus', resume)
    document.addEventListener('visibilitychange', visible)
    return () => {
      window.removeEventListener('online', resume)
      window.removeEventListener('focus', resume)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [phase, retry])
  return <BackendContext.Provider value={{ ready: phase === 'ready', phase, checking, retry }}>{children}</BackendContext.Provider>
}

export function BackendNotice() {
  const { phase, retry } = useBackend()
  const {userId}=useAuth()
  if (phase !== 'offline' || !userId) return null
  return <div className="backend-notice"><div className="shell backend-notice-inner">
    <p role="status">{t('backend.offline')}</p>
    <Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>
  </div></div>
}
