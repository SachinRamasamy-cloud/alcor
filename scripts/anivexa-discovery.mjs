// The all-provider mode delegates catalogue selection to the installed worker.
export async function nativeDiscovery(path, request) {
  if (/^\/episodes\/[1-9]\d{0,9}$/.test(path)) {
    const data = await request(path)
    return Object.fromEntries(Object.entries(data)
      .filter(([name,row]) => /^[a-z0-9]{1,32}$/.test(name) && row?.episodes)
      .map(([name,row]) => {
        const episodes = {}
        for (const mode of ['sub','dub']) {
          const items = row.episodes[mode]
          if (Array.isArray(items)) episodes[mode] = items.filter(Boolean)
            .map(({id,number,audio,airDate}) => ({id,number,audio,airDate}))
        }
        return [name,{episodes}]
      }))
  }
  const watch = /^\/watch\/([a-z0-9]{1,32})\/([1-9]\d{0,9})\/(sub|dub)\/\1-([a-zA-Z0-9-]+)$/.exec(path)
  if (!watch) return
  const [,provider,id,mode,key] = watch
  const result = await request(path)
  if (String(result?.anilistId) !== id || result.audio !== mode ||
      (provider !== 'animesalt' && String(result.episode) !== key) ||
      !Array.isArray(result.streams)) return
  const streams = []
  for (const source of result.streams) {
    if (!source || source.key || source.playlist_key || source.drm || source.isActive === false) continue
    const {url,type,audio=mode} = source
    if (audio !== mode || !['mp4','webm','hls','m3u8'].includes(type) ||
        typeof url !== 'string' || !URL.canParse(url)) continue
    const target = new URL(url)
    if (target.protocol !== 'https:' || target.username || target.password || target.port ||
        !/^[a-z0-9.-]+\.[a-z]+$/.test(target.hostname) || /\.(local|localhost)$/.test(target.hostname)) continue
    // Only browser media fields leave the worker. Never forward provider headers.
    streams.push({url:target.href,type,audio})
  }
  return {anilistId:Number(id),episode:result.episode,audio:mode,streams}
}

// Restricted operator rules remain available for existing configurations.
export function discovery(rules) {
  if (!Array.isArray(rules) || !rules.length) throw Error('Missing rules')
  const allowed = new Map()
  for (const {provider, mode, directory, audio} of rules) {
    const key = provider + '/' + mode
    if (typeof provider !== 'string' || !/^[a-z0-9]{1,32}$/.test(provider) ||
        !['sub', 'dub'].includes(mode) || allowed.has(key) ||
        typeof audio !== 'string' || !/^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(audio) ||
        typeof directory !== 'string' ||
        !/^https:\/\/[a-z0-9.-]+\.[a-z]+\/(?:[a-zA-Z0-9_-]+\/)+$/.test(directory) ||
        new URL(directory).href !== directory || /\.(local|localhost)$/.test(new URL(directory).hostname))
      throw Error('Invalid provider rule')
    allowed.set(key, directory)
  }
  return async (path, request) => {
    const inventory = /^\/episodes\/([a-z0-9]+)\/([1-9]\d{0,9})\?map=false$/.exec(path)
    const watch = /^\/watch\/([a-z0-9]+)\/([1-9]\d{0,9})\/(sub|dub)\/\1-([1-9]\d{0,8})$/.exec(path)
    if (!inventory && !watch) return
    const [, provider, id, mode, key] = inventory || watch
    const modes = ['sub','dub'].filter(m => allowed.has(provider + '/' + m))
    if (!modes.length || (watch && !modes.includes(mode))) return
    const data = await request('/episodes/' + provider + '/' + id + '?map=false')
    const episodes = {}
    for (const m of modes) {
      const items = data?.[provider]?.episodes?.[m]
      if (!Array.isArray(items)) continue
      const unique = new Map()
      for (const item of items) {
        const number = String(item?.number)
        if (/^[1-9]\d{0,8}$/.test(number)) unique.set(number, unique.has(number) ? null : item)
      }
      episodes[m] = []
      for (const [number, item] of unique) {
        if (!item || item.audio !== m ||
            item.id !== 'watch/' + provider + '/' + id + '/' + m + '/' + provider + '-' + number) continue
        const date = item.airDate
        if (typeof date !== 'string' ||
            !/^\d{4}-\d\d-\d\d(?:T\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d))?$/.test(date) ||
            !(Date.parse(date) + (date.length === 10 ? 86400000 : 0) <= Date.now())) continue
        episodes[m].push({id:item.id, number, audio:m, airDate:date})
      }
    }
    if (inventory) return {[provider]: {episodes}}
    if (!episodes[mode]?.some(ep => ep.number === key)) return
    const result = await request(path)
    if (String(result?.anilistId) !== id || String(result.episode) !== key ||
        result.audio !== mode || !Array.isArray(result.streams)) return
    const directory = allowed.get(provider + '/' + mode)
    const streams = []
    for (const source of result.streams) {
      if (!source || ['headers','referer','key','playlist_key','drm'].some(k => source[k])) continue
      const {url, type, audio = mode} = source
      if (audio === mode && typeof url === 'string' && url.startsWith(directory) &&
          /^(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+(?:\.[a-zA-Z0-9_-]+)*\.(mp4|webm)$/.test(url.slice(directory.length)) &&
          type === url.split('.').at(-1)) streams.push({url, type, audio})
    }
    return {anilistId:Number(id), episode:Number(key), audio:mode, streams}
  }
}
