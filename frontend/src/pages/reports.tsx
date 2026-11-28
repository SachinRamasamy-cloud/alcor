import { usePreferences } from '../features/preferences'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../shared/api/client'
import type { components } from '../shared/api/schema'
import { useAuth } from '../shared/auth'
import { useFeedback } from '../shared/feedback'
import { t,type MessageKey } from '../shared/content'
import { Button, ErrorState, InfiniteBatch, InfinitePages, Loading } from '../shared/ui'
import {nextPosition,type InfiniteControls,type PagePosition} from '../shared/ui/infinite-list'
import {useBackend} from '../shared/api/backend'
import { PersonalNav } from '../widgets/personal-nav'

const actions:Record<string,MessageKey>={
  'library.added':'reports.added','library.updated':'reports.updated','library.details':'reports.details','library.removed':'reports.removed','wishlist.removed':'reports.wishlistRemoved',
  'tracking.started':'reports.started','tracking.progress':'reports.progress','tracking.completed_assertion':'reports.completed','tracking.targets_added':'reports.targets','tracking.unit_details':'reports.unitDetails',
  'collection.created':'reports.collectionCreated','collection.renamed':'reports.collectionRenamed','collection.deleted':'reports.collectionDeleted','collection.item_saved':'reports.collectionItem','collection.item_removed':'reports.collectionRemoved','undo.applied':'reports.undone',
}
function Guest(){const {requireSignIn}=useAuth();return <div className="state-box"><p>{t('auth.library')}</p><Button onClick={()=>requireSignIn()}>{t('nav.signIn')}</Button></div>}
export function HistoryPage(){
  const {userId}=useAuth()
  const [params]=useSearchParams(),{ready}=useBackend()
  const preferences=usePreferences()
  const queries=useQueryClient(),notify=useFeedback()
  const undo=useMutation({mutationFn:({id,version}:{id:string;version:number})=>api(`/me/actions/${id}/undo`,{method:'POST',accountId:userId!,body:JSON.stringify({expected_version:version})}),onSuccess:()=>notify(t('reports.undoSuccess')),onError:(error:Error)=>notify(error.message),onSettled:()=>{void queries.invalidateQueries({queryKey:['private',userId]})}})
  const date=(value:string)=>new Intl.DateTimeFormat('en',{dateStyle:'medium',timeStyle:'short',timeZone:preferences.data?.data.timezone??'UTC'}).format(new Date(value))
  return <div className="shell page-body personal-page"><PersonalNav/><div className="page-heading"><h1>{t('reports.history')}</h1></div>{!userId?<Guest/>:<><p className="mb-5 text-xs text-muted">{t('reports.recordedDates')}</p><InfinitePages layout="list" key={JSON.stringify([userId,ready,params.toString()])} initial={{page:Number(params.get('page'))||1,cursor:params.get('cursor')??''}}>{(position,controls)=><HistoryBatch params={params} position={position} controls={controls} date={date} busy={undo.isPending} onUndo={(id,version)=>undo.mutate({id,version})}/>}</InfinitePages></>}</div>
}
function HistoryBatch({params,position,controls,date,busy,onUndo}:{params:URLSearchParams;position:PagePosition;controls:InfiniteControls<PagePosition>;date:(value:string)=>string;busy:boolean;onUndo:(id:string,version:number)=>void}){
  const {userId}=useAuth(),request=new URLSearchParams(params)
  request.delete('cursor');request.delete('page');if(position.cursor)request.set('cursor',position.cursor);else request.set('page',String(position.page))
  const query=useQuery({queryKey:['private',userId,'history',request.toString()],enabled:Boolean(userId),queryFn:({signal})=>api<components['schemas']['HistoryPage']>(`/me/history?${request}`,{signal,accountId:userId!}),retry:false})
  return <InfiniteBatch items={query.data?.data} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={query.data?nextPosition(query.data,position):null} controls={controls} identity={item=>item.id} variant="history" empty={<p>{t('reports.noHistory')}</p>}>
    {items=><ol className="divide-y divide-line">{items.map(item=><li key={item.id} className="flex flex-wrap items-center gap-4 py-5"><div className="mr-auto"><p className="text-sm font-medium">{t(actions[item.action]??'reports.activity')}</p>{item.title&&<p className="mt-2 text-sm text-muted">{item.title}</p>}<time className="mt-2 block text-xs text-muted" dateTime={item.occurred_at}>{date(item.occurred_at)}</time></div>{item.undone?<span className="text-xs text-muted">{t('reports.undone')}</span>:item.can_undo&&item.expected_version!==null&&<Button variant="secondary" disabled={busy} onClick={()=>onUndo(item.id,item.expected_version!)}>{t('reports.undo')}</Button>}</li>)}</ol>}</InfiniteBatch>
}
export function StatisticsPage(){
  const {userId}=useAuth()
  const stats=useQuery({queryKey:['private',userId,'statistics'],enabled:Boolean(userId),queryFn:({signal})=>api<components['schemas']['StatisticsRead']>('/me/statistics',{signal,accountId:userId!})})
  const number=(value:number)=>new Intl.NumberFormat('en',{maximumFractionDigits:2}).format(value)
  const metrics:[MessageKey,number|null][] = stats.data ? [
    ['reports.titles',stats.data.library.titles],['reports.everCompleted',stats.data.library.ever_completed],['reports.inProgress',stats.data.library.in_progress],['reports.planned',stats.data.library.planned],['reports.favorites',stats.data.library.favorites],['reports.averageRating',stats.data.library.average_rating],['reports.uniqueEpisodes',stats.data.progress.unique_episodes],['reports.uniqueChapters',stats.data.progress.unique_chapters],['reports.watchingEvents',stats.data.progress.watching_events],['reports.readingEvents',stats.data.progress.reading_events],['reports.skipped',stats.data.progress.skipped],['reports.repeats',stats.data.repeat_sessions],
  ]:[]
  return <div className="shell page-body personal-page"><PersonalNav/><div className="page-heading"><h1>{t('reports.statistics')}</h1></div>{!userId?<Guest/>:stats.isPending?<Loading variant="statistics"/>:stats.error?<ErrorState error={stats.error} retry={()=>{void stats.refetch()}}/>:<><p className="mb-6 text-sm text-muted">{t('reports.evidence')}</p><dl className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{metrics.map(([label,value])=><div key={label} className="rounded border border-line p-5"><dt className="text-xs text-muted">{t(label)}</dt><dd className="mt-4 text-2xl font-medium tabular-nums">{value===null?t('media.notAvailable'):number(value)}</dd></div>)}</dl><section className="my-10"><h2 className="text-xl font-medium">{t('reports.genres')}</h2><table className="mt-5 w-full max-w-xl text-left text-sm"><thead><tr><th className="py-3 font-medium">{t('catalogue.genre')}</th><th className="py-3 font-medium">{t('reports.titles')}</th></tr></thead><tbody>{stats.data.genres.map(group=><tr className="border-t border-line" key={group.name}><td className="py-3">{group.name}</td><td>{number(group.count)}</td></tr>)}</tbody></table></section><p className="text-sm text-muted">{t('reports.durationUnknown')}</p><Link className="subtle-link" to="/library">{t('nav.library')}</Link></>}</div>
}
