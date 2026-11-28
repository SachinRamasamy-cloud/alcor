import {ALGORITHM_VERSION, RecommendationError, type DiscoveryMode, type FeedKind, type MediaType} from './contracts'

export function normalizeFilters(filters: URLSearchParams): string {
  const pairs = [...filters.entries()].filter(([key]) => !['page', 'cursor'].includes(key))
  pairs.sort(([ak, av], [bk, bv]) => ak < bk ? -1 : ak > bk ? 1 : av < bv ? -1 : av > bv ? 1 : 0)
  return new URLSearchParams(pairs).toString()
}
export function contextFingerprint(input: {
  owner: string | null; kind: FeedKind; type: MediaType; mode: DiscoveryMode; filters: URLSearchParams
  seeds: readonly string[]; preferenceVersion: number; favoriteVersion: number; favoriteCursor?: string
}): string {
  if (input.seeds.length > 3 || input.seeds.some(seed => seed.length > 128)
    || !Number.isSafeInteger(input.preferenceVersion) || input.preferenceVersion < 0
    || !Number.isSafeInteger(input.favoriteVersion) || input.favoriteVersion < 0
    || (input.favoriteCursor?.length ?? 0) > 512) throw new RecommendationError('INVALID_CURSOR')
  return JSON.stringify({algorithm: ALGORITHM_VERSION, sourceContract: 'anilist-browser-v1', ...input,
    filters: normalizeFilters(input.filters)})
}
