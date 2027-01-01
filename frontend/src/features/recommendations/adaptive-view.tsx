import {listedFirst,useListings} from './availability'
import {useLayoutEffect,useRef,useState} from 'react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import {MediaGrid} from '../../entities/media'
import {ApiError} from '../../shared/api/client'
import {useBackend} from '../../shared/api/backend'
import {useAuth} from '../../shared/auth'
import {t} from '../../shared/content'
import {Button,ErrorState,Loading} from '../../shared/ui'
import {CardActions,CardStatus} from '../library/actions'
import {usePreferences} from '../preferences'
import type {DiscoveryMode} from '../catalogue/policy'
import {adaptiveEnabled,readAdaptivePage,readAdaptiveStatus,rebuildAdaptive,writeAdaptiveControl,type AdaptiveMediaType} from './adaptive-client'

function OwnedAdaptiveShelf({owner,type,mode}:{owner:string;type:AdaptiveMediaType;mode:DiscoveryMode}){
  const {userId}=useAuth(),{ready}=useBackend(),queries=useQueryClient(),preferences=usePreferences()
  const ids=useListings(type)
  const account=useRef(userId)
  const [cursor,setCursor]=useState<string|null>(null)
  useLayoutEffect(()=>{account.current=userId;return()=>{account.current=null}},[userId])
  const status=useQuery({queryKey:['private',owner,'adaptive-status',type],enabled:ready,
    queryFn:({signal})=>readAdaptiveStatus(owner,type,signal),staleTime:0,retry:false,
    refetchInterval:query=>query.state.data?.status==='pending'?2000:false,refetchIntervalInBackground:false})
  const page=useQuery({queryKey:['private',owner,'adaptive-feed',type,mode,preferences.data?.version,status.data?.model_revision,cursor],
    enabled:ready&&status.data?.enabled===true&&status.data.status==='ready',
    queryFn:({signal})=>readAdaptivePage(owner,{media_type:type,mode,cursor},signal),staleTime:0,retry:false})
  const control=useMutation({networkMode:'always',retry:false,
    mutationFn:async(action:'enable'|'disable'|'rebuild')=>{
      if(account.current!==owner||status.data===undefined)throw new ApiError(401,'UNAUTHORIZED')
      if(action==='rebuild')return rebuildAdaptive(owner,type,status.data.version??0)
      return writeAdaptiveControl(owner,type,{enabled:action==='enable',expected_version:status.data.version??0,acknowledge_rating_use:action==='enable'})
    },onSuccess:result=>{if(account.current!==owner)return;setCursor(null)
      queries.setQueryData(['private',owner,'adaptive-status',type],result)
      void queries.cancelQueries({queryKey:['private',owner,'adaptive-feed']})
      queries.removeQueries({queryKey:['private',owner,'adaptive-feed']})
      void queries.invalidateQueries({queryKey:['private',owner,'adaptive-status',type]})
    },onError:()=>{if(account.current===owner)void status.refetch()}})
  if(!ready||status.isPending)return null
  if(status.error)return <section className="home-section"><h2>{t('adaptive.title')}</h2><ErrorState error={status.error} retry={()=>{void status.refetch()}}/></section>
  if(!status.data?.available)return null
  const learning=status.data
  const reset=()=>{setCursor(null);void status.refetch();void queries.invalidateQueries({queryKey:['private',owner,'adaptive-feed']})}
  return <section className="home-section" aria-label={t('adaptive.title')}>
    <div className="section-heading"><h2>{t('adaptive.title')}</h2></div>
    <p className="browse-description">{t('adaptive.description')}</p>
    {control.error&&<ErrorState error={control.error}/>}
    {!learning.enabled?<><p className="browse-description">{t('adaptive.consent')}</p><Button disabled={control.isPending} onClick={()=>control.mutate('enable')}>{t('adaptive.enable')}</Button></>:<>
      <p className="browse-description" aria-live="polite">{t(
        learning.status==='pending'?'adaptive.pending':learning.status==='failed'?'adaptive.failed':learning.status==='insufficient'?'adaptive.insufficient':'adaptive.ready',
        {count:learning.covered_ratings??0,waiting:learning.waiting_for_features??0,minimum:learning.minimum_ratings??10})}</p>
      <div className="flex flex-wrap gap-3">
        <Button variant="secondary" disabled={control.isPending} onClick={()=>control.mutate('disable')}>{t('adaptive.disable')}</Button>
        {learning.status==='failed'&&<Button variant="secondary" disabled={control.isPending} onClick={()=>control.mutate('rebuild')}>{t('common.retry')}</Button>}
        <Button variant="ghost" disabled={page.isFetching} onClick={reset}>{t('adaptive.refresh')}</Button>
      </div>
      {learning.status==='ready'&&(page.isFetching?<Loading variant="shelf"/>:page.error?<ErrorState error={page.error} retry={reset}/>:page.data?.status==='ready'?<>
        {page.data.items?.length?<div className="browse-rail" role="region" aria-label={t('adaptive.title')} tabIndex={0}>
          <MediaGrid items={listedFirst(page.data.items,ids).map(item=>item.media)} actions={media=><CardActions media={media}/>} context={media=><CardStatus media={media}/>}/>
        </div>:<p className="browse-description">{t('adaptive.empty')}</p>}
        {page.data.partial&&<p className="browse-description">{t('adaptive.partial')}</p>}
        {page.data.next_cursor&&<Button variant="secondary" onClick={()=>setCursor(page.data!.next_cursor!)}>{t('adaptive.next')}</Button>}
      </>:<p className="browse-description">{t('adaptive.unavailable')}</p>)}
    </>}
  </section>
}

export function AdaptiveShelf({type,mode}:{type:AdaptiveMediaType;mode:DiscoveryMode}){
  const {userId}=useAuth()
  return adaptiveEnabled()&&userId?<OwnedAdaptiveShelf key={`${userId}:${type}:${mode}`} owner={userId} type={type} mode={mode}/>:null
}
