import { api, ApiError, type CataloguePage } from '../../shared/api/client'
import { aniCatalogue } from '../../shared/api/anilist'
import { matchesCustomFilters,sourceFilterParams } from './custom-filters'
import { sameTitle } from '../../shared/api/identity'
import {providerKey} from '../../core/recommendations/identity'
import type {DiscoveryMode} from '../../core/recommendations/contracts'
import {candidateStateEnabled, readCandidateState} from '../recommendations/candidate-state'

// Scan a bounded source window, filter before constructing the displayed page,
// and preserve the exact unread source offset rather than dropping eligible items.
export async function personalPage(path: string, params: URLSearchParams, userId: string | null, signal?: AbortSignal, source = aniCatalogue, exclude = exclusions): Promise<CataloguePage> {
  const cursor = params.get('cursor')
  const match = cursor ? /^f:(\d+):(\d+)$/.exec(cursor) : null
  let page = match ? Number(match[1]) : 1
  let offset = match ? Number(match[2]) : 0
  if (cursor && !match || page < 1 || page > 10000 || offset > 24) throw new ApiError(422, 'INVALID_CURSOR')
  const data: CataloguePage['data'] = []
  for (let scanned = 0; scanned < 3; scanned++) {
    const next = sourceFilterParams(params)
    next.set('cursor', String(page))
    const result = await source(path, next, signal)
    const excluded = userId ? await exclude(result.data, params.get('mode')!, userId, signal) : []
    for (let i = offset; i < result.data.length; i++) {
      const item = result.data[i]
      if (!excluded.includes(providerKey(item)) && matchesCustomFilters(item,params) && !data.some(previous=>sameTitle(previous,item))) data.push(item)
      if (data.length === 24) {
        const unread = i + 1 < result.data.length
        const more = unread || result.has_more
        return { ...result, total:null, total_pages:null, data, has_more: more, next_cursor: more ? `f:${unread ? page : page + 1}:${unread ? i + 1 : 0}` : null }
      }
    }
    if (!result.has_more) return { ...result, total:null, total_pages:null, data, has_more: false, next_cursor: null }
    page++; offset = 0
  }
  return { page:Number(params.get('page'))||1, data, has_more: true, next_cursor: `f:${page}:0`, source: 'AniList', is_partial: true, is_stale: false }
}

export async function exclusions(items: CataloguePage['data'], mode: string, userId: string, signal?: AbortSignal, recommendation = false): Promise<string[]> {
  if (!items.length || mode === 'all' && !recommendation) return []
  if (!['all', 'hide_watched', 'new_to_me'].includes(mode)) throw new ApiError(422, 'INVALID_REQUEST')
  if (candidateStateEnabled()) {
    const state = await readCandidateState(items, mode as DiscoveryMode, userId, signal, recommendation)
    return state.items.filter(item => !item.include).map(item => item.source_key)
  }
  // Explicit rollout rollback only, never silently fall back on a failed read.
  // Split legacy integer responses by media type to preserve typed identities.
  const excluded: string[] = []
  for (const type of ['anime', 'manga'] as const) {
    const typed = items.filter(item => item.media_type === type)
    for (let offset = 0; offset < typed.length; offset += 100) {
      const batch = typed.slice(offset, offset + 100)
      const ids = await api<number[]>('/me/discovery-exclusions', {signal, accountId: userId, method: 'POST', body: JSON.stringify({mode, recommendation,
        candidates: batch.map(media => ({anilist_id: Number(media.source_ids?.anilist), mal_id: media.source_ids?.mal ? Number(media.source_ids.mal) : null, media_type: media.media_type}))})})
      excluded.push(...batch.filter(media => ids.includes(Number(media.source_ids?.anilist))).map(providerKey))
    }
  }
  return [...new Set(excluded)]
}
