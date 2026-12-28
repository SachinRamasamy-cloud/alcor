import {it,expect} from 'vitest'
import {fromAniList} from '../../shared/api/anilist'
import {trailerSource} from './source'

it('keeps schedule, episode duration and streaming media separate',()=>{
  const anime=fromAniList({id:1,title:{english:'Cowboy Bebop'},type:'ANIME',duration:24,
    trailer:{site:'youtube',id:'EL-D9LrFJd4'},startDate:{year:1998,month:4,day:3},
    nextAiringEpisode:{airingAt:1800000000,episode:4}})
  expect(anime).toMatchObject({duration:24,start_date:'1998-04-03',next_airing_episode:4,next_airing_at:'2027-01-15T08:00:00.000Z'})
  expect(trailerSource(anime)?.embed).toBe('https://www.youtube-nocookie.com/embed/EL-D9LrFJd4')
  expect(trailerSource(anime,'anilist-1,anilist-99')?.direct).toBe('/trailers/anilist-1.mp4')
})
it('ignores unknown sites, paths, unapproved files and incomplete dates',()=>{
  const anime=fromAniList({id:2,title:{},type:'ANIME',startDate:{year:1980}})
  expect(anime.start_date).toBeNull()
  expect(trailerSource({...anime,trailer:{site:'youtube',id:'../bad'}})).toBeNull()
  expect(trailerSource({...anime,trailer:{site:'other',id:'EL-D9LrFJd4'}},'anilist-20')).toBeNull()
})
