import { Link } from 'react-router-dom'
import { m } from 'motion/react'
import { ImageOff } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { Media } from '../../shared/api/client'
import { mediaPath } from '../../shared/api/anilist'
import { t, unitCount } from '../../shared/content'
import {useMotionReduced} from '../../shared/motion'

export function Poster({ media, priority = false }: { media: Media; priority?: boolean }) {
  const [failedSource,setFailedSource]=useState<string|null>(null)
  return media.image_url && failedSource!==media.image_url
    ? <img data-media-poster="" src={media.image_url} alt="" width="300" height="450" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} className="poster" onError={()=>setFailedSource(media.image_url!)} />
    : <div className="poster poster-empty" role="img" aria-label={t('media.noImage')}><ImageOff size={26} aria-hidden="true"/><span>{t('media.noImage')}</span></div>
}
export type CardFormat='poster'|'landscape'|'square'|'compact'
export function MediaCard({ media, actions, context, format='poster' }: { format?:CardFormat; media: Media; actions?: ReactNode; context?:ReactNode }) {
  const titleId=useId()
  const reduced=useMotionReduced()
  return <m.article initial={reduced?false:{y:6}} animate={{y:0}} transition={{duration:reduced?0:.22,ease:'easeOut'}} data-media-source="" className="media-card" data-card={format} aria-labelledby={titleId}><m.div className="poster-wrap" whileHover={reduced?undefined:{ scale: 1.02 }} transition={{ duration: .16 }}>
    <Link to={mediaPath(media)} aria-label={t('media.open', { title: media.title })}><Poster media={format==='landscape'&&media.banner_url?{...media,image_url:media.banner_url}:media} /></Link>
    {media.score!=null&&<span className="score-pill" aria-label={media.source?.name?t('media.cardScore',{source:media.source.name,score:media.score}):t('media.sourceScore')}>{media.score.toFixed(1)}</span>}
  </m.div><div className="card-body"><Link id={titleId} to={mediaPath(media)} className="card-title" title={media.title}>{media.title}</Link>
    {media.total_units!=null&&<span className="card-unit-count">{unitCount(media.total_units,media.media_type)}</span>}
    {format!=='compact'&&media.genres?.length>0&&<div className="card-genres">{media.genres.slice(0,2).map(genre=><span key={genre}>{genre}</span>)}</div>}
    {context}
  </div>
    {actions&&<div className="card-actions">{actions}</div>}
  </m.article>
}
export function MediaGrid({ items, actions,context,format }: { format?:CardFormat; items: Media[]; actions?: (media: Media) => ReactNode;context?:(media:Media)=>ReactNode }) {
  return <div className="media-grid" data-format={format}>{items.map(media => <MediaCard format={format} key={media.id} media={media} actions={actions?.(media)} context={context?.(media)}/>)}</div>
}
