import type {InfiniteData} from '@tanstack/react-query'
import type {Media} from '../../shared/api/client'
import type {FeedPage} from './feed'

export type RecommendationCache = FeedPage | InfiniteData<FeedPage>

// Confirmed writes must update shelves and every loaded infinite-feed page.
// Other queries under the recommendations prefix (such as seeds) stay intact.
export function filterRecommendationCache(previous:RecommendationCache|undefined,include:(media:Media)=>boolean):RecommendationCache|undefined{
  if(!previous)return previous
  if('items' in previous&&Array.isArray(previous.items))return {...previous,items:previous.items.filter(item=>include(item.media))}
  if('pages' in previous&&Array.isArray(previous.pages))return {...previous,pages:previous.pages.map(page=>({...page,items:page.items.filter(item=>include(item.media))}))}
  return previous
}
