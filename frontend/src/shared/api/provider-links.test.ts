import {expect,it} from 'vitest'
import {providerLinks} from './provider-links'

const anime={id:20,idMal:20,type:'ANIME' as const,isAdult:false,title:{},status:'FINISHED'}
const episode={site:'Crunchyroll',title:'Episode 1 - Pilot',url:'http://www.crunchyroll.com/watch/GYK5PJV7R/pilot'}
it('discovers provider pages without registrations and isolates titles',()=>{
  const data={...anime,streamingEpisodes:[episode,episode],externalLinks:[
    {type:'STREAMING',site:'Netflix',url:'https://www.netflix.com/title/70205012'},
    {type:'INFO',site:'Netflix',url:'https://www.netflix.com/title/123'}]}
  expect(providerLinks(data,'anilist-20')).toEqual([
    {site:'Netflix',url:'https://www.netflix.com/title/70205012'},
    {...episode,url:episode.url.replace('http:','https:')}])
  expect(providerLinks(data,'mal-20')).toHaveLength(2)
  expect(providerLinks(data,'anilist-21')).toEqual([])
  expect(providerLinks({...data,status:'NOT_YET_RELEASED'},'anilist-20')).toEqual([])
  expect(providerLinks({...data,isAdult:true},'anilist-20')).toEqual([])
})
it('rejects malformed, spoofed, indirect and private destinations',()=>{
  const urls=['https://www.crunchyroll.com.evil.test/watch/foo','https://www.crunchyroll.com@localhost/watch/x','javascript:alert(1)',episode.url+'?token=x','https://www.crunchyroll.com/redirect/evil','https://www.crunchyroll.com/watch/../bad']
  expect(providerLinks({...anime,streamingEpisodes:urls.map(url=>({...episode,url}))},'anilist-20')).toEqual([])
})

it('does not invent links for an unlisted anime or transfer them to another type',()=>{
  expect(providerLinks(anime,'anilist-20')).toEqual([])
  expect(providerLinks({...anime,type:'MANGA',streamingEpisodes:[episode]},'anilist-20')).toEqual([])
  expect(providerLinks({...anime,streamingEpisodes:[{...episode,site:'Netflix'}]},'anilist-20')).toEqual([])
})
