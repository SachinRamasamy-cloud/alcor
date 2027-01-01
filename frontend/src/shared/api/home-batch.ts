import type {QueryClient} from '@tanstack/react-query'
import {aniHome, cardFields, fromAniList, normalizeShelves, publicQuery, shelfFragments,
  shelfSections, tomorrowDate, type AniMedia} from './anilist'
import {ApiError, type HomeResponse} from './client'

type WindowPage={media:AniMedia[];pageInfo:{hasNextPage:boolean}}
type Batch={anime:{media:AniMedia[]};manga:{media:AniMedia[]};genres:string[]}&Record<string,WindowPage>

// Populate exactly the public keys used by SourceShelves. Personal exclusions
// still run in useDiscoveryShelves after this public data is loaded.
export async function loadHomeBatch(client:QueryClient,member:boolean,signal:AbortSignal):Promise<HomeResponse>{
  const kinds=member?['home-highlights','home-discovery'] as const:['home-highlights'] as const
  const fragments=kinds.flatMap(kind=>shelfFragments(shelfSections(kind)))
  const query=`query AlcorHomeBatch($page: Int, $tomorrow: FuzzyDateInt) {
    anime: Page(perPage: 24) { media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${cardFields} } }
    manga: Page(perPage: 6) { media(type: MANGA, isAdult: false, sort: POPULARITY_DESC) { ${cardFields} } }
    genres: GenreCollection
    ${fragments.join('\n')}
  }`
  try{
    const result=await publicQuery<Batch>(query,{page:1,tomorrow:tomorrowDate()},signal)
    signal.throwIfAborted()
    const anime=result.anime.media.filter(m=>!m.isAdult).map(fromAniList)
    const manga=result.manga.media.filter(m=>!m.isAdult).map(fromAniList)
    const genres=result.genres.filter(g=>g!=='Hentai')
    for(const kind of kinds){
      const sections=shelfSections(kind)
      if(sections.every(({key})=>Array.isArray(result[key]?.media)&&typeof result[key]?.pageInfo?.hasNextPage==='boolean')){
        client.setQueryData(['public','anilist','shelf-window',kind,1],normalizeShelves(sections,result))
      }
    }
    return {featured:anime[0]??null,anime,manga,genres,is_fixture:false,is_partial:true}
  }catch(error){
    signal.throwIfAborted()
    // A provider query-complexity rejection must not take down the homepage.
    if(error instanceof ApiError&&error.code!=='UPSTREAM_UNAVAILABLE')throw error
    return aniHome(signal)
  }
}
