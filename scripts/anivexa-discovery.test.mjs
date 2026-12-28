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
