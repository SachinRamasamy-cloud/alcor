import {RecommendationError, type MediaIdentity, type MediaType} from './contracts'

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export function sourceKey(namespace: 'anilist' | 'mal', type: MediaType, id: string): string {
  if (!/^[1-9][0-9]{0,9}$/.test(id) || Number(id) > 2147483647) throw new RecommendationError('IDENTITY_CONFLICT')
  return `${namespace}:${type}:${id}`
}
export function canonicalIdentity(media: MediaIdentity): string | null {
  const id = media.canonical_id ?? (uuid.test(media.id) ? media.id : null)
  if (id !== null && !uuid.test(id)) throw new RecommendationError('IDENTITY_CONFLICT')
  return id?.toLowerCase() ?? null
}
export function identityKeys(media: MediaIdentity): string[] {
  const canonical = canonicalIdentity(media)
  return [...new Set([
    ...(canonical ? [`canonical:${media.media_type}:${canonical}`] : []),
    ...(media.source_ids?.anilist ? [sourceKey('anilist', media.media_type, media.source_ids.anilist)] : []),
    ...(media.source_ids?.mal ? [sourceKey('mal', media.media_type, media.source_ids.mal)] : []),
    `id:${media.media_type}:${media.id}`,
  ])]
}
export const titleIdentity = (media: MediaIdentity): string => identityKeys(media)[0]
export function sameTitle(a: MediaIdentity, b: MediaIdentity): boolean {
  if (a.media_type !== b.media_type) return false
  const keys = new Set(identityKeys(a))
  return identityKeys(b).some(key => keys.has(key))
}
export function providerKey(media: MediaIdentity): string {
  const id = media.source_ids?.anilist ?? /^anilist-(\d+)$/.exec(media.id)?.[1]
  if (!id) throw new RecommendationError('IDENTITY_CONFLICT')
  return sourceKey('anilist', media.media_type, id)
}
