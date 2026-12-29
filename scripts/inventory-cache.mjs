// Only public inventory is cached. Never put signed watch responses in this map.
// Each title has one background job. Readers can use the latest immutable snapshot
// or await the same job's final response without issuing more provider requests.
function usable(data) {
  return Object.values(data).some(row =>
    row?.episodes?.sub?.length || row?.episodes?.dub?.length)
}

export function inventoryCache(load, capacity = 32, now = Date.now) {
  const entries = new Map()
  function create(path, id) {
    let notify
    const first = new Promise(resolve => { notify = resolve })
    const entry = {until:now() + 300000, first, settled:false}
    function publish(data) {
      if (!entry.settled && usable(data)) {
        entry.latest = data
        notify()
      }
    }
    // Do not pin a degraded response for the full five-minute freshness window.
    function degraded() {
      entry.until = Math.min(entry.until, now() + 15000)
    }
    entry.done = Promise.resolve().then(() => load(id, publish, degraded)).then(data => {
      if (!usable(data) && entries.get(path) === entry) entries.delete(path)
      return data
    }).catch(error => {
      if (entries.get(path) === entry) entries.delete(path)
      throw error
    }).finally(() => {
      entry.settled = true
      notify()
    })
    // An early reader may have returned before a late connector failed.
    void entry.done.catch(() => {})
    return entry
  }
  return async (path, {complete=false, onPending}={}) => {
    const id = /^\/episodes\/([1-9]\d{0,9})$/.exec(path)?.[1]
    if (!id) throw Error('Invalid episode inventory path')
    let entry = entries.get(path)
    entries.delete(path)
    if (!entry || entry.until <= now()) entry = create(path, id)
    entries.set(path, entry)
    if (entries.size > capacity) entries.delete(entries.keys().next().value)
    if (!complete && !entry.settled) {
      await entry.first
      if (!entry.settled && entry.latest) {
        onPending?.()
        return entry.latest
      }
    }
    return entry.done
  }
}

// The provider catalogue and title identity are required. AniZip only enriches
// the shared mapping. A slow or unavailable mapping cannot consume the deadline.
export function nativeLoader({providers, media, mapping, episodes}, {
  budgetMs=20000, mappingMs=350, dependencyMs=12000,
}={}) {
  return async (id, publish, degraded) => {
    const controller = new AbortController()
    const signal = controller.signal
    let deadline, dependencies, grace
    let closed = false
    let failures = 0
    let results = {}
    try {
      const budget = new Promise(resolve => {
        deadline = setTimeout(() => resolve('timeout'), budgetMs)
      })
      let shared
      const enrichment = Promise.resolve().then(() => mapping(id, signal)).catch(() => null)
        .then(data => {
          shared = data
          return data
        })
      const setup = Promise.all([
        providers(signal), media(id),
        Promise.race([
          enrichment,
          new Promise(resolve => { grace = setTimeout(() => resolve(null), mappingMs) }),
        ]),
      ])
      const ready = await Promise.race([setup, budget, new Promise(resolve => {
        dependencies = setTimeout(() => resolve('timeout'), dependencyMs)
      })])
      if (ready === 'timeout') throw Error('Inventory dependencies timed out')
      const [names, title, metadata] = ready
      if (!Array.isArray(names) || !title || String(title.id) !== id)
        throw Error('Invalid inventory dependencies')
      const valid = [...new Set(names.filter(name =>
        typeof name === 'string' && /^[a-z0-9]{1,32}$/.test(name)))]
      if (!valid.length) throw Error('No inventory providers')
      const jobs = valid.map(async name => {
        try {
          const data = await episodes(id, [name], title, metadata)
          if (closed) return
          const row = data?.[name]
          if (!Array.isArray(row?.episodes?.sub) && !Array.isArray(row?.episodes?.dub))
            throw Error('Invalid provider response')
          results = {...results, [name]:dated(row, shared)}
          const incomplete = ['sub','dub'].some(mode =>
            row.episodes[mode]?.some(item => item && !item.airDate && !item.airDateUtc))
          if (incomplete && shared === undefined) {
            publish(results)
            await enrichment
            if (closed) return
            results = {...results, [name]:dated(row, shared)}
          }
          if (incomplete && !shared) degraded()
          if (usable(results) && Object.keys(results).length < valid.length) publish(results)
        } catch {
          failures++
        }
      })
      const timedOut = await Promise.race([Promise.all(jobs), budget]) === 'timeout'
      if (failures || timedOut) {
        if (!usable(results)) throw Error('Episode inventory unavailable')
        degraded()
      }
      return results
    } finally {
      closed = true
      controller.abort()
      clearTimeout(deadline)
      clearTimeout(grace)
      clearTimeout(dependencies)
    }
  }
}

// The public loopback mapping route and all connectors share this one read.
// A cancelled inventory consumer cannot abort a still-needed metadata request.
export function mappingCache(request=fetch, capacity=32, now=Date.now) {
  const entries = new Map()
  async function fetchMapping(id) {
    const response = await request('https://api.ani.zip/mappings?anilist_id=' + id, {
      signal:AbortSignal.timeout(6000), redirect:'error', credentials:'omit',
    })
    if (response.status === 404) return null
    if (!response.ok || !response.body) throw Error('Mapping unavailable')
    const chunks = []
    let size = 0
    for await (const chunk of response.body) {
      size += chunk.byteLength
      if (size > 4000000) throw Error('Mapping too large')
      chunks.push(chunk)
    }
    const data = JSON.parse(Buffer.concat(chunks).toString('utf8'))
    if (String(data?.mappings?.anilist_id) !== id || !data.episodes ||
        typeof data.episodes !== 'object' || Array.isArray(data.episodes))
      throw Error('Invalid mapping')
    return data
  }
  return async id => {
    if (typeof id !== 'string' || !/^[1-9]\d{0,9}$/.test(id) || Number(id) > 2147483647)
      throw Error('Invalid mapping id')
    const entry = entries.get(id)
    entries.delete(id)
    if (entry && entry.until > now()) {
      entries.set(id, entry)
      return entry.pending
    }
    const current = {until:now()+300000, pending:fetchMapping(id)}
    entries.set(id, current)
    if (entries.size > capacity) entries.delete(entries.keys().next().value)
    let data
    try {
      data = await current.pending
      return data
    } finally {
      if (!data && entries.get(id) === current) entries.delete(id)
    }
  }
}

// A cached Anivexa result can lack its date even after mapping succeeds.
// Only enrich an exact episode key. Do not rewrite any provider evidence.
function dated(row, metadata) {
  if (!metadata?.episodes) return row
  const episodes = {...row.episodes}
  for (const mode of ['sub','dub']) {
    if (!Array.isArray(episodes[mode])) continue
    episodes[mode] = episodes[mode].map(item => {
      if (!item || item.airDate || item.airDateUtc) return item
      const key = String(item.number)
      if (!Object.hasOwn(metadata.episodes, key)) return item
      const match = metadata.episodes[key]
      if (!match || (match.episode != null && String(match.episode) !== key)) return item
      const airDate = match.airDate ?? match.airdate ?? match.aired
      return {...item, airDate, airDateUtc:match.airDateUtc}
    })
  }
  return {...row,episodes}
}
