import type {ReactNode} from 'react'
import {Link} from 'react-router-dom'
import {ChevronRight} from 'lucide-react'
import {MediaGrid} from '../../entities/media'
import {CardActions,CardStatus} from '../library/actions'
import type {Media} from '../../shared/api/client'
import {t} from '../../shared/content'
import type {FeedbackContext} from '../recommendations/feedback'

export function BrowseShelf({title,items,to,description,emptyMessage,context,recommendationContext,controls,status}:{title:string;items:Media[];to:string;description?:string;emptyMessage?:string;context?:(media:Media)=>ReactNode;recommendationContext?:FeedbackContext;controls?:ReactNode;status?:ReactNode}){
  return <section className="home-section browse-shelf"><div className="section-heading"><div><h2><Link className="shelf-title-link" to={to}>{title}<ChevronRight size={20} aria-hidden="true"/></Link></h2>{description&&<p className="browse-description">{description}</p>}</div></div>{controls}{status??(items.length?<div className="browse-rail" role="region" aria-label={title} tabIndex={0}><MediaGrid items={items} actions={media=><CardActions media={media} recommendationContext={recommendationContext}/>} context={context??(media=><CardStatus media={media}/>)} /></div>:<p className="browse-description">{emptyMessage??t('browse.empty')}</p>)}</section>
}
