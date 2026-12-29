import { Link } from 'react-router-dom'
import { m } from 'motion/react'
import { ImageOff, Play } from 'lucide-react'
import { useId, useState, useLayoutEffect, useRef, type ReactNode } from 'react'
import type { Media } from '../../shared/api/client'
import { mediaPath } from '../../shared/api/anilist'
import { t, unitCount } from '../../shared/content'
import {useMotionReduced} from '../../shared/motion'

// Request only the first visible row eagerly. Hidden carousels and lower
// shelves keep native lazy loading without competing with the hero image.
function useVisiblePoster(url: string | null | undefined) {
  const ref=useRef<HTMLImageElement>(null)
  useLayoutEffect(()=>{
    const image=ref.current
    if(!image||image.loading!=='lazy')return
    const box=image.getBoundingClientRect()
    if(box.width && box.height && box.top<window.innerHeight && box.bottom>0 &&
       box.left<window.innerWidth && box.right>0){
      image.fetchPriority='high'
      image.loading='eager'
    }
  },[url])
  return ref
}

export function Poster({ media, priority = false }: { media: Media; priority?: boolean }) {
  const ref=useVisiblePoster(media.image_url)
  const [failedSource,setFailedSource]=useState<string|null>(null)
  return media.image_url && failedSource!==media.image_url
    ? <img ref={ref} data-media-poster="" src={media.image_url} alt="" width="300" height="450" loading={priority ? 'eager' : 'lazy'} fetchPriority={priority ? 'high' : 'auto'} className="poster" onError={()=>setFailedSource(media.image_url!)} />
    : <div className="poster poster-empty" role="img" aria-label={t('media.noImage')}><ImageOff size={26} aria-hidden="true"/><span>{t('media.noImage')}</span></div>
}
export function MediaCard({media,actions,context}:{media:Media;actions?:ReactNode;context?:ReactNode}){
  const titleId=useId()
  const reduced=useMotionReduced()
  const path=mediaPath(media)
  const anime=media.media_type==='anime'&&['RELEASING','FINISHED','HIATUS','CANCELLED'].includes(media.status??'')
  const enabled=import.meta.env.VITE_PLAYBACK_ENABLED!=='false'
  return <m.article initial={reduced?false:{y:6}} animate={{y:0}} transition={{duration:reduced?0:.22,ease:'easeOut'}}
    data-media-source="" className="media-card" aria-labelledby={titleId}>
    <div className="poster-wrap">
      <Link to={path} aria-label={t('media.open',{title:media.title})}><Poster media={media}/></Link>
      {media.score!=null&&<span className="score-pill" aria-label={media.source?.name?t('media.cardScore',{source:media.source.name,score:media.score}):t('media.sourceScore')}>{media.score.toFixed(1)}</span>}
      <div className="poster-overlay">
        {anime&&<Link className="poster-play" to={enabled?path:path+'#episodes'} state={enabled?{playRequested:true}:null}
          aria-label={t(enabled?'media.playTitle':'media.viewEpisodes',{title:media.title})}>
          <Play size={21} fill="currentColor" aria-hidden="true"/>
        </Link>}
        <div className="poster-facts">
          {media.total_units!=null&&<span className="card-unit-count">{unitCount(media.total_units,media.media_type)}</span>}
          {!!media.genres?.length&&<div className="card-genres">{media.genres.slice(0,2).map(genre=><span key={genre}>{genre}</span>)}</div>}
        </div>
      </div>
    </div>
    <div className="card-body">
      <Link id={titleId} to={path} className="card-title" title={media.title}>{media.title}</Link>
      {context}
    </div>
    {actions&&<div className="card-actions">{actions}</div>}
  </m.article>
}
export function MediaGrid({items,actions,context,nested=false}:{nested?:boolean;items:Media[];actions?:(media:Media)=>ReactNode;context?:(media:Media)=>ReactNode}){
  return <div className={nested?'media-batch':'media-grid'}>{items.map(media=><MediaCard media={media} key={media.id} actions={actions?.(media)} context={context?.(media)}/>)}</div>
}
