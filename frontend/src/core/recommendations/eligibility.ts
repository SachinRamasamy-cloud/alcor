import {RecommendationError, type AuthoritativeState, type RecommendationMedia, type RecommendationWindow} from './contracts'
import {providerKey} from './identity'

/** Consume server decisions; do not recreate the library state machine in JS. */
export function applyCandidateState<M extends RecommendationMedia>(window: RecommendationWindow<M>, states: readonly AuthoritativeState[]) {
  const byKey = new Map<string, AuthoritativeState>()
  for (const state of states) {
    if (byKey.has(state.source_key)) throw new RecommendationError('IDENTITY_CONFLICT')
    byKey.set(state.source_key, state)
  }
  const excluded = new Set<string>()
  const items = window.items.map(item => {
    const key = providerKey(item.media), state = byKey.get(key)
    if (!state || typeof state.include !== 'boolean') throw new RecommendationError('PERSONAL_STATE_UNAVAILABLE')
    if (!state.include) excluded.add(key)
    return {...item, media: {...item.media, canonical_id: state.canonical_id}}
  })
  return {window: {...window, items}, excluded}
}
