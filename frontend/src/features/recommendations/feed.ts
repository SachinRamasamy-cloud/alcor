import {ApiError, type Media} from '../../shared/api/client'
import type {RecommendationWindow} from '../../shared/api/anilist'
import {exclusions} from '../catalogue/personal-page'
import type {DiscoveryMode} from '../catalogue/policy'
import {ALGORITHM_VERSION, MAX_SOURCE_WINDOWS, PAGE_SIZE, RecommendationError, validateWindow, type FeedCursor as CoreCursor, type FeedPage as CorePage, type FeedKind} from '../../core/recommendations/contracts'
import {scanWindow, validateCursor} from '../../core/recommendations/paginate'
import {applyCandidateState} from '../../core/recommendations/eligibility'
import {candidateStateEnabled, readCandidateState, type CandidateStateResponse} from './candidate-state'

export type FeedCursor = CoreCursor<Media>
export type FeedPage = CorePage<Media>
export type {FeedKind}
export {titleIdentity} from '../../core/recommendations/identity'
export {matchesFeed} from '../../core/recommendations/constraints'

export async function loadFeed({source, filters, mode, owner, signal, cursor, knownFavorites = [], exclude, recommendation = false, readState = readCandidateState}: {
  source: (page: number, activeSeeds?: number[]) => Promise<RecommendationWindow>
  filters: URLSearchParams; mode: DiscoveryMode; owner: string | null; signal: AbortSignal
  cursor?: FeedCursor; knownFavorites?: Media[]; exclude?: typeof exclusions; recommendation?: boolean
  readState?: (items: readonly Media[], mode: DiscoveryMode, owner: string, signal?: AbortSignal, recommendation?: boolean) => Promise<CandidateStateResponse>
}): Promise<FeedPage> {
  try {
    validateCursor(cursor)
    let next: FeedCursor | undefined = cursor ?? {algorithm: ALGORITHM_VERSION, page: 1, offset: 0, seen: []}
    let result: FeedPage = {items: [], hasMore: false, next: null, limited: false}
    for (let scanned = 0; scanned < MAX_SOURCE_WINDOWS; scanned++) {
      signal.throwIfAborted()
      const current = next!
      let window = current.offset > 0 && current.window ? current.window : await source(current.page, current.activeSeeds)
      signal.throwIfAborted()
      validateWindow(window)
      let excluded = new Set<string>()
      if (owner && window.items.length > 0 && (mode !== 'all' || recommendation)) {
        if (exclude || !candidateStateEnabled()) {
          excluded = new Set(await (exclude ?? exclusions)(window.items.map(item => item.media), mode, owner, signal, recommendation))
        } else {
          const state = await readState(window.items.map(item => item.media), mode, owner, signal, recommendation)
          const overlay = applyCandidateState(window, state.items)
          window = overlay.window; excluded = overlay.excluded
        }
      }
      signal.throwIfAborted()
      result = scanWindow({window, cursor: current, items: result.items, filters, excluded, knownFavorites})
      if (!result.next || result.items.length === PAGE_SIZE) return result
      next = result.next
    }
    return {...result, limited: result.hasMore}
  } catch (error) {
    if (error instanceof RecommendationError) throw new ApiError(error.code === 'INVALID_CURSOR' ? 422 : error.code === 'IDENTITY_CONFLICT' ? 409 : 503, error.code)
    throw error
  }
}

export function recommendationLink(kind:FeedKind,type:'anime'|'manga',mode:DiscoveryMode,{seeds=[],version,filters,favoriteCursor=''}:{seeds?:string[];version?:number;filters?:URLSearchParams;favoriteCursor?:string}={}){
  const params=new URLSearchParams(filters)
  params.set('kind',kind);params.set('type',type);params.set('mode',mode)
  params.delete('cursor');params.delete('page');params.delete('seed');params.delete('version')
  seeds.forEach(seed=>params.append('seed',seed))
  if(version!==undefined)params.set('version',String(version))
  if(favoriteCursor)params.set('favorites_cursor',favoriteCursor);else params.delete('favorites_cursor')
  return `/recommendations?${params}`
}
