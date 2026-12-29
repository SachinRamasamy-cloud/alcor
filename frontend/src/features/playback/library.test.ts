import {expect,it} from 'vitest'
import type {Media} from '../../shared/api/client'
import {playbackReference,mergeEpisodes,watchPath} from './library'
const media={status:'FINISHED',total_units:2}
const item={key:'001',label:'1',kind:'regular' as const,released_at:'2020-01-01T00:00:00Z',source_episode_id:'anidb:1'}
it('preserves exact keys and never treats counts as sources',()=>{
  expect(mergeEpisodes(media,[],[item]).rows[0].key).toBe('001')
  const fallback=mergeEpisodes(media,[],[])
  expect(fallback.rows).toHaveLength(2)
  expect(fallback.playable.size).toBe(0)
  expect(mergeEpisodes({...media,status:'RELEASING'},[],[]).rows).toEqual([])
  expect(watchPath('mal-1','extra/1.5')).toContain('extra%2F1.5')
})
it('blocks conflicting identity and future releases',()=>{
  const ep={...item,order:1,recap:false,filler:false}
  expect(mergeEpisodes(media,[{...ep,source_episode_id:'anidb:2'}],[item]).playable.size).toBe(0)
  expect(mergeEpisodes(media,[{...ep,released_at:'2999-01-01'}],[item]).playable.size).toBe(0)
})

it('fills gaps in a finished numbered list without granting playback',()=>{
  const second={...item,key:'2',label:'2'}
  const result=mergeEpisodes(media,[],[second])
  expect(result.rows.map(row=>row.key)).toEqual(['1','2'])
  expect([...result.playable]).toEqual(['2'])
  expect(mergeEpisodes(media,[],[item]).rows.map(row=>row.key)).toEqual(['001'])
  expect(mergeEpisodes({...media,status:'RELEASING'},[],[second]).rows).toHaveLength(1)
})

it('uses the verified inventory key for padded descriptions and preserves conflicts',()=>{
  const ep={...item,order:1,recap:false,filler:false,label:'001'}
  const row={...item,key:'1'}
  expect([...mergeEpisodes(media,[ep],[row]).playable]).toEqual(['1'])
  expect(mergeEpisodes(media,[ep,{...ep,key:'1'}],[row]).playable.size).toBe(0)
})

it('maps MAL only through matching anime identifiers',()=>{
  const media={media_type:'anime',source_ids:{anilist:'20',mal:'20'}} as const satisfies Pick<Media,'source_ids'|'media_type'>
  expect(playbackReference('mal-20',media)).toBe('anilist-20')
  expect(playbackReference('mal-21',media)).toBe('mal-21')
  expect(playbackReference('anilist-1',media)).toBe('anilist-1')
})
