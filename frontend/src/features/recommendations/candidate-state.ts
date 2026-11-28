import {api, ApiError, type Media} from '../../shared/api/client'
import {providerKey, sourceKey} from '../../core/recommendations/identity'
import type {AuthoritativeState, DiscoveryMode, FeedKind} from '../../core/recommendations/contracts'

/** Additive API read model; OpenAPI is the server contract. No personal writes here. */
export type CandidateState = AuthoritativeState & {
  namespace: 'anilist'; media_type: 'anime' | 'manga'; external_id: string
  resolution: 'known' | 'unrecorded'; personal_history: 'recorded' | 'unrecorded'
  library_status: 'planned' | 'in_progress' | 'completed' | 'on_hold' | 'dropped' | 'not_interested' | null
  ever_completed: boolean | null; library_version: number | null; removed: boolean
  dismissed: boolean; feedback_version: number; feedback_updated_at: string | null
  feedback_context: FeedKind | 'management' | null; reasons: string[]
}
export type CandidateStateResponse = {items: CandidateState[]; preferences_version: number; include_planned: boolean}
export const candidateStateEnabled = () => import.meta.env.VITE_CANDIDATE_STATE_ENABLED !== 'false'

export function candidateReferences(items: readonly Media[]) {
  const unique = new Map<string, {namespace: 'anilist'; media_type: 'anime' | 'manga'; external_id: string; mal_id: string | null}>()
  for (const media of items) {
    const key = providerKey(media), id = key.split(':')[2], mal = media.source_ids?.mal ?? null
    if (mal) sourceKey('mal', media.media_type, mal)
    const previous = unique.get(key)
    if (previous?.mal_id && mal && previous.mal_id !== mal) throw new ApiError(409, 'IDENTITY_CONFLICT')
    unique.set(key, {namespace: 'anilist', media_type: media.media_type, external_id: id, mal_id: mal ?? previous?.mal_id ?? null})
  }
  return [...unique.values()]
}

export function validateCandidateState(value: CandidateStateResponse, references: ReturnType<typeof candidateReferences>) {
  const expected = new Set(references.map(ref => sourceKey(ref.namespace, ref.media_type, ref.external_id)))
  const statuses = ['planned', 'in_progress', 'completed', 'on_hold', 'dropped', 'not_interested']
  const reasons = ['EVER_COMPLETED', 'IN_PROGRESS', 'COMPLETED', 'ON_HOLD', 'DROPPED', 'NOT_INTERESTED', 'PLANNED_EXCLUDED', 'RECOMMENDATION_DISMISSED']
  try {
    if (!value || !Array.isArray(value.items) || value.items.length !== expected.size
      || !Number.isSafeInteger(value.preferences_version) || value.preferences_version < 0 || typeof value.include_planned !== 'boolean') {
      throw new Error('Invalid candidate-state envelope')
    }
    for (const item of value.items) {
      if (!item || !expected.delete(item.source_key) || item.namespace !== 'anilist'
        || item.source_key !== sourceKey(item.namespace, item.media_type, item.external_id)
        || typeof item.include !== 'boolean' || typeof item.dismissed !== 'boolean' || typeof item.removed !== 'boolean'
        || !Number.isSafeInteger(item.feedback_version) || item.feedback_version < 0
        || !['known', 'unrecorded'].includes(item.resolution)
        || !['recorded', 'unrecorded'].includes(item.personal_history)
        || !Array.isArray(item.reasons) || item.reasons.some(reason => !reasons.includes(reason))
        || item.include !== (item.reasons.length === 0)
        || item.canonical_id !== null && (typeof item.canonical_id !== 'string' || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(item.canonical_id))
        || (item.resolution === 'known') !== (item.canonical_id !== null)
        || item.feedback_updated_at !== null && (typeof item.feedback_updated_at !== 'string' || !Number.isFinite(Date.parse(item.feedback_updated_at)))
        || item.feedback_context !== null && !['favorites', 'taste', 'similar', 'management'].includes(item.feedback_context)
        || item.personal_history === 'unrecorded' && (item.ever_completed !== null || item.library_status !== null || item.library_version !== null || item.removed)
        || item.personal_history === 'recorded' && (typeof item.ever_completed !== 'boolean' || !statuses.includes(item.library_status ?? '')
          || !Number.isSafeInteger(item.library_version) || (item.library_version ?? 0) < 1 || item.resolution !== 'known')) {
        throw new Error('Invalid candidate-state item')
      }
    }
  } catch {
    throw new ApiError(503, 'CANDIDATE_STATE_UNAVAILABLE')
  }
  return value
}

export async function readCandidateState(items: readonly Media[], mode: DiscoveryMode, owner: string, signal?: AbortSignal,
  recommendation = false, context?: FeedKind): Promise<CandidateStateResponse> {
  const references = candidateReferences(items)
  if (!references.length) return {items: [], preferences_version: 0, include_planned: true}
  const responses: CandidateStateResponse[] = []
  for (let offset = 0; offset < references.length; offset += 100) {
    signal?.throwIfAborted()
    const batch = references.slice(offset, offset + 100)
    const response = await api<CandidateStateResponse>('/me/candidate-state', {accountId: owner, signal, method: 'POST',
      body: JSON.stringify({mode, recommendation, ...(context ? {recommendation_context: context} : {}), candidates: batch})})
    signal?.throwIfAborted()
    responses.push(validateCandidateState(response, batch))
  }
  // A concurrent preference change between chunks invalidates this composite
  // read; never combine include_planned decisions from two different versions.
  if (responses.some(value => value.preferences_version !== responses[0].preferences_version)) throw new ApiError(409, 'RECOMMENDATION_CONTEXT_CHANGED')
  return {...responses[0], items: responses.flatMap(value => value.items)}
}
