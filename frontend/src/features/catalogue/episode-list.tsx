import { useId, useRef, useState } from 'react'
import {Link} from 'react-router-dom'
import {watchPath} from '../playback/library'
import { Play, ChevronDown, ChevronUp } from 'lucide-react'
import type { EpisodePage } from '../../shared/api/client'
import { t } from '../../shared/content'
import {SelectMenu} from '../../shared/ui/select-menu'
import { Button } from '../../shared/ui'
import { SpoilerText } from '../preferences'

export function EpisodeList({episodes,reference,playable}:{episodes:Array<EpisodePage['data'][number]&{modes?:string[]|null}>;reference?:string;playable?:Set<string>}) {
  const [page,setPage]=useState(0),[extras,setExtras]=useState(false),[expanded,setExpanded]=useState(false)
  const listId=useId(),preview=useRef<HTMLDivElement>(null)
  const regular=episodes.filter(ep=>ep.kind!=='extra'),extra=episodes.filter(ep=>ep.kind==='extra')
  const visible=extras?extra:regular
  const pages=Math.ceil(visible.length/24)
  const active=Math.max(0,Math.min(page,pages-1))
  const items=expanded?visible.slice(active*24,active*24+24):visible.slice(0,6)
  function selectExtras(value:boolean){setExtras(value);setPage(0);setExpanded(false)}
  function toggle(){if(expanded){setPage(0);preview.current?.closest('section')?.scrollIntoView({block:'start',behavior:'instant'})}setExpanded(value=>!value)}
  return <><div className="episode-toolbar"><div className="episode-types" role="group" aria-label={t('media.episodeType')}>
    <button aria-pressed={!extras} onClick={()=>selectExtras(false)}>{t('media.episodes')}<span>{regular.length}</span></button>
    {extra.length>0&&<button aria-pressed={extras} onClick={()=>selectExtras(true)}>{t('media.extras')}<span>{extra.length}</span></button>}
  </div></div>
  {pages>1&&<SelectMenu compact multiple={false} label={t('media.episodes')} placeholder={t('media.episodes')}
    options={Array.from({length:pages},(_,i)=>({value:String(i),label:[visible[i*24].label,visible[Math.min(visible.length,(i+1)*24)-1].label].join(' - ')}))}
    values={expanded?[String(active)]:[]} onChange={([value])=>{setPage(Number(value));setExpanded(true)}}/>}
  <div ref={preview} className={`episode-preview${expanded?'':' is-collapsed'}${visible.length>6?' has-more':' mobile-more'}`}><ol id={listId} className="episode-cards">{items.map(ep=><li key={ep.key} className="episode-card">
    <div className="episode-thumbnail relative">{ep.image_url?<img src={ep.image_url} alt="" loading="lazy" width={192} height={108} referrerPolicy="no-referrer" onError={event=>{event.currentTarget.style.visibility='hidden'}}/>:<span>{ep.label}</span>}{reference&&playable?.has(ep.key)&&<Link className="absolute inset-0 flex items-center justify-center bg-ink/40 text-background hover:bg-ink/60" aria-label={t('playback.episode',{label:ep.label})} to={watchPath(reference,ep.key)}><Play size={20} fill="currentColor"/></Link>}</div>
    <div className="episode-copy"><div className="episode-kicker"><span>{extras?ep.label:t('media.episodeLabel',{number:ep.label})}</span>{ep.modes?.length&&playable?.has(ep.key)?<span>{ep.modes.join(' / ').toUpperCase()}</span>:null}{ep.runtime_minutes!=null&&<span>{t('media.minutes',{count:ep.runtime_minutes})}</span>}{ep.air_date&&<time dateTime={ep.air_date}>{ep.air_date}</time>}</div><h3>{ep.title??t('media.episodeLabel',{number:ep.label})}</h3>
      {ep.synopsis&&<SpoilerText><details className="episode-overview"><summary>{t('media.overview')}</summary><p>{ep.synopsis}</p></details></SpoilerText>}
    </div>
  </li>)}</ol></div>{visible.length>3&&<div className={`episode-preview-actions${!expanded&&visible.length<=6?' mobile-only':''}`}><Button variant="secondary" aria-expanded={expanded} aria-controls={listId} onClick={toggle}>{t(expanded?'media.showFewerEpisodes':'media.showMoreEpisodes')}{expanded?<ChevronUp size={17} aria-hidden="true"/>:<ChevronDown size={17} aria-hidden="true"/>}</Button></div>}
  </>
}
