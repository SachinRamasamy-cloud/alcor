import type {ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {ChevronRight} from 'lucide-react'
import {m} from 'motion/react'
import {MediaGrid,type CardFormat} from '../../entities/media'
import {CardActions,CardStatus} from '../library/actions'
import type {Media} from '../../shared/api/client'
import {t} from '../../shared/content'
import type {FeedbackContext} from '../recommendations/feedback'
import {useMotionReduced} from '../../shared/motion'

export function BrowseShelf({format,title,items,to,description,emptyMessage,context,recommendationContext,controls,status,pending=false}:{format?:CardFormat;title:string;items:Media[];to:string;description?:string;emptyMessage?:string;context?:(media:Media)=>ReactNode;recommendationContext?:FeedbackContext;controls?:ReactNode;status?:ReactNode;pending?:boolean}){
  const reduced=useMotionReduced()
  if(pending&&!items.length&&!status)return null
  return <m.section layout={reduced?false:'position'} initial={false} transition={{duration:reduced?0:.24,ease:'easeOut'}} style={{overflow:'clip'}} className="home-section browse-shelf"><div className="section-heading"><div><h2><Link className="shelf-title-link" to={to}>{title}<ChevronRight size={20} aria-hidden="true"/></Link></h2>{description&&<p className="browse-description">{description}</p>}</div><Link className="subtle-link" to={to}>{t('home.all')}</Link></div>{controls}{status??(items.length?<div className="browse-rail" role="region" aria-label={title} tabIndex={0}><MediaGrid format={format} items={items} actions={media=><CardActions media={media} recommendationContext={recommendationContext}/>} context={context??(media=><CardStatus media={media}/>)} /></div>:<p className="browse-description">{emptyMessage??t('browse.empty')}</p>)}</m.section>
}
