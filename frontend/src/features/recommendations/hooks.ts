import {useLayoutEffect,useRef} from 'react'
import {ALGORITHM_VERSION} from '../../core/recommendations/contracts'
import {contextFingerprint,normalizeFilters} from '../../core/recommendations/context'
import {candidateReferences,readCandidateState} from './candidate-state'
import {storeContinuation,type Continuation} from './cursor-cache'
import {useInfiniteQuery,useQuery,useQueryClient} from '@tanstack/react-query'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'
import {ApiError,type Media} from '../../shared/api/client'
import {aniCatalogue,aniRecommendations,mergeRecommendationWindows,type RecommendationWindow} from '../../shared/api/anilist'
import {sourceFilterParams} from '../catalogue/custom-filters'
import type {DiscoveryMode} from '../catalogue/policy'
import {loadFeed,type FeedCursor,type FeedKind,type FeedPage} from './feed'

export type RecommendationPage=FeedPage&{nextCursor:string|null}
type RecommendationOptions={
  kind:FeedKind;type:'anime'|'manga';mode:DiscoveryMode;filters:URLSearchParams;seeds?:Media[];knownFavorites?:Media[];
  preferenceVersion?:number;favoriteVersion?:number;favoriteCursor?:string;enabled?:boolean;token?:string;
}
function useRecommendationSource({kind,type,mode,filters,seeds=[],knownFavorites=[],preferenceVersion=0,favoriteVersion=0,favoriteCursor='',enabled=true}:RecommendationOptions){
  const {userId}=useAuth(),{ready}=useBackend(),queries=useQueryClient()
  const account=useRef(userId)
  useLayoutEffect(()=>{account.current=userId;return()=>{account.current=null}},[userId])
  const normalized=new URLSearchParams(normalizeFilters(filters))
  const context={algorithm:ALGORITHM_VERSION,kind,type,mode,filters:normalized.toString(),seeds:seeds.map(seed=>seed.id),preferenceVersion,favoriteVersion,favoriteCursor}
  const fingerprint=contextFingerprint({owner:userId,...context,filters:normalized}),scope=userId?['private',userId]:['public','guest']
  const available=userId?ready:kind==='similar'
  const resolveToken=(token:string)=>{
    const continuation=token?queries.getQueryData<Continuation>([...scope,'recommendation-cursors',token]):undefined
    if(token&&(!continuation||continuation.context!==fingerprint))throw new ApiError(422,'INVALID_CURSOR')
    return continuation?.cursor
  }
  const fetchPage=async(signal:AbortSignal,cursor?:FeedCursor):Promise<FeedPage>=>{
      if(!available)throw new ApiError(503,'BACKEND_WAKING')
      const assertOwner=()=>{signal.throwIfAborted();if(account.current!==userId)throw new ApiError(401,'UNAUTHORIZED')}
      assertOwner()
      const source=async(page:number,activeSeeds?:number[])=>{
        if(kind==='taste'){
          const params=sourceFilterParams(normalized);params.delete('mode');params.set('cursor',String(page))
          return queries.fetchQuery({queryKey:['public','anilist','recommendation-catalogue',type,params.toString()],staleTime:300000,retry:false,
            queryFn:async({signal:publicSignal}):Promise<RecommendationWindow>=>{const result=await aniCatalogue(`/${type}`,params,publicSignal);return {items:result.data.map(media=>({media,origins:[],ratings:{}})),hasMore:result.has_more}}})
        }
        const ids=activeSeeds??seeds.map(seed=>Number(seed.source_ids?.anilist))
        if(ids.some(id=>!Number.isSafeInteger(id)||id<1))throw new ApiError(503,'RECOMMENDATIONS_UNAVAILABLE')
        const key=(id:number)=>['public','anilist','recommendation-edge',type,id,page]
        const fresh=(id:number)=>{const state=queries.getQueryState<RecommendationWindow>(key(id));return state?.data&&Date.now()-state.dataUpdatedAt<300000?state.data:undefined}
        const missing=ids.filter(id=>!fresh(id))
        if(missing.length){
          const batch=await queries.fetchQuery({queryKey:[...scope,'recommendation-source-batches',type,missing.join(','),page],staleTime:300000,retry:false,
            queryFn:({signal:batchSignal})=>aniRecommendations(missing,type,page,batchSignal)})
          signal.throwIfAborted()
          for(const id of missing){const window=batch.seedWindows?.[String(id)];if(!window)throw new ApiError(503,'UPSTREAM_UNAVAILABLE');queries.setQueryData(key(id),window)}
        }
        return mergeRecommendationWindows(ids.map(id=>queries.getQueryData<RecommendationWindow>(key(id))!))
      }
      const result=await loadFeed({source,filters:normalized,mode,owner:userId,signal,cursor,knownFavorites:[...knownFavorites,...seeds],recommendation:true,
        readState:async(items,selectedMode,owner,_readSignal,recommendation)=>{
          assertOwner()
          const refs=candidateReferences(items)
          const state=await queries.fetchQuery({queryKey:['private',owner,'candidate-state',selectedMode,kind,preferenceVersion,refs],staleTime:30000,retry:false,
            queryFn:({signal:stateSignal})=>readCandidateState(items,selectedMode,owner,stateSignal,recommendation,kind)})
          assertOwner()
          if(state.preferences_version!==preferenceVersion)throw new ApiError(409,'RECOMMENDATION_CONTEXT_CHANGED')
          for(const item of state.items){
            const media=items.find(media=>media.media_type===item.media_type&&media.source_ids?.anilist===item.external_id)
            if(media){
              const feedbackKey=['private',owner,'recommendation-feedback',media.id]
              const previous=queries.getQueryData<{version:number}>(feedbackKey)
              if(!previous||previous.version<=item.feedback_version)queries.setQueryData(feedbackKey,{media_id:item.canonical_id,dismissed:item.dismissed,version:item.feedback_version,updated_at:item.feedback_updated_at,context:item.feedback_context})
            }
          }
          return state
        }})
      assertOwner()
      return result
  }
  return {queryKey:[...scope,'recommendations',kind,context],scope,fingerprint,fetchPage,resolveToken,enabled:enabled&&available,personalUnavailable:enabled&&!available}
}

export function useRecommendationFeed(options:RecommendationOptions){
  const source=useRecommendationSource(options),queries=useQueryClient(),token=options.token??''
  const query=useQuery({queryKey:[...source.queryKey,token],enabled:source.enabled,
    queryFn:async({signal}):Promise<RecommendationPage>=>{
      const result=await source.fetchPage(signal,source.resolveToken(token))
      signal.throwIfAborted()
      const nextCursor=result.next?crypto.randomUUID():null
      if(nextCursor)storeContinuation(queries,source.scope,nextCursor,{context:source.fingerprint,cursor:result.next!})
      return {...result,nextCursor}
    },staleTime:30000,retry:false})
  return {...query,personalUnavailable:source.personalUnavailable,exposureContext:source.fingerprint}
}

export function useInfiniteRecommendationFeed(options:RecommendationOptions){
  const source=useRecommendationSource(options),queries=useQueryClient(),token=options.token??''
  const queryKey=[...source.queryKey,'infinite',token]
  // Keep continuations inside the owned query. On invalidation TanStack rebuilds
  // subsequent page parameters from freshly fetched pages, in order.
  const query=useInfiniteQuery({queryKey,enabled:source.enabled,initialPageParam:null as FeedCursor|null,
    queryFn:({signal,pageParam})=>source.fetchPage(signal,pageParam??source.resolveToken(token)),
    getNextPageParam:page=>page.hasMore?page.next??undefined:undefined,
    staleTime:30000,retry:false})
  return {...query,personalUnavailable:source.personalUnavailable,exposureContext:source.fingerprint,
    restart:()=>queries.resetQueries({queryKey,exact:true})}
}
