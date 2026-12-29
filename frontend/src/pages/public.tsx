import {SelectMenu} from '../shared/ui/select-menu'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import { DiscoveryControls } from '../features/discovery'
import { SpoilerText } from '../features/preferences'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { ArrowLeft, ArrowRight, ChevronRight, Star, ArrowUpRight } from 'lucide-react'
import { useCatalogue, useEpisodes, useGenres, useHome, useMedia, SearchField } from '../features/catalogue'
import { ContinueSections } from '../widgets/continue'
import {enabled as playbackEnabled,mergeEpisodes,useInventory,watchPath,useRecent,resumeText} from '../features/playback/library'
import {Play} from 'lucide-react'
import {ProviderOptions} from '../features/playback/provider-options'
import { EpisodeList } from '../features/catalogue/episode-list'
import { ExpandableSynopsis } from '../features/catalogue/synopsis'
import { PersonalMedia } from '../features/catalogue/personal'
import {SaveButton} from '../features/library'
import {CardActions,CardStatus} from '../features/library/actions'
import { MediaGrid, Poster } from '../entities/media'
import type { Media } from '../shared/api/client'
import { t, formatDate, unitCount, type MessageKey } from '../shared/content'
import { Button, ErrorState, InfiniteBatch, InfinitePages, Loading } from '../shared/ui'
import {mediaIdentity,type InfiniteControls,type PagePosition} from '../shared/ui/infinite-list'
import {useAuth} from '../shared/auth'
import {useBackend} from '../shared/api/backend'
import {discoveryLink,DiscoveryNotice} from '../features/catalogue/visibility'
import {useDiscoveryShelves} from '../features/catalogue/shelf-refill'
import {useDiscoveryMode} from '../features/catalogue/policy'
import {HomeDiscovery,HomeHighlights} from '../widgets/discovery-home'
import {aniShelfWindow,type ShelfWindow} from '../shared/api/anilist'
import {popularCandidates} from '../features/catalogue/popular-cache'
import {HomePersonalShelves,SimilarShelf} from '../features/recommendations/views'
import {TrailerPreview} from '../features/trailer'
import './details.css'
import {HomeHero} from '../widgets/home-hero'
import type {DiscoveryMode} from '../features/catalogue/policy'

function PageTitle({ title }: { title: string }) {
  useEffect(() => { document.title = `${title} Â· ${t('brand')}` }, [title])
  return null
}

function WishlistAction({ media }: { media: Media }) { return <CardActions media={media}/> }
function Section({ title, to, items }: { title: MessageKey; to: string; items: Media[] }) {
  if (!items.length) return null
  return <section className="home-section"><div className="section-heading"><h2><Link className="shelf-title-link" to={to}>{t(title)}<ChevronRight size={20} aria-hidden="true"/></Link></h2><Link className="subtle-link" to={to}>{t('home.all')}</Link></div><div className="mobile-media-rail" role="region" aria-label={t(title)} tabIndex={0}><MediaGrid items={items} actions={media => <WishlistAction media={media} />} context={media=><CardStatus media={media}/>} /></div></section>
}
function filterLabel(key:string,value:string):string {
  if(key==='has_score')return t('discovery.ratedOnly')
  if(key==='has_image')return t('discovery.coversOnly')
  if(key==='released')return t('catalogue.released')
  if(key==='memory')return t('discovery.memory')
  if(key==='genre_match')return t(value==='any'?'discovery.matchAny':'discovery.matchAll')
  if(key==='mode')return t(value==='hide_watched'?'discovery.hideWatched':value==='new_to_me'?'discovery.newToMe':'discovery.all')
  if(key==='sort'&&['popular','score','title','year','trending'].includes(value))return t(`catalogue.${value}` as MessageKey)
  if(key==='status'&&['FINISHED','RELEASING','NOT_YET_RELEASED','HIATUS','CANCELLED'].includes(value))return t(`release.${value}` as MessageKey)
  const labels:Record<string,MessageKey>={year:'catalogue.year',year_from:'discovery.yearFrom',year_to:'discovery.yearTo',studio:'media.studio',score_min:'discovery.scoreMin',units_max:'discovery.unitsMax'}
  return labels[key]?`${t(labels[key])}: ${value}`:value.replaceAll('_',' ')
}
export function HomePage() {
  const [params]=useSearchParams(),mode=useDiscoveryMode(params)
  return <div className="shell"><PageTitle title={t('nav.home')}/><HomeShelves mode={mode}/></div>
}
function GenreCards({genres,anime,mode,enabled}:{genres:string[];anime:Media[];mode:DiscoveryMode;enabled:boolean}){
  const queries=useQueryClient()
  const highlights=useQuery({queryKey:['public','anilist','shelf-window','home-highlights',1],enabled,queryFn:({signal})=>aniShelfWindow('home-highlights',1,signal),staleTime:300000,retry:false})
  const discovery=queries.getQueryData<ShelfWindow>(['public','anilist','shelf-window','home-discovery',1])
  const pool=[...new Map([...anime,...Object.values(highlights.data??{}).flatMap(shelf=>shelf.items),...Object.values(discovery??{}).flatMap(shelf=>shelf.items)].filter(item=>item.banner_url||item.image_url).map(item=>[item.id,item])).values()]
  const used=new Set<string>()
  const cards=genres.map((genre,index)=>{
    const matching=pool.filter(item=>item.genres.some(value=>value.toLowerCase()===genre.toLowerCase()))
    const pick=matching.find(item=>!used.has(item.id)&&item.banner_url)??matching.find(item=>!used.has(item.id))??matching[0]??pool.find(item=>!used.has(item.id)&&item.banner_url)??pool.find(item=>!used.has(item.id))??pool[index%Math.max(1,pool.length)]
    if(pick)used.add(pick.id)
    return {genre,number:String(index+1).padStart(2,'0'),image:pick?.banner_url||pick?.image_url||null}
  })
  return <section className="home-section genre-section">
    <div className="section-heading"><h2>{t('home.genres')}</h2></div>
    <div className="genre-rail" role="region" aria-label={t('home.genres')} tabIndex={0}>
      {cards.map(({genre,number,image})=><Link key={genre} className="genre-card" to={discoveryLink(`/anime?genre=${encodeURIComponent(genre)}`,mode)}>
        {image&&<img className="genre-card-bg" src={image} alt="" loading="lazy" onError={event=>{event.currentTarget.hidden=true}}/>}
        <span className="genre-card-shade" aria-hidden="true"/>
        <span className="genre-card-content">
          <span className="genre-number">{number}</span>
          <span className="genre-name">{genre}</span>
          <ArrowRight size={16} aria-hidden="true"/>
        </span>
      </Link>)}
    </div>
  </section>
}
function HomeShelves({mode}:{mode:DiscoveryMode}) {
  const home = useHome()
  const queries=useQueryClient()
  const visibility=useDiscoveryShelves('home',home.data?{anime:popularCandidates(queries,home.data.anime,'anime'),manga:popularCandidates(queries,home.data.manga,'manga')}:{},mode,home.data?.is_partial??false)
  if (home.isPending) return <Loading variant="catalogue"/>
  if (home.error) return <ErrorState error={home.error} retry={() => { void home.refetch() }} />
  if(visibility.pending)return <Loading variant="catalogue"/>
  const anime=visibility.shelves.anime??[],manga=visibility.shelves.manga??[]
  return <>{!visibility.unavailable&&<HomeHero items={anime}/>}<DiscoveryNotice unavailable={visibility.unavailable} refetch={visibility.refetch}/>
    <ContinueSections />
    {visibility.refillError&&<ErrorState error={visibility.refillError} retry={()=>{void visibility.retryRefill()}}/>}
    {visibility.limited.length>0&&<p className="coverage-note">{t('discovery.shelfWindow')} <Link to={discoveryLink('/search',mode)}>{t('home.all')}</Link></p>}
    <HomePersonalShelves mode={mode} enabled={Boolean(home.data.is_partial)&&!visibility.refilling}/>
    <HomeDiscovery mode={mode} position="before-popular" enabled={Boolean(home.data.is_partial)&&!visibility.refilling}/>
    <HomeHighlights mode={mode} enabled={Boolean(home.data.is_partial)&&!visibility.refilling}/>
    <Section title="home.popularAnime" to={discoveryLink('/search?type=anime&sort=popular',mode)} items={anime} />
    <GenreCards genres={home.data.genres} anime={anime} mode={mode} enabled={Boolean(home.data.is_partial)&&!visibility.refilling}/>
    <Section title="home.popularManga" to={discoveryLink('/search?type=manga&sort=popular',mode)} items={manga} />
    <HomeDiscovery mode={mode} position="after-manga" enabled={Boolean(home.data.is_partial)&&!visibility.refilling}/>
  </>
}

export function CataloguePage({shelves}:{shelves?:ReactNode}) {
  const {userId}=useAuth(),{ready}=useBackend()
  const location = useLocation()
  const navigate=useNavigate()
  const [params, setParams] = useSearchParams()
  const type = location.pathname === '/anime' ? 'anime' : location.pathname === '/manga' ? 'manga' : params.get('type')==='anime'?'anime':params.get('type')==='manga'?'manga':null
  const titleKey = type ? `catalogue.${type}` as const : location.pathname === '/search' ? 'catalogue.search' : 'catalogue.discover'
  const requestParams = new URLSearchParams(params)
  const mode=useDiscoveryMode(params,location.pathname==='/search')
  requestParams.set('mode',mode)
  const showingShelves=shelves!==undefined
  const [filtersOpened,setFiltersOpened]=useState(false)
  const catalogue = useCatalogue(type ? `/${type}` : '/search', requestParams,!showingShelves)
  const genres = useGenres(!showingShelves||filtersOpened)
  function change(key: string, value: string) { setParams(previous => { const next = new URLSearchParams(previous); if (value) next.set(key, value); else next.delete(key); if (key !== 'cursor') {next.delete('cursor');next.delete('page')}; return next }) }
  function select(key:string,values:string[]){setParams(previous=>{const next=new URLSearchParams(previous);next.delete(key);if(key==='include_genres')next.delete('genre');values.forEach(value=>next.append(key,value));next.delete('page');next.delete('cursor');return next})}
  const options=(values:string[])=>values.map(value=>({value,label:value}))
  const filters = <div className="filters-controls">
    <SelectMenu label={t('catalogue.genre')} placeholder={t('catalogue.allGenres')} options={options(genres.data??[])} values={[...params.getAll('include_genres'),...params.getAll('genre')]} onChange={values=>select('include_genres',values)}/>
    <SelectMenu label={t('catalogue.format')} placeholder={t('catalogue.allFormats')} options={options(type==='manga'?['Manga','Manhwa','Manhua','Light Novel']:type==='anime'?['TV','Movie','OVA','ONA','Special']:['TV','Movie','Manga','Manhwa','Manhua','Light Novel'])} values={params.getAll('format')} onChange={values=>select('format',values)}/>
    <SelectMenu label={t('catalogue.year')} placeholder={t('catalogue.anyYear')} options={options(Array.from({length:new Date().getFullYear()-1898},(_,i)=>String(new Date().getFullYear()+1-i)))} values={params.getAll('year')} onChange={values=>select('year',values)}/>
    <SelectMenu label={t('discovery.season')} placeholder={t('discovery.anySeason')} options={(['winter','spring','summer','fall'] as const).map(value=>({value,label:t(`discovery.${value}`)}))} values={params.getAll('season')} onChange={values=>select('season',values)}/>
    <SelectMenu label={t('media.status')} placeholder={t('catalogue.anyStatus')} options={(['FINISHED','RELEASING','NOT_YET_RELEASED','HIATUS','CANCELLED'] as const).map(value=>({value,label:t(`release.${value}`)}))} values={params.getAll('status')} onChange={values=>select('status',values)}/>
    <SelectMenu label={t('catalogue.sort')} placeholder={t('catalogue.popular')} options={(['popular','score','title','year','trending'] as const).map(value=>({value,label:t(`catalogue.${value}`)}))} values={[params.get('sort')??'popular']} multiple={false} onChange={values=>select('sort',values)}/>
    </div>
  const mediaTypes=<div className="catalogue-type-tabs" role="group" aria-label={t('catalogue.mediaType')}>{(['all','anime','manga'] as const).map(value=><button key={value} aria-pressed={value===(type??'all')} onClick={()=>{const next=new URLSearchParams(params);next.delete('type');next.delete('page');next.delete('cursor');if(value!=='all')next.set('type',value);if(location.pathname==='/anime'||location.pathname==='/manga')navigate(`/search?${next}`);else setParams(next)}}>{t(value==='all'?'catalogue.allMedia':value==='anime'?'nav.anime':'nav.manga')}</button>)}</div>
  const activeFilters=[...params].some(([key])=>!['page','cursor','q','type'].includes(key))&&<div className="active-filters" aria-label={t('catalogue.activeFilters')}>{[...params].filter(([key,value])=>!['page','cursor','q','type'].includes(key)&&value&&value!=='false'&&value!=='all').map(([key,value],index)=><button key={`${key}:${value}:${index}`} className="filter-chip" onClick={()=>{setParams(previous=>{const next=new URLSearchParams(previous);const remaining=next.getAll(key).filter(v=>v!==value);next.delete(key);remaining.forEach(v=>next.append(key,v));next.delete('page');next.delete('cursor');return next})}}>{filterLabel(key,value)}<span aria-hidden="true">&times;</span><span className="sr-only">{t('catalogue.removeFilter')}</span></button>)}</div>
  const resetFilters=[...params].some(([key])=>!['page','cursor','type'].includes(key))&&<button className="reset-button filter-reset" onClick={()=>setParams(type?{type}:{})}>{t('catalogue.reset')}</button>
  return <div className="shell page-body catalogue-page search-page"><PageTitle title={t(showingShelves&&type?type==='anime'?'nav.anime':'nav.manga':titleKey)} /><div className="page-heading"><h1>{t(location.pathname==='/search'?'catalogue.searchSlogan':type?type==='anime'?'nav.anime':'nav.manga':titleKey)}</h1></div>
    <div className="search-panel"><div className="search-and-filters"><SearchField key={location.pathname} value={params.get('q')??''} onCommit={value=>change('q',value)} busy={catalogue.isFetching} label={t(type?type==='anime'?'browse.searchAnime':'browse.searchManga':'catalogue.searchPlaceholder')} debounceMs={400} showSubmit={false} showHint={false}/>
      <DiscoveryControls params={params} mode={mode} onChange={setParams} items={catalogue.data?.data} onOpen={()=>setFiltersOpened(true)}>{showingShelves&&<section className="catalogue-basic-filters">{mediaTypes}{filters}{activeFilters}{resetFilters}</section>}</DiscoveryControls>
    </div></div>
    {!showingShelves&&<section className="catalogue-basic-filters">{mediaTypes}{filters}{activeFilters}{resetFilters}</section>}
    {params.get('q') && <p className="results-label">{t('catalogue.resultsFor', { query: params.get('q')! })}</p>}
    {!showingShelves&&catalogue.personalUnavailable&&<p role="status" className="coverage-note">{t('discovery.filterUnavailable')}</p>}
    {showingShelves?shelves:<InfinitePages key={JSON.stringify([userId,ready,location.pathname,requestParams.toString()])} initial={{page:Math.max(1,Number(params.get('page'))||1),cursor:params.get('cursor')??''}}>{(position,controls)=><CatalogueBatch path={type?`/${type}`:'/search'} params={requestParams} position={position} controls={controls} reset={()=>setParams(type?{type}:{})}/>}</InfinitePages>}
  </div>
}

function CatalogueBatch({path,params,position,controls,reset}:{path:string;params:URLSearchParams;position:PagePosition;controls:InfiniteControls<PagePosition>;reset:()=>void}){
  const request=new URLSearchParams(params);if(controls.index>0){request.set('page',String(position.page));request.delete('cursor');if(position.cursor)request.set('cursor',position.cursor)}
  if(request.get('memory')==='true'&&request.has('cursor'))request.delete('page')
  const query=useCatalogue(path,request),data=query.data
  if(query.personalUnavailable)return null
  const next=data?.has_more&&data.next_cursor&&data.next_cursor!==position.cursor?{page:position.page+1,cursor:data.next_cursor}:null
  return <>{controls.index===0&&data?.source==='Saved library'&&<p className="coverage-note">{t('catalogue.savedCoverage')}</p>}<InfiniteBatch items={data?.data} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={next} controls={controls} identity={mediaIdentity}
    empty={<div className="state-box"><h2>{t('catalogue.noResults')}</h2><p>{t('catalogue.noResultsBody')}</p><Button variant="secondary" onClick={reset}>{t('catalogue.reset')}</Button></div>}>
    {items=><MediaGrid nested items={items} actions={media=><WishlistAction media={media}/>} context={media=><CardStatus media={media}/>}/>}</InfiniteBatch></>
}

export function DetailsPage() {
  const [params]=useSearchParams(),mode=useDiscoveryMode(params)
  const { id = '' } = useParams()
  const {pathname,state}=useLocation()
  const mediaType = pathname.startsWith('/manga') ? 'manga' : 'anime'
  const detail = useMedia(mediaType, id)
  const episodes = useEpisodes(id, mediaType === 'anime' && Boolean(detail.data))
  const inventory=useInventory(id,mediaType==='anime'&&!!detail.data)
  const recent=useRecent(mediaType==='anime')
  if (detail.isPending) return <Loading variant="details" page />
  if (detail.error) return <ErrorState error={detail.error} retry={() => { void detail.refetch() }} />
  const media = detail.data
  const providers=mediaType==='anime'&&playbackEnabled?media.providerLinks:undefined
  const {rows,playable}=mergeEpisodes(media,episodes.data?.data??[],inventory.isError?[]:inventory.data??[])
  const resume=recent.data?.find(r=>r.reference===id&&playable.has(r.episode_key)&&r.position_seconds>0&&r.position_seconds<r.duration_seconds)
  const first=resume?.episode_key??rows.find(row=>playable.has(row.key))?.key
  if(playbackEnabled&&mediaType==='anime'&&state?.playRequested===true&&first&&
    !episodes.isFetching&&!inventory.isFetching&&!recent.isFetching&&!episodes.isPending){
    return <Navigate replace to={watchPath(id,first)}/>
  }
  const releaseKey=`release.${media.status}` as MessageKey
  const status=media.status&&['FINISHED','RELEASING','NOT_YET_RELEASED','HIATUS','CANCELLED'].includes(media.status)?t(releaseKey):media.status??t('media.notAvailable')
  const facts=<dl className="detail-info-panel" aria-label={t('media.relatedInfo')}><div><dt>{t('catalogue.format')}</dt><dd>{media.format??t('media.notAvailable')}</dd></div><div><dt>{t('media.status')}</dt><dd>{status}</dd></div><div><dt>{t('catalogue.year')}</dt><dd>{media.year??t('media.notAvailable')}</dd></div><div><dt>{t(mediaType==='anime'?'media.episodes':'media.chapters')}</dt><dd>{media.total_units??t('media.notAvailable')}</dd></div><div><dt>{t('media.studio')}</dt><dd>{media.studios?.join(', ')||t('media.notAvailable')}</dd></div></dl>
  return <div className="details-page"><PageTitle title={media.title}/>
    <div className={`detail-banner${media.banner_url?' has-image':''}`} style={media.banner_url?{backgroundImage:`url("${media.banner_url}")`}:undefined}>{mediaType==='anime'&&<TrailerPreview key={id} media={media} embedBanner/>}<div className="detail-banner-shade"/><div className="shell detail-banner-inner"><Link className="detail-back" to={`/${mediaType}`} aria-label={t('common.back')} title={t('common.back')}><ArrowLeft size={18} aria-hidden="true"/></Link></div></div>
    <div className="shell detail-body"><div data-media-source="" className="detail-intro" id="overview"><aside className="detail-sidebar"><div className="detail-poster"><Poster media={media} priority/></div><div className="detail-save-actions">
      {mediaType==='anime'&&playbackEnabled&&(inventory.isPending||episodes.isPending?
        <div className="grid gap-1 text-center text-xs text-muted">
          <Button variant="secondary" disabled className="play-checking-button" aria-busy="true"><Play size={16}/>{t('playback.play')}</Button>
          <span className="sr-only" role="status">{t('playback.checking')}</span>
        </div>:
        first?
        <Link className="button button-primary" to={watchPath(id,first)}><Play size={16}/>{resume?t('playback.resume',{time:resumeText(resume)}):t('playback.play')}</Link>:
        providers?.length?<div className="grid gap-2 text-center">
          <a className="button button-primary" href="#providers">{t('playback.providers')}</a>
          {inventory.isError&&<button className="text-xs underline" onClick={()=>void inventory.refetch()}>{t('playback.recheck')}</button>}
        </div>:
        <div className="grid gap-1 text-center text-xs text-muted">
          <Button variant="secondary" disabled className={episodes.isPending||inventory.isFetching?'play-checking-button':undefined} aria-busy={episodes.isPending||inventory.isFetching||undefined} aria-describedby="playback-status"><Play size={16}/>{t('playback.play')}</Button>
          {episodes.isPending||inventory.isFetching?
            <span className="sr-only" role="status" id="playback-status">{t('playback.checking')}</span>:
            <p role="status" id="playback-status">{inventory.isError?t('playback.checkFailed'):t('playback.empty')}</p>}
          {!episodes.isPending&&!inventory.isFetching&&<button className="underline underline-offset-2 hover:text-ink"
            onClick={()=>void inventory.refetch()}>{t('playback.recheck')}</button>}
        </div>)}
      <SaveButton media={media} kind="library"/><SaveButton media={media}/></div>
    </aside><div className="detail-main"><p className="eyebrow">{media.format}{media.year&&` / ${media.year}`}</p><h1>{media.title}</h1>{media.original_title&&<p className="detail-original">{media.original_title}</p>}
      <div className="detail-highlights"><span className="detail-score"><Star size={16} fill="currentColor"/>{media.score?.toFixed(1)??t('media.notRated')}<small>{media.source.name==='AniList'?t('media.anilistScore'):t('media.sourceScore')}</small></span><span>{status}</span><span>{unitCount(media.total_units??null,media.media_type)}</span>
        {mediaType==='anime'&&media.duration!=null&&media.duration>0&&<span>{t('media.minutes',{count:media.duration})}</span>}
      </div>
      {mediaType==='anime'&&media.next_airing_episode&&media.next_airing_at&&Date.parse(media.next_airing_at)>detail.dataUpdatedAt?
        <p className="airing-date">{t('media.episodeLabel',{number:media.next_airing_episode})} &middot; <time dateTime={media.next_airing_at}>{formatDate(media.next_airing_at)}</time></p>:null}
      <section className="synopsis-section"><h2>{t('media.synopsis')}</h2><SpoilerText><ExpandableSynopsis text={media.synopsis??t('media.noSynopsis')}/></SpoilerText></section>
      {facts}
      {!!providers?.length&&<ProviderOptions key={id} links={providers}/>}
      <div className="hero-genres">{media.genres.map(genre=><Link key={genre} to={`/${mediaType}?genre=${encodeURIComponent(genre)}`}>{genre}</Link>)}</div>
      <nav className="detail-section-nav" aria-label={t('media.sections')}><a href="#overview">{t('media.overview')}</a><a href="#episodes">{t(mediaType==='anime'?'media.episodes':'media.chapters')}</a><a href="#your-progress">{t('media.yourProgress')}</a></nav>
    <section id="episodes" className="episode-section"><div className="section-heading"><h2>{t(mediaType==='anime'?'media.episodes':'media.chapters')}</h2></div>
      {mediaType==='anime'&&episodes.error&&<ErrorState error={episodes.error} retry={()=>{void episodes.refetch()}}/>}
      {mediaType==='anime'&&episodes.isPending?<Loading variant="episodes"/>:
        mediaType==='anime'&&rows.length?<EpisodeList key={id} episodes={rows} reference={playbackEnabled?id:undefined} playable={playable}/>:
        (mediaType!=='anime'||!episodes.error)&&<p className="mt-4 text-sm text-muted">{t(mediaType==='anime'?'media.episodesMissing':'media.chaptersMissing')}</p>}

    </section><SimilarShelf media={media} mode={mode}/><section id="your-progress" className="personal-media-section"><PersonalMedia media={media}/></section>
    </div></div><div className="source-note"><span>{t('media.updated',{date:formatDate(media.source.retrieved_at)})}</span><a href={media.source.url} target="_blank" rel="noreferrer">{t('media.external')}<ArrowUpRight size={12}/></a></div>
    </div></div>
}

export function InfoPage() {
  const path = useLocation().pathname
  const key = ({ '/about': 'about', '/help': 'help', '/privacy': 'privacy', '/terms': 'terms', '/data-sources': 'sources', '/status': 'status' } as const)[path as '/about']
  if (!key) return <div className="shell page-body state-box"><PageTitle title={t('notFound.title')} /><h1>{t('notFound.title')}</h1><p>{t('notFound.body')}</p><Link className="button button-primary" to="/">{t('notFound.action')}</Link></div>
  return <div className="shell page-body prose-page"><PageTitle title={t(`info.${key}Title`)} /><h1>{t(`info.${key}Title`)}</h1><p>{t(`info.${key}`)}</p></div>
}
