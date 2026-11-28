import {api} from '../../shared/api/client'
import type {FeedKind, MediaType} from '../../core/recommendations/contracts'

export type ExposureEvent = {
  event_id: string; namespace: 'anilist'; media_type: MediaType; external_id: string
  kind: FeedKind; context_hash: string; observed_at: string
}
type Pending = {events: ExposureEvent[]; timer: ReturnType<typeof setTimeout>}
const pending = new Map<string, Pending>()
const seen = new Map<string, true>()
const flights = new Set<AbortController>()
let listening = false

export function clearExposureQueue(): void {
  for (const value of pending.values()) clearTimeout(value.timer)
  pending.clear(); seen.clear()
  for (const controller of flights) controller.abort()
  flights.clear()
}

export async function flushExposureQueue(owner: string): Promise<void> {
  const batch = pending.get(owner)
  if (!batch) return
  clearTimeout(batch.timer); pending.delete(owner)
  const controller = new AbortController()
  flights.add(controller)
  try {
    await api('/me/recommendation-exposures', {accountId: owner, method: 'POST', signal: controller.signal,
      body: JSON.stringify({events: batch.events})})
  } catch {
    // Best-effort telemetry: no disk queue, success UI, readiness replay or
    // automatic mutation retry. Server keys make an explicit retry idempotent.
  } finally { flights.delete(controller) }
}

export function queueExposure(owner: string, event: ExposureEvent): void {
  if (!listening && typeof window !== 'undefined') {
    window.addEventListener('alcor:account-changed', clearExposureQueue)
    listening = true
  }
  const key = JSON.stringify([owner, event.namespace, event.media_type, event.external_id, event.kind, event.context_hash, event.observed_at.slice(0, 10)])
  if (seen.has(key)) return
  if (seen.size >= 4096) seen.delete(seen.keys().next().value!)
  seen.set(key, true)
  const current = pending.get(owner)
  if (current) {
    current.events.push(event)
    if (current.events.length === 100) void flushExposureQueue(owner)
  } else {
    pending.set(owner, {events: [event], timer: setTimeout(() => {void flushExposureQueue(owner)}, 200)})
  }
}
