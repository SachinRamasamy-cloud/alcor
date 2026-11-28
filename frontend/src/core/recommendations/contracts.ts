/** Pure domain contracts. No application, transport, storage or framework imports. */
export const ALGORITHM_VERSION = 'alcor-foundation-rec-1' as const
export const PAGE_SIZE = 24
export const MAX_SOURCE_WINDOWS = 3
export const MAX_WINDOW_ITEMS = 72
export const MAX_SEEN_KEYS = 4096
export type MediaType = 'anime' | 'manga'
export type DiscoveryMode = 'all' | 'hide_watched' | 'new_to_me'
export type FeedKind = 'favorites' | 'similar' | 'taste'

export interface MediaIdentity {
  id: string
  media_type: MediaType
  source_ids?: Record<string, string> | null
  /** Private verified overlay; never written back to a public provider cache. */
  canonical_id?: string | null
}
export interface RecommendationMedia extends MediaIdentity {
  title?: string
  genres?: readonly string[]
  themes?: readonly string[] | null
  studios?: readonly string[] | null
  format?: string | null
  year?: number | null
  season?: string | null
  status?: string | null
  image_url?: string | null
  total_units?: number | null
  score?: number | null
}
export type RecommendationOrigin = {anilistId: number; title: string}
export type RecommendationItem<M extends RecommendationMedia = RecommendationMedia> = {
  media: M; origins: RecommendationOrigin[]; ratings: Record<string, number | null>
}
export type RecommendationWindow<M extends RecommendationMedia = RecommendationMedia> = {
  items: RecommendationItem<M>[]; hasMore: boolean; nextSeeds?: number[]
  seedWindows?: Record<string, RecommendationWindow<M>>
}
export type FeedCursor<M extends RecommendationMedia = RecommendationMedia> = {
  algorithm: typeof ALGORITHM_VERSION
  page: number; offset: number; seen: string[]
  window?: RecommendationWindow<M>; activeSeeds?: number[]
}
export type FeedPage<M extends RecommendationMedia = RecommendationMedia> = {
  items: RecommendationItem<M>[]; hasMore: boolean; next: FeedCursor<M> | null; limited: boolean
}
export type AuthoritativeState = {
  source_key: string; include: boolean; canonical_id: string | null
}
export class RecommendationError extends Error {
  constructor(public code: 'INVALID_CURSOR' | 'UPSTREAM_UNAVAILABLE' | 'IDENTITY_CONFLICT' | 'PERSONAL_STATE_UNAVAILABLE') {
    super(code)
  }
}

export function validateWindow<M extends RecommendationMedia>(window: RecommendationWindow<M>): void {
  if (!window || !Array.isArray(window.items) || window.items.length > MAX_WINDOW_ITEMS || typeof window.hasMore !== 'boolean') {
    throw new RecommendationError('UPSTREAM_UNAVAILABLE')
  }
  for (const item of window.items) {
    if (!item?.media || !['anime', 'manga'].includes(item.media.media_type) || typeof item.media.id !== 'string'
      || !item.media.id || item.media.id.length > 128 || !Array.isArray(item.origins)
      || item.origins.length > 3 || !item.ratings || typeof item.ratings !== 'object') {
      throw new RecommendationError('UPSTREAM_UNAVAILABLE')
    }
    for (const origin of item.origins) {
      if (!Number.isSafeInteger(origin.anilistId) || origin.anilistId < 1 || origin.anilistId > 2147483647 || typeof origin.title !== 'string') {
        throw new RecommendationError('UPSTREAM_UNAVAILABLE')
      }
    }
    if (Object.values(item.ratings).some(value => value !== null && !Number.isFinite(value))) {
      throw new RecommendationError('UPSTREAM_UNAVAILABLE')
    }
  }
  if (window.nextSeeds && (window.nextSeeds.length > 3 || new Set(window.nextSeeds).size !== window.nextSeeds.length
    || window.nextSeeds.some(id => !Number.isSafeInteger(id) || id < 1 || id > 2147483647))) {
    throw new RecommendationError('UPSTREAM_UNAVAILABLE')
  }
}
