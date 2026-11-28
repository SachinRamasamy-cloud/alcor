import { Link } from 'react-router-dom'
import { m } from 'motion/react'
import { ImageOff } from 'lucide-react'
import { useId, useState, type ReactNode } from 'react'
import type { Media } from '../../shared/api/client'
import { mediaPath } from '../../shared/api/anilist'
import { t } from '../../shared/content'
import {useMotionReduced} from '../../shared/motion'

export function Poster({ media, priority = false }: { media: Media; priority?: boolean }) {
  const [failedSource,setFailedSource]=useState<string|null>(null)
  return media.image_url && failedSource!==media.image_url
    ? <img data-media-poster="" src={media.image_url} alt="" width="300" height="450" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} className="poster" onError={()=>setFailedSource(media.image_url!)} />
    : <div className="poster poster-empty" role="img" aria-label={t('media.noImage')}><ImageOff size={26} aria-hidden="true"/><span>{t('media.noImage')}</span></div>
}
export function MediaCard({ media, actions, context }: { media: Media; actions?: ReactNode; context?:ReactNode }) {
  const titleId=useId()
  const reduced=useMotionReduced()
  return <m.article layout={reduced?false:'position'} initial={reduced?false:{opacity:0,y:6}} animate={{opacity:1,y:0}} transition={{duration:reduced?0:.22,ease:'easeOut'}} data-media-source="" className="media-card" aria-labelledby={titleId}><m.div className="poster-wrap" whileHover={reduced?undefined:{ scale: 1.02 }} transition={{ duration: .16 }}>
    <Link to={mediaPath(media)} aria-label={t('media.open', { title: media.title })}><Poster media={media} /></Link>
  </m.div><div className="card-body"><Link id={titleId} to={mediaPath(media)} className="card-title" title={media.title}>{media.title}</Link>
  </div>
    {context&&<div hidden>{context}</div>}
    {actions&&<div className="card-actions">{actions}</div>}
  </m.article>
}
export function MediaGrid({ items, actions,context }: { items: Media[]; actions?: (media: Media) => ReactNode;context?:(media:Media)=>ReactNode }) {
  return <div className="media-grid">{items.map(media => <MediaCard key={media.id} media={media} actions={actions?.(media)} context={context?.(media)}/>)}</div>
}
