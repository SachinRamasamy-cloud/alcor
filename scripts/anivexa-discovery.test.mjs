import {test} from 'node:test'
import assert from 'node:assert/strict'
import {discovery} from './anivexa-discovery.mjs'

const rule = {provider:'video', mode:'sub', audio:'ja', directory:'https://media.example/shows/'}
const list = '/episodes/video/1535?map=false'
const watch = '/watch/video/1535/sub/video-1'

test('only exact, released, unique episodes can reach watch', async () => {
  const handler = discovery([rule])
  const episode = {number:1, audio:'sub', airDate:'2020-01-01', id:watch.slice(1)}
  const items = [episode]
  const calls = []
  const video = {type:'mp4', url:rule.directory+'1.mp4'}
  const request = async path => {
    calls.push(path)
    if (path === list) return {video:{episodes:{sub:items, dub:items}}}
    assert.equal(path, watch)
    return {anilistId:1535, episode:1, audio:'sub', streams:[
      video, {...video, headers:{test:'private'}}, {...video, referer:'private'},
      {...video, key:'private'}, {...video, url:rule.directory+'../1.mp4'},
      {...video, url:'https://other.example/shows/1.mp4'}, {...video, audio:'dub'}
    ]}
  }
  for (const path of ['/episodes/1535', list+'&x=1', list.replace('video','other'),
    watch.replace('sub','dub'), watch+'?query', watch.replace('video-1','other-1')])
    assert.equal(await handler(path,request), undefined)
  assert.deepEqual(calls, [])
  const result = await handler(list,request)
  assert.deepEqual(result.video.episodes, {sub:[{...episode, number:'1'}]})
  assert.deepEqual(calls,[list])
  assert.deepEqual((await handler(watch,request)).streams,[{...video,audio:'sub'}])
  calls.length = 0
  items.push(episode)
  assert.equal(await handler(watch,request),undefined)
  items.pop()
  for (const airDate of ['2999-01-01', null, 'bad']) {
    episode.airDate = airDate
    assert.equal(await handler(watch,request),undefined)
  }
  assert.ok(calls.every(call => call === list))
})

test('reject ambiguous and unsafe configuration', () => {
  assert.throws(() => discovery([rule, rule]))
  for (const directory of ['http://media.example/shows/', 'https://127.0.0.1/a/',
    'https://media.example/', 'https://media.example/../', 'https://media.example/shows'])
    assert.throws(() => discovery([{...rule,directory}]))
})

test('all native providers, browser media only, no private metadata', async () => {
  const {nativeDiscovery} = await import('./anivexa-discovery.mjs')
  const url = 'https://cdn.example/video.m3u8?signature=abc'
  const request = async path => {
    if (path === '/episodes/1535') return {video:{episodes:{sub:[]}},mappings:{}}
    assert.equal(path,watch)
    const hls = {url,type:'hls',referer:'private',headers:{Referer:'private'}}
    return {anilistId:1535,episode:1,audio:'sub',streams:[
      hls,{...hls,type:'embed'},{...hls,drm:true},{...hls,url:'https://127.0.0.1/x'},
      {...hls,url:'https://user:pass@cdn.example/x'},{...hls,audio:'dub'}
    ]}
  }
  assert.deepEqual(await nativeDiscovery('/episodes/1535',request),{video:{episodes:{sub:[]}}})
  assert.deepEqual((await nativeDiscovery(watch,request)).streams,[{url,type:'hls',audio:'sub'}])
  assert.equal(await nativeDiscovery(watch+'?x',request),undefined)
})

test('native playback recognizes MIME labels and missing types without trusting embeds', async () => {
  const {nativeDiscovery} = await import('./anivexa-discovery.mjs')
  const url = 'https://cdn.example/video.WEBM?sig=x.mp4'
  const streams = ['Application/X-MPEGURL', 'application/vnd.apple.mpegurl',
    'video/mp4; codecs="avc1.42E01E"', 'WEBM', undefined, 'embed', {}, 'text/html']
    .map(type => ({url,type}))
  streams.push({url:'https://cdn.example/object?file=.mp4'})
  const result = await nativeDiscovery(watch, async () => ({anilistId:1535,episode:1,audio:'sub',streams}))
  assert.deepEqual(result.streams.map(s => s.type), ['hls','hls','mp4','webm','webm'])
  assert.ok(result.streams.every(s => s.url === url))
})

test('native adaptive and direct browser formats', async () => {
  const {nativeDiscovery} = await import('./anivexa-discovery.mjs')
  const streams = ['dash','MPD','application/dash+xml','ogg','mov','m4v','mkv','video/av1']
    .map(type => ({url:'https://cdn.example/object', type}))
  const result = await nativeDiscovery(watch, async () => ({anilistId:1535,episode:1,audio:'sub',streams}))
  assert.deepEqual(result.streams.map(s => s.type), [
    'application/dash+xml','application/dash+xml','application/dash+xml',
    'video/ogg','video/quicktime','mp4','video/x-matroska','video/av1'
  ])
})

test('native alternatives survive provider default selection without leaking embed or private fields',async()=>{
  const {nativeDiscovery}=await import('./anivexa-discovery.mjs')
  const video={url:'https://cdn.example/backup.m3u8',type:'hls',isActive:false,referer:'private'}
  const result=await nativeDiscovery(watch,async()=>({anilistId:1535,episode:1,audio:'sub',streams:[
    {...video,type:'embed',isActive:true},video,{...video,drm:true},{...video,audio:'dub'}
  ]}))
  assert.deepEqual(result.streams,[{url:video.url,type:'hls',audio:'sub'}])
})

test('overlapping watch requests share only unfinished work',async()=>{
  const {shareWatch}=await import('./anivexa-discovery.mjs')
  let count=0
  const get=shareWatch(async path=>{count++;if(path==='bad')throw Error('offline');return count})
  assert.deepEqual(await Promise.all([get(watch),get(watch),get(watch+'2')]),[1,1,2])
  assert.equal(await get(watch),3)
  await assert.rejects(get('bad'))
  await assert.rejects(get('bad'))
  assert.equal(count,5)
})

test('native mapping preserves exact UTC time and validates decimal and padded identities', async()=>{
  const {nativeDiscovery}=await import('./anivexa-discovery.mjs')
  const airDateUtc='2020-01-01T10:30:00Z'
  const list=await nativeDiscovery('/episodes/20',async()=>({demo:{episodes:{sub:[{number:1,airDateUtc}]}}}))
  assert.equal(list.demo.episodes.sub[0].airDateUtc,airDateUtc)
  for(const [suffix,episode] of [['01',1],['0',0],['1.5',1.5],['sp1','SP1']]){
    const path='/watch/demo/20/sub/demo-'+suffix
    const request=async()=>({anilistId:20,audio:'sub',episode,streams:[]})
    assert.ok(await nativeDiscovery(path,request))
    assert.equal(await nativeDiscovery(path,async()=>({...await request(),episode:9})),undefined)
    assert.equal(await nativeDiscovery(path+'/..',request),undefined)
  }
})

test('a hung worker cannot permanently poison the Alcor watch cache', async()=>{
  const {shareWatch}=await import('./anivexa-discovery.mjs')
  let signal
  const get=shareWatch(async (_,current)=>{
    if(signal)return 'recovered'
    signal=current
    return new Promise(()=>{})
  },15)
  await assert.rejects(get(watch),/timed out/)
  assert.equal(signal.aborted,true)
  assert.equal(await get(watch),'recovered')
})
