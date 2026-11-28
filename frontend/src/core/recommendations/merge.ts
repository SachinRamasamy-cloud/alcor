import {RecommendationError, validateWindow, type RecommendationItem, type RecommendationMedia, type RecommendationWindow} from './contracts'
import {canonicalIdentity, identityKeys} from './identity'

/** Provider order within each seed; deterministic round-robin across <=3 seeds. */
export function mergeRecommendationWindows<M extends RecommendationMedia>(windows: RecommendationWindow<M>[]): RecommendationWindow<M> {
  if (windows.length > 3) throw new RecommendationError('UPSTREAM_UNAVAILABLE')
  windows.forEach(validateWindow)
  type Group = {item: RecommendationItem<M>; keys: Set<string>; canonical: Set<string>}
  const groups: Group[] = [], aliases = new Map<string, Group>()
  for (let offset = 0; offset < Math.max(0, ...windows.map(window => window.items.length)); offset++) {
    for (const window of windows) {
      const item = window.items[offset]
      if (!item) continue
      const keys = identityKeys(item.media), canonical = canonicalIdentity(item.media)
      const matches = [...new Set(keys.map(key => aliases.get(key)).filter((group): group is Group => Boolean(group)))]
        .sort((a, b) => groups.indexOf(a) - groups.indexOf(b))
      const group = matches[0] ?? {item: {...item, origins: [], ratings: {}}, keys: new Set<string>(), canonical: new Set<string>()}
      if (!matches.length) groups.push(group)
      const absorb = (candidate: RecommendationItem<M>) => {
        for (const origin of candidate.origins) if (!group.item.origins.some(old => old.anilistId === origin.anilistId)) group.item.origins.push({...origin})
        Object.assign(group.item.ratings, candidate.ratings)
      }
      for (const other of matches.slice(1)) {
        absorb(other.item)
        other.keys.forEach(key => group.keys.add(key))
        other.canonical.forEach(id => group.canonical.add(id))
        groups.splice(groups.indexOf(other), 1)
      }
      if (canonical) group.canonical.add(canonical)
      if (group.canonical.size > 1) throw new RecommendationError('IDENTITY_CONFLICT')
      absorb(item)
      keys.forEach(key => group.keys.add(key))
      group.keys.forEach(key => aliases.set(key, group))
      // Preserve newly discovered aliases on the private merged copy, not source caches.
      group.item.media = {...group.item.media, source_ids: {...group.item.media.source_ids, ...item.media.source_ids},
        ...(group.canonical.size ? {canonical_id: [...group.canonical][0]} : {})}
    }
  }
  const result: RecommendationWindow<M> = {items: groups.map(group => group.item), hasMore: windows.some(window => window.hasMore),
    ...(windows.every(window => window.nextSeeds !== undefined) ? {nextSeeds: [...new Set(windows.flatMap(window => window.nextSeeds!))]} : {})}
  validateWindow(result)
  return result
}
