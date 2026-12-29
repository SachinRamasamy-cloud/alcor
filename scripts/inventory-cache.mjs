// 32 titles per worker, using the upstream inventory's five-minute freshness window.
// Eviction drops the reference only. An older promise cannot delete a newer request.
export function inventoryCache(load, capacity = 32, now = Date.now) {
  const entries = new Map()
  return async path => {
    const id = /^\/episodes\/([1-9]\d{0,9})$/.exec(path)?.[1]
    if (!id) throw Error('Invalid episode inventory path')
    const existing = entries.get(path)
    entries.delete(path)
    if (existing && existing.until > now()) {
      entries.set(path, existing)
      return existing.pending
    }
    const entry = {until:now() + 300000, pending:load(id)}
    entries.set(path, entry)
    if (entries.size > capacity) entries.delete(entries.keys().next().value)
    let usable = false
    try {
      const result = await entry.pending
      usable = Object.values(result).some(row =>
        row?.episodes?.sub?.length || row?.episodes?.dub?.length)
      return result
    } finally {
      if (!usable && entries.get(path) === entry) entries.delete(path)
    }
  }
}
