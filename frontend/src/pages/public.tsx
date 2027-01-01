import {loadHomeBatch} from '../shared/api/home-batch'
import {SelectMenu} from '../shared/ui/select-menu'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import { DiscoveryControls } from '../features/discovery'
import { SpoilerText } from '../features/preferences'
import { useEffect, useState, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import * as DropdownMenu from '@radix-ui/react-dropdown-menu'
import { ArrowLeft, ArrowRight, Check, ChevronDown, ChevronRight, Flame, LayoutGrid, Shuffle, Sparkles, Star, TrendingUp, Clock, CalendarClock, ArrowUpRight } from 'lucide-react'
import { useCatalogue, useEpisodes, useGenres, useMedia, SearchField } from '../features/catalogue'
import { ContinueSections } from '../widgets/continue'
import {enabled as playbackEnabled,mergeEpisodes,playbackReference,useInventory,watchPath,useRecent,resumeText} from '../features/playback/library'
import {Play} from 'lucide-react'
import {ProviderOptions} from '../features/playback/provider-options'
import { EpisodeList } from '../features/catalogue/episode-list'
import { ExpandableSynopsis } from '../features/catalogue/synopsis'
import { PersonalMedia } from '../features/catalogue/personal'
import {SaveButton} from '../features/library'
import {CardActions,CardStatus} from '../features/library/actions'
import { MediaGrid } from '../entities/media'
import type { Media } from '../shared/api/client'
import { t, formatDate, unitCount, type MessageKey } from '../shared/content'
import { Button, ErrorState, InfiniteBatch, InfinitePages, Loading } from '../shared/ui'
import {mediaIdentity,type InfiniteControls,type PagePosition} from '../shared/ui/infinite-list'
import {useAuth} from '../shared/auth'
import {useBackend} from '../shared/api/backend'
import {discoveryLink,DiscoveryNotice,HomeNotices} from '../features/catalogue/visibility'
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
  useEffect(() => { document.title = `${title} · ${t('brand')}` }, [title])
  return null
}

function WishlistAction({ media }: { media: Media }) { return <CardActions media={media}/> }
function Section({ title, to, items }: { title: MessageKey; to: string; items: Media[] }) {
  if (!items.length) return null
  return <section className="home-section"><div className="section-heading"><h2><Link className="shelf-title-link" to={to}>{t(title)}<ChevronRight size={20} aria-hidden="true"/></Link></h2></div><div className="browse-rail" role="region" aria-label={t(title)} tabIndex={0}><MediaGrid items={items} actions={media => <WishlistAction media={media} />} context={media=><CardStatus media={media}/>} /></div></section>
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
  return <><PageTitle title={t('nav.home')}/><HomeShelves mode={mode}/></>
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
  const queries=useQueryClient()
  const {userId}=useAuth()
  const home=useQuery({queryKey:['public','anilist','home'],staleTime:300000,retry:false,
    queryFn:({signal})=>loadHomeBatch(queries,Boolean(userId),signal)})
  const visibility=useDiscoveryShelves('home',home.data?{anime:popularCandidates(queries,home.data.anime,'anime'),manga:popularCandidates(queries,home.data.manga,'manga')}:{},mode,home.data?.is_partial??false)
  if (home.isPending) return <div className="shell"><Loading variant="catalogue"/></div>
  if (home.error&&!home.data) return <div className="shell"><ErrorState error={home.error} retry={() => { void home.refetch() }} /></div>
  const anime=visibility.shelves.anime??[],manga=visibility.shelves.manga??[]
  const replacingAnime=visibility.pending||(visibility.refilling&&!anime.length)
  return <>{replacingAnime?<div className="feature-stage" role="status" aria-busy="true">{t('hero.loading')}</div>:<HomeHero items={anime}/>}<div className="shell"><HomeNotices><DiscoveryNotice unavailable={visibility.unavailable} refetch={visibility.refetch}/>
    <ContinueSections />
    {visibility.refillError&&<ErrorState error={visibility.refillError} retry={()=>{void visibility.retryRefill()}}/>}
    {visibility.limited.length>0&&<p className="coverage-note">{t('discovery.shelfWindow')} <Link to={discoveryLink('/search',mode)}>{t('home.all')}</Link></p>}
    <HomePersonalShelves mode={mode} enabled={Boolean(home.data.is_partial)}/>
    <HomeDiscovery mode={mode} position="before-popular" enabled={Boolean(home.data.is_partial)}/>
    <HomeHighlights mode={mode} enabled={Boolean(home.data.is_partial)}/>
    {replacingAnime&&<section className="home-section"><h2>{t('home.popularAnime')}</h2><Loading variant="shelf"/></section>}
    <Section title="home.popularAnime" to={discoveryLink('/search?type=anime&sort=popular',mode)} items={anime} />
    <GenreCards genres={home.data.genres} anime={anime} mode={mode} enabled={Boolean(home.data.is_partial)}/>
    <Section title="home.popularManga" to={discoveryLink('/search?type=manga&sort=popular',mode)} items={manga} />
    <HomeDiscovery mode={mode} position="after-manga" enabled={Boolean(home.data.is_partial)}/>
  </HomeNotices></div></>
}

const discoverPresets = [
  { id: 'trending', label: 'Trending today', Icon: Flame, apply: { sort: 'trending' } },
  { id: 'popular', label: 'Most popular', Icon: TrendingUp, apply: { sort: 'popular' } },
  { id: 'score', label: 'Top rated', Icon: Star, apply: { sort: 'score' } },
  { id: 'new', label: 'New releases', Icon: Sparkles, apply: { sort: 'year', released: 'true' } },
  { id: 'upcoming', label: 'Coming soon', Icon: CalendarClock, apply: { sort: 'popular', status: 'NOT_YET_RELEASED' } },
  { id: 'releasing', label: 'Currently releasing', Icon: Clock, apply: { sort: 'popular', status: 'RELEASING' } },
] as const

function activeDiscoverPreset(params: URLSearchParams): string {
  if (params.get('status') === 'NOT_YET_RELEASED') return 'upcoming'
  if (params.get('status') === 'RELEASING') return 'releasing'
  if (params.get('released') === 'true' && params.get('sort') === 'year') return 'new'
  const sort = params.get('sort')
  if (sort === 'score') return 'score'
  if (sort === 'popular') return 'popular'
  return 'trending'
}

function DiscoverPreviewSection({ title, path, params, hideHeading = false }: { title: string; path: string; params: URLSearchParams; hideHeading?: boolean }) {
  const query = useCatalogue(path, params)
  if (query.personalUnavailable) return <DiscoveryNotice unavailable refetch={query.refetch} />
  if (query.isPending) return <section className="discover-preview-section">{!hideHeading&&<div className="discover-preview-heading"><h2>{title}</h2></div>}<Loading variant="catalogue" count={14} /></section>
  if (query.error) return <section className="discover-preview-section">{!hideHeading&&<div className="discover-preview-heading"><h2>{title}</h2></div>}<ErrorState error={query.error} retry={() => { void query.refetch() }} /></section>
  const items = query.data.data.slice(0, 14)
  if (!items.length) return null
  return (
    <section className="discover-preview-section">
      {!hideHeading&&<div className="discover-preview-heading"><h2>{title}</h2></div>}
      <MediaGrid items={items} actions={media => <WishlistAction media={media} />} context={media => <CardStatus media={media} />} />
    </section>
  )
}

export function CataloguePage({shelves}:{shelves?:ReactNode}) {
  const {userId}=useAuth(),{ready}=useBackend()
  const location = useLocation()
  const navigate=useNavigate()
  const [params, setParams] = useSearchParams()
  const type = location.pathname === '/anime' ? 'anime' : location.pathname === '/manga' ? 'manga' : params.get('type')==='anime'?'anime':params.get('type')==='manga'?'manga':null
  const titleKey = type ? `catalogue.${type}` as const : location.pathname === '/search' ? 'catalogue.search' : 'catalogue.discover'
  const mode=useDiscoveryMode(params,location.pathname==='/search')
  const requestParams = new URLSearchParams(params)
  if (!requestParams.get('sort') && !requestParams.get('q')) requestParams.set('sort', 'trending')
  requestParams.set('mode',mode)
  const showingShelves=shelves!==undefined
  const [filtersOpened,setFiltersOpened]=useState(false)
  const filterEntries=[...params].filter(([key,value])=>!['page','cursor','q','type','mode'].includes(key)&&value&&value!=='false'&&value!=='all')
  const hasAnyFilter=filterEntries.length>0||Boolean(params.get('q'))
  const isDefaultDiscover=!showingShelves&&!hasAnyFilter
  const catalogue = useCatalogue(type ? `/${type}` : '/search', requestParams,!showingShelves&&!isDefaultDiscover)
  const genres = useGenres(!showingShelves||filtersOpened)
  function change(key: string, value: string) { setParams(previous => { const next = new URLSearchParams(previous); if (value) next.set(key, value); else next.delete(key); if (key !== 'cursor') {next.delete('cursor');next.delete('page')}; return next }) }
  function select(key:string,values:string[]){setParams(previous=>{const next=new URLSearchParams(previous);next.delete(key);if(key==='include_genres')next.delete('genre');values.forEach(value=>next.append(key,value));next.delete('page');next.delete('cursor');return next})}
  function applyPreset(preset: typeof discoverPresets[number]) {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      for (const key of ['sort', 'status', 'released', 'page', 'cursor']) next.delete(key)
      Object.entries(preset.apply).forEach(([k, v]) => next.set(k, v))
      return next
    })
  }
  function surpriseMe() {
    const pool = catalogue.data?.data ?? []
    if (!pool.length) return
    const pick = pool[Math.floor(Math.random() * pool.length)]
    navigate(`/${pick.media_type}/${pick.id}`)
  }
  const options=(values:string[])=>values.map(value=>({value,label:value}))
  const filters = <div className="filters-controls">
    <SelectMenu label={t('catalogue.genre')} placeholder={t('catalogue.allGenres')} options={options(genres.data??[])} values={[...params.getAll('include_genres'),...params.getAll('genre')]} onChange={values=>select('include_genres',values)}/>
    <SelectMenu label={t('catalogue.format')} placeholder={t('catalogue.allFormats')} options={options(type==='manga'?['Manga','Manhwa','Manhua','Light Novel']:type==='anime'?['TV','Movie','OVA','ONA','Special']:['TV','Movie','Manga','Manhwa','Manhua','Light Novel'])} values={params.getAll('format')} onChange={values=>select('format',values)}/>
    <SelectMenu label={t('catalogue.year')} placeholder={t('catalogue.anyYear')} options={options(Array.from({length:new Date().getFullYear()-1898},(_,i)=>String(new Date().getFullYear()+1-i)))} values={params.getAll('year')} onChange={values=>select('year',values)}/>
    <SelectMenu label={t('discovery.season')} placeholder={t('discovery.anySeason')} options={(['winter','spring','summer','fall'] as const).map(value=>({value,label:t(`discovery.${value}`)}))} values={params.getAll('season')} onChange={values=>select('season',values)}/>
    <SelectMenu label={t('media.status')} placeholder={t('catalogue.anyStatus')} options={(['FINISHED','RELEASING','NOT_YET_RELEASED','HIATUS','CANCELLED'] as const).map(value=>({value,label:t(`release.${value}`)}))} values={params.getAll('status')} onChange={values=>select('status',values)}/>
    <SelectMenu label={t('catalogue.sort')} placeholder={t('catalogue.popular')} options={(['popular','score','title','year','trending'] as const).map(value=>({value,label:t(`catalogue.${value}`)}))} values={[params.get('sort')??'trending']} multiple={false} onChange={values=>select('sort',values)}/>
  </div>
  const mediaTypes=<div className="discover-type-pills" role="group" aria-label={t('catalogue.mediaType')}>{(['all','anime','manga'] as const).map(value=><button type="button" key={value} aria-pressed={value===(type??'all')} onClick={()=>{const next=new URLSearchParams(params);next.delete('type');next.delete('page');next.delete('cursor');if(value!=='all')next.set('type',value);if(location.pathname==='/anime'||location.pathname==='/manga')navigate(`/search?${next}`);else setParams(next)}}>{t(value==='all'?'catalogue.allMedia':value==='anime'?'nav.anime':'nav.manga')}</button>)}</div>
  const currentPresetId=activeDiscoverPreset(params)
  const currentPreset=discoverPresets.find(item=>item.id===currentPresetId)??discoverPresets[0]
  const headingText=params.get('q')?t('catalogue.resultsFor',{query:params.get('q')!}):isDefaultDiscover?'New releases':currentPreset.label
  const previewPath=type?`/${type}`:'/anime'
  const newParams=new URLSearchParams({sort:'year',released:'true',mode})
  const topParams=new URLSearchParams({sort:'score',mode})
  return <div className="shell page-body catalogue-page search-page discover-page">
    <PageTitle title={t(showingShelves&&type?type==='anime'?'nav.anime':'nav.manga':titleKey)} />
    <header className="discover-hero">
      <h1>{t('catalogue.searchSlogan')}</h1>
      <p className="discover-subtitle">Search anime and manga, or jump straight into a curated view.</p>
      <div className="search-panel">
        <div className="search-and-filters">
          <SearchField key={location.pathname} value={params.get('q')??''} onCommit={value=>change('q',value)} busy={catalogue.isFetching} label={t(type?type==='anime'?'browse.searchAnime':'browse.searchManga':'catalogue.searchPlaceholder')} debounceMs={400} showSubmit={false} showHint={false}/>
          <DiscoveryControls params={params} mode={mode} onChange={setParams} items={catalogue.data?.data} onOpen={()=>setFiltersOpened(true)}>
            <section className="catalogue-basic-filters">{filters}</section>
          </DiscoveryControls>
        </div>
      </div>
      {mediaTypes}
    </header>
    <div className="discover-results-bar">
      <h2>{isDefaultDiscover?(type==='manga'?'New manga':'New anime'):headingText}</h2>
      <DropdownMenu.Root modal={false}>
        <DropdownMenu.Trigger className="discover-dropdown-trigger">
          <LayoutGrid size={15} aria-hidden="true"/>
          <span>{t('catalogue.discover')}</span>
          <ChevronDown size={15} aria-hidden="true"/>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className="select-popup discover-dropdown-menu" sideOffset={8} collisionPadding={12} align="end">
            <DropdownMenu.Label className="select-popup-label">Browse views</DropdownMenu.Label>
            <DropdownMenu.Separator className="select-separator"/>
            {discoverPresets.map(preset=>{
              const Icon=preset.Icon
              const selected=!isDefaultDiscover&&preset.id===currentPresetId&&!params.get('q')
              return <DropdownMenu.Item key={preset.id} className="select-option discover-dropdown-item" onSelect={()=>applyPreset(preset)}>
                <Icon size={15} aria-hidden="true"/>
                <span>{preset.label}</span>
                {selected&&<Check size={14} className="discover-check" aria-hidden="true"/>}
              </DropdownMenu.Item>
            })}
            {!isDefaultDiscover&&<>
              <DropdownMenu.Separator className="select-separator"/>
              <DropdownMenu.Item className="select-option discover-dropdown-item" disabled={!catalogue.data?.data?.length} onSelect={surpriseMe}>
                <Shuffle size={15} aria-hidden="true"/>
                <span>Surprise me</span>
              </DropdownMenu.Item>
            </>}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    </div>
    {filterEntries.length>0&&<div className="browse-active-bar discover-active-bar">
      <div className="active-filters" aria-label={t('catalogue.activeFilters')}>
        {filterEntries.map(([key,value],index)=><button type="button" key={`${key}:${value}:${index}`} className="filter-chip" onClick={()=>{setParams(previous=>{const next=new URLSearchParams(previous);const remaining=next.getAll(key).filter(v=>v!==value);next.delete(key);remaining.forEach(v=>next.append(key,v));next.delete('page');next.delete('cursor');return next})}}>{filterLabel(key,value)}<span aria-hidden="true">&times;</span><span className="sr-only">{t('catalogue.removeFilter')}</span></button>)}
      </div>
      {hasAnyFilter&&<button type="button" className="reset-button" onClick={()=>setParams(type?{type}:{})}>{t('catalogue.reset')}</button>}
    </div>}
    {!showingShelves&&!isDefaultDiscover&&catalogue.personalUnavailable&&<p role="status" className="coverage-note">{t('discovery.filterUnavailable')}</p>}
    {showingShelves?shelves:isDefaultDiscover?<>
      <DiscoverPreviewSection hideHeading title={type==='manga'?'New manga':'New anime'} path={previewPath} params={newParams}/>
      <DiscoverPreviewSection title={type==='manga'?'Top rated manga':'Top rated anime'} path={previewPath} params={topParams}/>
    </>:<InfinitePages key={JSON.stringify([userId,ready,location.pathname,requestParams.toString()])} initial={{page:Math.max(1,Number(params.get('page'))||1),cursor:params.get('cursor')??''}}>{(position,controls)=><CatalogueBatch path={type?`/${type}`:'/search'} params={requestParams} position={position} controls={controls} reset={()=>setParams(type?{type}:{})}/>}</InfinitePages>}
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
  const {pathname}=useLocation()
  const mediaType = pathname.startsWith('/manga') ? 'manga' : 'anime'
  const detail = useMedia(mediaType, id)
  const reference=playbackReference(id,detail.data)
  const active=mediaType==='anime'&&(!id.startsWith('mal-')||!!detail.data)
  const inventory=useInventory(reference,active)
  const episodes=useEpisodes(reference,active&&(!!detail.data||/^anilist-[1-9][0-9]*$/.test(reference)))
  const recent=useRecent(mediaType==='anime')
  if (detail.isPending) return <Loading variant="details" page />
  if (detail.error) return <ErrorState error={detail.error} retry={() => { void detail.refetch() }} />
  const media = detail.data
  const providers=mediaType==='anime'&&playbackEnabled?media.providerLinks:undefined
  const {rows,playable}=mergeEpisodes(media,episodes.data?.data??[],inventory.isError?[]:inventory.data??[])
  const resume=recent.data?.find(r=>(r.reference===reference||r.reference===id)&&playable.has(r.episode_key)&&r.position_seconds>0&&r.position_seconds<r.duration_seconds)
  const first=resume?.episode_key??rows.find(row=>playable.has(row.key))?.key
  const releaseKey=`release.${media.status}` as MessageKey
  const status=media.status&&['FINISHED','RELEASING','NOT_YET_RELEASED','HIATUS','CANCELLED'].includes(media.status)?t(releaseKey):media.status??t('media.notAvailable')
  const backdrop=media.banner_url||media.image_url
  const scoreSource=media.source.name==='AniList'?t('media.anilistScore'):t('media.sourceScore')
  return <div className="details-page cinema-details"><PageTitle title={media.title}/>
    <section data-media-source="" id="overview" className={`cinema-hero${backdrop?' has-image':''}`}>
      {backdrop&&<img className="cinema-hero-bg" src={backdrop} alt="" fetchPriority="high"/>}
      {mediaType==='anime'&&<TrailerPreview key={id} media={media} embedBanner/>}
      <div className="cinema-hero-shade" aria-hidden="true"/>
      <div className="shell cinema-hero-top">
        <Link className="detail-back" to={`/${mediaType}`} aria-label={t('common.back')} title={t('common.back')}><ArrowLeft size={18} aria-hidden="true"/></Link>
      </div>
      <div className="shell cinema-hero-content">
        <div className="cinema-hero-copy">
          <h1>{media.title}</h1>
          {media.original_title&&media.original_title.normalize('NFKC').trim().toLowerCase()!==media.title.normalize('NFKC').trim().toLowerCase()&&<p className="cinema-original">{media.original_title}</p>}
          {!!media.genres.length&&<p className="cinema-genres">{media.genres.map((genre,index)=><span key={genre}>{index>0&&<span className="cinema-dot" aria-hidden="true"> · </span>}<Link to={`/${mediaType}?genre=${encodeURIComponent(genre)}`}>{genre}</Link></span>)}</p>}
          <div className="cinema-actions">
            {mediaType==='anime'&&playbackEnabled&&(inventory.isPending||(!first&&inventory.partial)?
              <>
                <Button variant="secondary" disabled className="cinema-play play-checking-button" aria-busy="true"><Play size={16} fill="currentColor"/>{t('playback.play')}</Button>
                <span className="sr-only" role="status">{t('playback.checking')}</span>
              </>:
              first?
              <Link className="button cinema-play" to={watchPath(reference,first)}><Play size={16} fill="currentColor"/>{resume?t('playback.resume',{time:resumeText(resume)}):t('playback.play')}</Link>:
              providers?.length?
              <a className="button cinema-play" href="#providers"><Play size={16} fill="currentColor"/>{t('playback.providers')}</a>:
              <Button variant="secondary" disabled className={`cinema-play${inventory.isFetching?' play-checking-button':' cinema-play-disabled'}`} aria-busy={inventory.isFetching||undefined} aria-describedby="playback-status"><Play size={16} fill="currentColor"/>{t('playback.play')}</Button>)}
            <SaveButton media={media} kind="library" iconOnly/>
            <SaveButton media={media} iconOnly/>
          </div>
          {mediaType==='anime'&&playbackEnabled&&!(inventory.isPending||(!first&&inventory.partial))&&!first&&!providers?.length&&(
            inventory.isFetching?
              <span className="sr-only" role="status" id="playback-status">{t('playback.checking')}</span>:
              <p className="cinema-status-note" role="status" id="playback-status">{inventory.isError?t('playback.checkFailed'):t('playback.empty')} · <button className="underline underline-offset-2" onClick={()=>void inventory.refetch()}>{t('playback.recheck')}</button></p>
          )}
          <div className="cinema-meta">
            <span className="cinema-score" title={scoreSource}><Star size={14} fill="currentColor"/>{media.score?.toFixed(1)??t('media.notRated')}</span>
            {media.year&&<span>{media.year}</span>}
            {mediaType==='anime'&&media.duration!=null&&media.duration>0&&<span>{t('media.minutes',{count:media.duration})}</span>}
            {media.format&&<span>{media.format}</span>}
            <span>{status}</span>
            <span>{unitCount(media.total_units??null,media.media_type)}</span>
          </div>
          {!!media.studios?.length&&<p className="cinema-studio"><span>{t('media.studio')}:</span> {media.studios.join(', ')}</p>}
          {mediaType==='anime'&&media.next_airing_episode&&media.next_airing_at&&Date.parse(media.next_airing_at)>detail.dataUpdatedAt?
            <p className="cinema-airing">{t('media.episodeLabel',{number:media.next_airing_episode})} &middot; <time dateTime={media.next_airing_at}>{formatDate(media.next_airing_at)}</time></p>:null}
          <div className="cinema-synopsis">
            <SpoilerText><ExpandableSynopsis text={media.synopsis??t('media.noSynopsis')}/></SpoilerText>
          </div>
        </div>
      </div>
    </section>
    <div className="shell cinema-body">
      {!!providers?.length&&<ProviderOptions key={id} links={providers}/>}
      <nav className="detail-section-nav" aria-label={t('media.sections')}><a href="#episodes">{t(mediaType==='anime'?'media.episodes':'media.chapters')}</a><a href="#your-progress">{t('media.yourProgress')}</a></nav>
      <section id="episodes" className="episode-section"><div className="section-heading"><h2>{t(mediaType==='anime'?'media.episodes':'media.chapters')}</h2></div>
        {mediaType==='anime'&&episodes.error&&!playable.size&&<ErrorState error={episodes.error} retry={()=>{void episodes.refetch()}}/>}
        {mediaType==='anime'&&episodes.isPending&&!playable.size?<Loading variant="episodes"/>:
          mediaType==='anime'&&rows.length?<EpisodeList key={id} episodes={rows} reference={playbackEnabled?reference:undefined} playable={playable}/>:
          (mediaType!=='anime'||!episodes.error)&&<p className="mt-4 text-sm text-muted">{t(mediaType==='anime'?'media.episodesMissing':'media.chaptersMissing')}</p>}
      </section>
      <section id="your-progress" className="personal-media-section"><PersonalMedia media={media}/></section>
      <SimilarShelf media={media} mode={mode}/>
      <div className="source-note"><span>{t('media.updated',{date:formatDate(media.source.retrieved_at)})}</span><a href={media.source.url} target="_blank" rel="noreferrer">{t('media.external')}<ArrowUpRight size={12}/></a></div>
    </div>
  </div>
}

export function InfoPage() {
  const path = useLocation().pathname
  const key = ({ '/about': 'about', '/help': 'help', '/privacy': 'privacy', '/terms': 'terms', '/data-sources': 'sources', '/status': 'status' } as const)[path as '/about']
  if (!key) return <div className="shell page-body state-box"><PageTitle title={t('notFound.title')} /><h1>{t('notFound.title')}</h1><p>{t('notFound.body')}</p><Link className="button button-primary" to="/">{t('notFound.action')}</Link></div>
  return <div className="shell page-body prose-page"><PageTitle title={t(`info.${key}Title`)} /><h1>{t(`info.${key}Title`)}</h1><p>{t(`info.${key}`)}</p></div>
}
