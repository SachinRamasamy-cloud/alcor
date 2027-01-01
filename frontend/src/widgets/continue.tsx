import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useEpisodes, useMedia } from '../features/catalogue'
import { useRecent, resumeText, watchPath, type Saved } from '../features/playback/library'
import { useBackend } from '../shared/api/backend'
import { mediaPath } from '../shared/api/anilist'
import { useAuth } from '../shared/auth'
import { api, type Media } from '../shared/api/client'
import { t } from '../shared/content'
import { ErrorState } from '../shared/ui'

type ContinueItem = { session_id:string;version:number;media:Media;summary:{next_key:string|null;caught_up:boolean} }

function ContinueVideoCard({ row }: { row: Saved }) {
  const link=useRef<HTMLAnchorElement>(null)
  const [near,setNear]=useState(()=>typeof IntersectionObserver==='undefined')
  useEffect(()=>{
    if(near||!link.current)return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting))setNear(true)
    },{rootMargin:'240px 120px'})
    observer.observe(link.current)
    return ()=>observer.disconnect()
  },[near])
  const media = useMedia('anime', row.reference, near)
  const episodes = useEpisodes(row.reference, near&&Boolean(media.data))
  const [failed, setFailed] = useState<string[]>([])
  const episode = episodes.data?.data.find(item => item.key === row.episode_key)
  const candidates = [episode?.image_url, media.data?.banner_url, media.data?.image_url].filter((url): url is string => Boolean(url && !failed.includes(url)))
  const thumbnail = candidates[0]
  const percent = row.duration_seconds > 0 ? Math.min(100, Math.max(0, (row.position_seconds / row.duration_seconds) * 100)) : 0
  const episodeTitle = episode?.title && episode.title !== row.title ? episode.title : null
  return <Link ref={link} to={watchPath(row.reference, row.episode_key)} className="continue-card">
    <div className="continue-thumb">
      {thumbnail && <img src={thumbnail} alt="" loading="lazy" referrerPolicy="no-referrer" onError={() => setFailed(previous => [...previous, thumbnail])} />}
      <span className="continue-play" aria-hidden="true"><Play size={18} fill="currentColor" /></span>
      <span className="continue-progress" aria-hidden="true"><span style={{ width: `${percent}%` }} /></span>
    </div>
    <div className="continue-copy">
      <p className="continue-title">{row.title}</p>
      <p className="continue-meta">{t('media.episodeLabel', { number: row.episode_key })}{episodeTitle ? ` · ${episodeTitle}` : ''}</p>
      <p className="continue-resume">{t('playback.resume', { time: resumeText(row) })}</p>
    </div>
  </Link>
}

function ContinueWatching() {
  const { userId } = useAuth()
  const { ready } = useBackend()
  const recent = useRecent(true)
  if (!userId || !ready || recent.isPending || recent.error) return null
  const positions = (recent.data ?? []).filter((r, i, all) => r.position_seconds > 0 && r.position_seconds < r.duration_seconds && all.findIndex(v => v.media_id === r.media_id) === i)
  if (!positions.length) return null
  return <section className="home-section continue-section">
    <div className="section-heading"><h2>{t('tracking.continueWatching')}</h2></div>
    <div className="continue-rail" role="region" aria-label={t('tracking.continueWatching')} tabIndex={0}>
      {positions.map(row => <ContinueVideoCard key={row.media_id} row={row} />)}
    </div>
  </section>
}

function ContinueReading() {
  const { userId } = useAuth()
  const { ready } = useBackend()
  const query = useQuery({ queryKey: ['private', userId, 'continue', 'manga'], enabled: Boolean(userId && ready), queryFn: ({ signal }) => api<ContinueItem[]>('/me/continue-reading', { signal, accountId: userId! }) })
  if (!userId || !ready || query.isPending) return null
  if (query.error) return <ErrorState error={query.error} retry={() => { void query.refetch() }} />
  if (!query.data.length) return null
  return <section className="home-section">
    <div className="section-heading"><h2>{t('tracking.continueReading')}</h2></div>
    <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {query.data.map(item => <Link key={item.session_id} to={mediaPath(item.media)} className="flex min-h-24 items-center gap-4 rounded border border-line p-3">
        {item.media.image_url && <img src={item.media.image_url} alt="" width={48} height={72} className="h-18 w-12 rounded object-cover" />}
        <div><p className="text-sm font-medium">{item.media.title}</p><p className="mt-2 text-xs text-muted">{item.summary.caught_up ? t('tracking.caughtUp') : t('tracking.nextUnresolved', { label: item.summary.next_key! })}</p></div>
      </Link>)}
    </div>
  </section>
}

export function ContinueSections() { return <><ContinueWatching /><ContinueReading /></> }
