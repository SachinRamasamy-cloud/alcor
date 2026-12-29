// Start with node scripts/anivexa-local.mjs <Anivexa checkout> <approved JSON>.
import {inventoryCache, nativeLoader, mappingCache} from './inventory-cache.mjs'
import {createServer} from 'node:http'
import {discovery, nativeDiscovery, shareWatch} from './anivexa-discovery.mjs'
import {readFile} from 'node:fs/promises'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'

const [, , root, manifest = resolve(import.meta.dirname, 'anivexa-all.json')] = process.argv
if (!root || /[\\/]playback-commons\.json$/i.test(manifest)) {
  console.error('Use node scripts/anivexa-local.mjs <Anivexa checkout> scripts/anivexa-all.json')
  process.exit(1)
}
const load = name => import(pathToFileURL(resolve(root, name)).href)
const {default: worker} = await load('index.js')
const {getMedia} = await load('core/anilist.js')
let cached
const port = JSON.parse(await readFile(manifest, 'utf8'))?.providers === 'all' ? 4001 : 4000
const address = '127.0.0.1:' + port

// The upstream server also exposes unfiltered providers. Only dispatch exact
// server-configured paths here. Never pass through a browser request or headers.
async function approvedRoutes() {
  const content = await readFile(manifest, 'utf8')
  if (cached?.content === content) return cached.routes
  const routes = new Map()
  const config = JSON.parse(content)
  if (!Array.isArray(config)) {
    if (Object.keys(config).length === 1 && config.providers === 'all') return nativeDiscovery
    if (Object.keys(config).join() !== 'discover') throw Error('Invalid configuration')
    const handler = discovery(config.discover)
    cached = {content, routes:handler}
    return handler
  }
  for (const row of config) {
    const id = /^anilist-([1-9]\d*)$/.exec(row.reference)?.[1]
    const {provider, key, mode} = row
    if (!id || !/^[a-z0-9]+$/.test(provider) || !/^[1-9]\d*$/.test(key) ||
        !['sub', 'dub'].includes(mode)) throw Error('Invalid playback mapping')
    const inventory = `/episodes/${provider}/${id}?map=false`
    const watch = `/watch/${provider}/${id}/${mode}/${provider}-${key}`
    if (routes.has(watch)) throw Error('Duplicate playback mapping')
    if (!routes.has(inventory)) routes.set(inventory, [])
    routes.get(inventory).push({...row, id, watch})
    routes.set(watch, [{...row, id, watch}])
  }
  cached = {content, routes}
  return routes
}

// Additional provider for reviewed Commons releases. It uses the same AniList
// identity and episode/watch envelopes as the native filtered providers.
async function commons(rows, watch) {
  const row = rows[0]
  const media = await getMedia(row.id)
  if (media.id !== Number(row.id) || media.status !== 'FINISHED' || !media.episodes)
    throw Error('Unconfirmed release')
  const released = rows.filter(item => Number(item.key) <= media.episodes &&
    Date.parse(item.released_at) <= Date.now())
  if (!watch) {
    const episodes = {sub: [], dub: []}
    for (const item of released)
      episodes[item.mode].push({id: item.watch.slice(1), number: Number(item.key), audio: item.mode})
    return {commons: {episodes}}
  }
  if (!released.length) throw Error('Unavailable')
  const streams = await Promise.all(row.sources.map(async ({url}) => {
    const file = new URL(url)
    if (file.origin !== 'https://upload.wikimedia.org' || file.username || file.password ||
        !file.pathname.startsWith('/wikipedia/commons/') || !file.pathname.endsWith('.webm')) return
    const response = await fetch(file, {method:'HEAD', redirect:'error', signal:AbortSignal.timeout(5000)}).catch(() => null)
    if (response?.ok && response.headers.get('content-type') === 'video/webm') return {url, type:'webm'}
  }))
  return {anilistId: media.id, episode: Number(row.key), audio: row.mode, streams: streams.filter(Boolean)}
}

async function requestProvider(path, signal) {
  const response = await worker.fetch(new Request('http://' + address + path, {signal}), {})
  if (!response.ok) throw Error('Provider unavailable')
  return response.json()
}

// A title shares one upstream metadata read and one provider fan-out.
const requestMapping = mappingCache()
const requestInventory = inventoryCache(nativeLoader({
  providers:async signal => (await requestProvider('/', signal)).providers,
  media:getMedia,
  mapping:requestMapping,
  episodes:async (id, names, title, metadata) => {
    const {buildFilteredEpisodesWithCache} = await load('core/episode-strategy.js')
    // Some upstream connectors initiate another AniZip call for null context.
    return buildFilteredEpisodesWithCache(id, names, title, metadata ?? {episodes:{}})
  },
}))
const requestWatch = shareWatch(requestProvider)

createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json')
  res.setHeader('Cache-Control', 'no-store')
  if (req.method !== 'GET' || req.headers.host !== address || req.headers.origin ||
      req.headers['sec-fetch-site']) {
    res.writeHead(404).end('{}')
    return
  }
  try {
    const routes = await approvedRoutes()
    if (routes === nativeDiscovery && req.url === '/health') return res.end('{"native":true}')
    const mapping = /^\/mapping\/([1-9]\d{0,9})$/.exec(req.url)
    if (routes === nativeDiscovery && mapping) {
      const data = await requestMapping(mapping[1])
      if (!data) return res.writeHead(404).end('{}')
      return res.end(JSON.stringify(data))
    }
    if (typeof routes === 'function') {
      const requestNative = path => path.startsWith('/episodes/') ? requestInventory(path, {
        complete:req.headers['x-alcor-complete'] === '1',
        onPending:() => res.setHeader('X-Alcor-Pending', '1'),
      }) : requestWatch(path)
      const result = await routes(req.url, routes === nativeDiscovery ? requestNative : requestProvider)
      if (!result) return res.writeHead(404).end('{}')
      return res.end(JSON.stringify(result))
    }
    const rows = routes.get(req.url)
    if (!rows?.some(row => Date.parse(row.released_at) <= Date.now())) return res.writeHead(404).end('{}')
    if (rows[0].provider === 'commons') {
      res.end(JSON.stringify(await commons(rows, req.url.startsWith('/watch/'))))
    } else {
      res.end(JSON.stringify(await requestProvider(req.url)))
    }
  } catch {
    res.writeHead(503).end('{}')
  }
}).listen(port, '127.0.0.1', () => console.log('ALCOR resolver listening on ' + address))
