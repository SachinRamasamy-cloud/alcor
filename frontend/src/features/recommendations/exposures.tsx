import {useEffect, useRef} from 'react'
import {useQuery} from '@tanstack/react-query'
import {ExposureVisibilityGate} from '../../core/recommendations/exposure'
import type {FeedKind} from '../../core/recommendations/contracts'
import {api, type Media} from '../../shared/api/client'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'
import {queueExposure} from './exposure-client'

type Policy = {enabled: boolean; day_policy: 'utc' | null; visible_ratio: number; dwell_ms: number; retention_days: number}
export function RecommendationExposure({media, kind, context}: {media: Media; kind: FeedKind; context: string}) {
  const marker = useRef<HTMLSpanElement>(null), {userId} = useAuth(), {ready} = useBackend()
  const externalId = media.source_ids?.anilist, mediaType = media.media_type
  const policy = useQuery({queryKey: ['private', userId, 'recommendation-exposure-policy'], enabled: Boolean(userId && ready && context),
    queryFn: ({signal}) => api<Policy>('/me/recommendation-exposure-policy', {accountId: userId!, signal}), staleTime: 300000, retry: false})
  const enabled = policy.data?.enabled === true && policy.data.day_policy === 'utc'
    && policy.data.visible_ratio === 0.5 && policy.data.dwell_ms === 1000 && policy.data.retention_days === 90
  useEffect(() => {
    const card = marker.current?.closest('[data-media-source]')
    if (!enabled || !ready || !userId || !externalId || !context || !card
      || typeof IntersectionObserver === 'undefined' || !globalThis.crypto?.subtle) return
    let active = true, ratio = 0, timer: ReturnType<typeof setTimeout> | undefined
    let day = new Date().toISOString().slice(0, 10)
    const gate = new ExposureVisibilityGate()
    const digest = crypto.subtle.digest('SHA-256', new TextEncoder().encode(context))
      .then(bytes => [...new Uint8Array(bytes)].map(value => value.toString(16).padStart(2, '0')).join(''))
    const clearTimer = () => {if (timer !== undefined) clearTimeout(timer); timer = undefined}
    const check = () => {
      clearTimer()
      if (!active || !card.isConnected) return
      const currentDay = new Date().toISOString().slice(0, 10)
      if (currentDay !== day) {gate.reset(); day = currentDay}
      const now = performance.now()
      if (gate.sample(ratio, document.visibilityState === 'visible', now)) {
        const observedAt = new Date().toISOString()
        void digest.then(contextHash => {
          if (active) queueExposure(userId, {event_id: crypto.randomUUID(), namespace: 'anilist', media_type: mediaType,
            external_id: externalId, kind, context_hash: contextHash, observed_at: observedAt})
        }).catch(() => {})
      }
      const remaining = gate.remaining(now)
      if (remaining !== null) timer = setTimeout(check, Math.max(1, remaining))
    }
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) if (entry.target === card) ratio = entry.isIntersecting ? entry.intersectionRatio : 0
      check()
    }, {threshold: [0, 0.5, 1]})
    const visibilityChanged = () => {
      ratio = 0; clearTimer(); gate.sample(0, false, performance.now())
      // Require a fresh intersection after a tab resumes, not a stale ratio.
      observer.unobserve(card); observer.observe(card)
    }
    observer.observe(card)
    document.addEventListener('visibilitychange', visibilityChanged)
    return () => {active = false; clearTimer(); observer.disconnect(); document.removeEventListener('visibilitychange', visibilityChanged)}
  }, [enabled, ready, userId, externalId, mediaType, kind, context])
  return <span ref={marker} hidden aria-hidden="true"/>
}
