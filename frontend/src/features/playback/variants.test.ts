import {expect,it} from 'vitest'
import {mergeEpisodes} from './library'
const media={status:'RELEASING',total_units:null}
const listing={key:'1',label:'1',kind:'regular' as const,released_at:'2020-01-01T00:00:00Z',source_episode_id:'anidb:1'}
const ep={...listing,order:1,recap:false,filler:false}
it('withholds playback for duplicate keys and cross-key conflicts',()=>{
  expect(mergeEpisodes(media,[ep],[listing,listing]).playable.size).toBe(0)
  expect(mergeEpisodes(media,[ep,ep],[listing]).playable.size).toBe(0)
  expect(mergeEpisodes(media,[ep],[{...listing,key:'2',label:'2'}]).playable.size).toBe(0)
  expect(mergeEpisodes(media,[ep],[{...listing,kind:'extra'}]).playable.size).toBe(0)
})
it('rejects malformed or future inventory even without metadata',()=>{
  for(const released_at of ['unknown','2999-01-01T00:00:00Z']){
    expect(mergeEpisodes(media,[],[{...listing,released_at}]).playable.size).toBe(0)
  }
})
it('orders numbered episodes across metadata and inventory and keeps both variants on one row',()=>{
  const result=mergeEpisodes(media,[{...ep,key:'2',label:'2',source_episode_id:'anidb:2'}],[{...listing,modes:['sub','dub']}])
  expect(result.rows.map(r=>r.key)).toEqual(['1','2'])
  expect(result.rows[0]).toMatchObject({modes:['sub','dub']})
  expect([...result.playable]).toEqual(['1'])
})
