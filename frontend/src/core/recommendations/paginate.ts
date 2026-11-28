import {ALGORITHM_VERSION, MAX_SEEN_KEYS, MAX_SOURCE_WINDOWS, PAGE_SIZE, RecommendationError, validateWindow,
  type FeedCursor, type FeedPage, type RecommendationItem, type RecommendationMedia, type RecommendationWindow} from './contracts'
import {matchesFeed} from './constraints'
import {identityKeys, providerKey} from './identity'

export function validateCursor<M extends RecommendationMedia>(cursor?: FeedCursor<M>): void {
  if (!cursor) return
  if (cursor.algorithm !== ALGORITHM_VERSION || !Number.isSafeInteger(cursor.page) || cursor.page < 1 || cursor.page > 10000
    || !Number.isSafeInteger(cursor.offset) || cursor.offset < 0 || cursor.offset > 72 || !Array.isArray(cursor.seen)
    || cursor.seen.length > MAX_SEEN_KEYS || cursor.seen.some(key => typeof key !== 'string' || key.length > 180)
    || cursor.offset > 0 && !cursor.window) throw new RecommendationError('INVALID_CURSOR')
  if (cursor.window) {
    validateWindow(cursor.window)
    if (cursor.offset > cursor.window.items.length) throw new RecommendationError('INVALID_CURSOR')
  }
  if (cursor.activeSeeds && (cursor.activeSeeds.length > 3 || new Set(cursor.activeSeeds).size !== cursor.activeSeeds.length
    || cursor.activeSeeds.some(id => !Number.isSafeInteger(id) || id < 1 || id > 2147483647))) throw new RecommendationError('INVALID_CURSOR')
}

/** One pure scan step; adapters own source fetching and current personal-state reads. */
export function scanWindow<M extends RecommendationMedia>({window, cursor, items: previous = [], filters, excluded = new Set<string>(), knownFavorites = []}: {
  window: RecommendationWindow<M>; cursor?: FeedCursor<M>; items?: RecommendationItem<M>[]; filters: URLSearchParams
  excluded?: ReadonlySet<string>; knownFavorites?: readonly M[]
}): FeedPage<M> {
  validateCursor(cursor)
  validateWindow(window)
  const page = cursor?.page ?? 1, offset = cursor?.offset ?? 0
  if (offset > window.items.length || previous.length >= PAGE_SIZE) throw new RecommendationError('INVALID_CURSOR')
  const seen = new Set(cursor?.seen ?? []), items = [...previous], favorites = new Set(knownFavorites.flatMap(identityKeys))
  for (let index = offset; index < window.items.length; index++) {
    const item = window.items[index], keys = identityKeys(item.media)
    const blocked = keys.some(key => excluded.has(key)) || (item.media.source_ids?.anilist ? excluded.has(providerKey(item.media)) : false)
    if (!keys.some(key => seen.has(key) || favorites.has(key)) && !blocked && matchesFeed(item.media, filters)) {
      if (seen.size + keys.filter(key => !seen.has(key)).length > MAX_SEEN_KEYS) throw new RecommendationError('INVALID_CURSOR')
      items.push(item); keys.forEach(key => seen.add(key))
    }
    if (items.length === PAGE_SIZE) {
      const unread = index + 1 < window.items.length, more = unread || window.hasMore
      return {items, hasMore: more, limited: false, next: more ? {
        algorithm: ALGORITHM_VERSION, page: unread ? page : page + 1, offset: unread ? index + 1 : 0, seen: [...seen],
        ...(unread ? {window, activeSeeds: cursor?.activeSeeds} : {activeSeeds: window.nextSeeds}),
      } : null}
    }
  }
  return {items, hasMore: window.hasMore, limited: false, next: window.hasMore ? {
    algorithm: ALGORITHM_VERSION, page: page + 1, offset: 0, seen: [...seen], activeSeeds: window.nextSeeds,
  } : null}
}

/** Standalone entry for already-fetched/authorized windows; no transport is hidden here. */
export function assemblePage<M extends RecommendationMedia>(windows: {
  window: RecommendationWindow<M>; excluded?: ReadonlySet<string>
}[], options: {filters: URLSearchParams; cursor?: FeedCursor<M>; knownFavorites?: readonly M[]}): FeedPage<M> {
  if (!windows.length || windows.length > MAX_SOURCE_WINDOWS) throw new RecommendationError('UPSTREAM_UNAVAILABLE')
  let next = options.cursor, items: RecommendationItem<M>[] = []
  for (const entry of windows) {
    const result = scanWindow({...options, ...entry, cursor: next, items})
    if (!result.next || result.items.length === PAGE_SIZE) return result
    next = result.next; items = result.items
  }
  return {items, next: next ?? null, hasMore: Boolean(next), limited: Boolean(next)}
}
