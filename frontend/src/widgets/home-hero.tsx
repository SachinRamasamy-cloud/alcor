import {useEffect,useRef,useState} from 'react'
import {Link} from 'react-router-dom'
import {ArrowRight,ChevronLeft,ChevronRight,Pause,Play} from 'lucide-react'
import {qualifiesFeatured} from '../features/catalogue/featured'
import {SpoilerText} from '../features/preferences'
import {TrailerButton,TrailerPreview} from '../features/trailer'
import {mediaPath} from '../shared/api/anilist'
import type {Media} from '../shared/api/client'
import {t} from '../shared/content'
import {useMotionReduced} from '../shared/motion'
import './featured.css'

function Artwork({media}:{media:Media}){
  const [failed,setFailed]=useState<string[]>([])
  const src=[media.banner_url,media.image_url].find(url=>url&&!failed.includes(url)&&qualifiesFeatured({...media,image_url:url}))
  if(!src)return null
  return <>
    <img className="feature-art" src={src} alt="" fetchPriority="high" onError={()=>setFailed(previous=>[...previous,src])}/>
    <img className="feature-light" src={src} alt="" aria-hidden="true"/>
  </>
}

export function HomeHero({items}:{items:Media[]}){
  const candidates=items.filter(qualifiesFeatured)
  const count=candidates.length
  const [index,setIndex]=useState(0)
  const [paused,setPaused]=useState(false)
  const [hover,setHover]=useState(false)
  const reduced=useMotionReduced()
  const root=useRef<HTMLElement>(null)
  const rotating=count>1&&!paused&&!reduced
  useEffect(()=>{
    const section=root.current
    if(!section||!rotating||hover)return
    let visible=true
    const observer=typeof IntersectionObserver==='undefined'?null:new IntersectionObserver(([entry])=>{visible=entry.isIntersecting})
    observer?.observe(section)
    const timer=setInterval(()=>{
      if(visible&&!document.hidden&&!document.fullscreenElement&&!document.querySelector('[role=dialog]'))
        setIndex(current=>(current+1)%count)
    },8000)
    return()=>{clearInterval(timer);observer?.disconnect()}
  },[rotating,hover,count])
  if(!count)return null
  const current=index%count
  const media=candidates[current]
  function move(delta:number){
    setPaused(true)
    setIndex((current+count+delta)%count)
  }
  return <section ref={root} className="feature-stage" aria-label={t('home.featured')}
    onMouseEnter={()=>setHover(true)} onMouseLeave={()=>setHover(false)}
    onFocus={event=>{if(event.target.matches(':focus-visible'))setPaused(true)}}>
    <Artwork key={media.id} media={media}/>
    {!reduced&&<TrailerPreview media={media}/>}
    <div className="feature-copy" aria-live={rotating?'off':'polite'}>
      <p className="feature-label">{t('home.featured')}</p>
      <h1>{media.title}</h1>
      <p className="feature-facts">{[media.year,media.format,...(media.genres??[]).slice(0,3)].filter(Boolean).join(' · ')}</p>
      <SpoilerText key={media.id}><p className="feature-summary">{media.synopsis}</p></SpoilerText>
      <div className="feature-actions">
        <Link className="button" to={mediaPath(media)}>{t('home.details')}<ArrowRight size={17}/></Link>
        <TrailerButton key={media.id} media={media}/>
      </div>
    </div>
    {count>1&&<div className="feature-controls">
      <span>{current+1} / {count}</span>
      {!reduced&&<button type="button" aria-label={t(paused?'hero.resume':'hero.pause')} onClick={()=>setPaused(!paused)}>{paused?<Play/>:<Pause/>}</button>}
      <button type="button" aria-label={t('hero.previous')} onClick={()=>move(-1)}><ChevronLeft/></button>
      <button type="button" aria-label={t('hero.next')} onClick={()=>move(1)}><ChevronRight/></button>
    </div>}
  </section>
}
