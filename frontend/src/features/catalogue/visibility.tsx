import {createContext,useContext,useLayoutEffect,useState,type ReactNode} from 'react'
import {useIsFetching,useQuery,useQueryClient} from '@tanstack/react-query'
import {retryAccountRead} from '../../shared/api/read-retry'
import type {Media} from '../../shared/api/client'
import {providerKey} from '../../core/recommendations/identity'
import {sameTitle} from '../../shared/api/identity'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'
import {t} from '../../shared/content'
import {Button} from '../../shared/ui'
import {exclusions} from './personal-page'
import type {DiscoveryMode} from './policy'

export function discoveryLink(to:string,mode:DiscoveryMode){
  const [path,query]=to.split('?'),params=new URLSearchParams(query)
  params.set('mode',mode)
  return `${path}?${params}`
}
export function visibleTitles(items:Media[],excluded:string[]):Media[]{
  return items.filter((item,index)=>!excluded.includes(providerKey(item))&&!items.slice(0,index).some(previous=>sameTitle(previous,item)))
}
// Public candidates stay public. Only the read-only eligibility overlay is private.
export function useDiscoveryVisibility(items:Media[],mode:DiscoveryMode,home=false){
  const {userId}=useAuth(),{ready}=useBackend()
  const personal=Boolean(userId&&mode!=='all'),enabled=personal&&ready&&items.length>0
  const references=items.map(item=>`${item.media_type}:${item.source_ids?.anilist}:${item.source_ids?.mal??''}`).sort().join(',')
  const query=useQuery({queryKey:['private',userId,'discovery-exclusions',mode,references],enabled,
    queryFn:({signal})=>exclusions(items,mode,userId!,signal),staleTime:30000,retry:false,
    refetchInterval:q=>home&&q.state.errorUpdateCount===1&&q.state.error&&retryAccountRead(0,q.state.error)?3000:false})
  // Never blank a visible public shelf while its first owned read recovers.
  // A fresh, healthy session still waits for its initial exclusions.
  const [fallback,setFallback]=useState<string|null|undefined>(undefined)
  const unavailable=personal&&(!ready||Boolean(query.error))
  const recovering=home&&enabled&&query.isPending&&(fallback===userId||fallback===null)
  const fallbackOwner=home&&items.length&&(!userId||unavailable||recovering)?userId:undefined
  if(fallbackOwner!==fallback)setFallback(fallbackOwner)
  const pending=enabled&&query.isPending&&!recovering
  // The existing in-memory entry is scoped to the account, mode and exact
  // candidate set. Auth teardown removes all private entries on account change.
  const cached=enabled||home&&personal?query.data:undefined
  const visible=pending||!home&&enabled&&query.error?[]:visibleTitles(items,cached??[])
  return {items:visible,pending,unavailable:unavailable||recovering,personal,refetch:query.refetch}
}
const HomeNoticeContext=createContext<React.Dispatch<React.SetStateAction<number>>|null>(null)
export function useHomeNotices(){return useContext(HomeNoticeContext)!==null}

export function HomeNotices({children}:{children:ReactNode}){
  const {userId}=useAuth(),backend=useBackend(),queries=useQueryClient()
  const [reports,setReports]=useState(0)
  const reading=useIsFetching({queryKey:['private',userId,'discovery-exclusions']})
  const checking=backend.checking||backend.ready&&reading>0
  function retry(){
    if(!backend.ready)return backend.retry()
    void queries.refetchQueries({type:'active',queryKey:['private',userId,'discovery-exclusions'],
      predicate:query=>query.state.status==='error'})
  }
  // Layout already supplies the global offline message and retry button.
  return <>
    {!!userId&&backend.phase!=='offline'&&reports>0&&(checking?
      <p className="coverage-note" role="status">{t('discovery.checkingHistory')}</p>:
      <DiscoveryNotice unavailable refetch={retry}/>)}
    <HomeNoticeContext.Provider value={setReports}>{children}</HomeNoticeContext.Provider>
  </>
}

export function DiscoveryNotice({unavailable,refetch}:{unavailable:boolean;refetch:()=>unknown}){
  const report=useContext(HomeNoticeContext)
  useLayoutEffect(()=>{
    if(!report||!unavailable)return
    report(n=>n+1)
    return ()=>report(n=>n-1)
  },[report,unavailable])
  if(report)return null
  return unavailable?<div className="coverage-note" role="status"><p>{t('discovery.filterUnavailable')}</p><Button variant="secondary" onClick={()=>{void refetch()}}>{t('common.retry')}</Button></div>:null
}
