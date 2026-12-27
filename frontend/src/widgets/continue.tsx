import {useRecent,resumeText,watchPath} from '../features/playback/library'
import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { useBackend } from '../shared/api/backend'
import { mediaPath } from '../shared/api/anilist'
import { useAuth } from '../shared/auth'
import { api, type Media } from '../shared/api/client'
import { t } from '../shared/content'
import { ErrorState } from '../shared/ui'

type ContinueItem = { session_id:string;version:number;media:Media;summary:{next_key:string|null;caught_up:boolean} }
function ContinueQueue({type}:{type:'anime'|'manga'}) {
  const {userId}=useAuth()
  const {ready}=useBackend()
  const query=useQuery({queryKey:['private',userId,'continue',type],enabled:Boolean(userId&&ready),queryFn:({signal})=>api<ContinueItem[]>(`/me/continue-${type==='anime'?'watching':'reading'}`,{signal,accountId:userId!})})
  const recent=useRecent(type==='anime')
  if(!userId||!ready||query.isPending) return null
  if(query.error) return <ErrorState error={query.error} retry={()=>{void query.refetch()}}/>
  const positions=(recent.data??[]).filter((r,i,all)=>r.position_seconds>0&&r.position_seconds<r.duration_seconds&&all.findIndex(v=>v.media_id===r.media_id)===i)
  if(!query.data.length&&!positions.length)return null
  return <section className="home-section"><div className="section-heading"><h2>{t(type==='anime'?'tracking.continueWatching':'tracking.continueReading')}</h2></div><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{positions.map(row=><Link key={row.media_id} to={watchPath(row.reference,row.episode_key)} className="flex min-h-24 items-center gap-4 rounded border border-line p-3"><div><p className="text-sm font-medium">{row.title}</p><p className="mt-2 text-xs text-muted">{t('media.episodeLabel',{number:row.episode_key})} ? {t('playback.resume',{time:resumeText(row)})}</p></div></Link>)}{query.data.filter(item=>!positions.some(row=>row.media_id===item.media.id)).map(item=><Link key={item.session_id} to={mediaPath(item.media)} className="flex min-h-24 items-center gap-4 rounded border border-line p-3">{item.media.image_url&&<img src={item.media.image_url} alt="" width={48} height={72} className="h-18 w-12 rounded object-cover"/>}<div><p className="text-sm font-medium">{item.media.title}</p><p className="mt-2 text-xs text-muted">{item.summary.caught_up?t('tracking.caughtUp'):t('tracking.nextUnresolved',{label:item.summary.next_key!})}</p></div></Link>)}</div></section>
}
export function ContinueSections(){return <><ContinueQueue type="anime"/><ContinueQueue type="manga"/></>}
