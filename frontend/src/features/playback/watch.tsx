import {useEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowUpRight,ChevronLeft,ChevronRight,Play,AudioLines} from 'lucide-react'
import {Link,useParams,useSearchParams} from 'react-router-dom'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import './watch.css'
import {EpisodeList} from '../catalogue/episode-list'
import {useMedia,useEpisodes} from '../catalogue'
import {api,type EpisodePage} from '../../shared/api/client'
import {resolveMediaId} from '../../shared/api/identity'
import {useAuth} from '../../shared/auth'
import {t} from '../../shared/content'
import {Button,ErrorState,Loading,Pagination} from '../../shared/ui'
import {SelectMenu} from '../../shared/ui/select-menu'
import {ProviderOptions} from './provider-options'
import {historyEnabled,mergeEpisodes,useInventory,watchPath,type Saved,type Streams} from './library'

export default function Watch(){
  const {id=''}=useParams()
  const [params]=useSearchParams()
  const episode=params.get('episode')??''
  useEffect(()=>{window.scrollTo(0,0)},[episode])
  const media=useMedia('anime',id)
  const metadata=useEpisodes(id,!!media.data)
  const inventory=useInventory(id)
  const {userId,loading}=useAuth()
  if(media.error)return <ErrorState error={media.error} retry={()=>location.reload()}/>
  if(loading||media.isPending||metadata.isPending||inventory.isPending)return <Loading variant="episodes"/>
  const {rows,playable}=mergeEpisodes(media.data,metadata.data?.data??[],inventory.isError?[]:inventory.data??[])
  const list=rows.filter(row=>playable.has(row.key))
  const unavailable=rows.filter(row=>!playable.has(row.key))
  const index=list.findIndex(row=>row.key===episode)
  const current=list[index]
  const artwork=media.data.banner_url||media.data.image_url
  const title=<div className="watch-title">
    <h1><Link to={'/anime/'+id}>{media.data.title} <ArrowUpRight size={18} aria-hidden="true"/></Link></h1>
    {current&&<p>{t('media.episodeLabel',{number:current.label})}
      {current.title&&current.title!==media.data.title&&<> · {current.title}</>}</p>}
  </div>
  return <div className="shell page-body alcor-watch">
    {inventory.isError?<>{title}<ErrorState error={inventory.error} retry={()=>void inventory.refetch()}/></>:!current?<>{title}<p role="alert">{t('playback.unavailable')}</p></>:
      <Session identity={id.startsWith('mal-')&&media.data.source_ids?.anilist?'anilist-'+media.data.source_ids.anilist:id}
        key={JSON.stringify([userId,id,episode])} reference={id} episode={episode} account={userId}
        providers={media.data.providerLinks?.length?<ProviderOptions links={media.data.providerLinks}/>:null}
        poster={current.image_url||media.data.banner_url||undefined}>{title}</Session>}
    {list.length>0&&<EpisodeCards key={episode} reference={id} rows={list} index={index} artwork={artwork}/>}
    {unavailable.length>0&&<section className="watch-episodes episode-section" aria-labelledby="unavailable-episodes">
      <div className="watch-episode-heading">
        <h2 id="unavailable-episodes">{inventory.isError?t('playback.checkFailed'):t('playback.unlisted')} <span>{unavailable.length}</span></h2>
      </div>
      <EpisodeList key={id} episodes={unavailable}/>
    </section>}
  </div>
}

const pageSize=12
function EpisodeCards({reference,rows,index,artwork}:{
  reference:string;rows:EpisodePage['data'];index:number;artwork?:string|null
}){
  const [,setParams]=useSearchParams()
  const [page,setPage]=useState(()=>Math.floor(Math.max(0,index)/pageSize)+1)
  const totalPages=Math.ceil(rows.length/pageSize)
  const activePage=Math.min(page,totalPages)
  const current=rows[index]
  return <section className="watch-episodes" aria-labelledby="watch-episodes-title">
    <div className="watch-episode-heading">
      <h2 id="watch-episodes-title">{t('media.episodes')} <span>{rows.length}</span></h2>
      {current&&<div className="watch-nav">
        {index>0&&<Link className="icon-button" aria-label={t('playback.previous')} title={t('playback.previous')}
          to={watchPath(reference,rows[index-1].key)}><ChevronLeft size={18}/></Link>}
        {totalPages>1&&<SelectMenu compact label={t('media.episodes')} placeholder={t('media.episodes')} multiple={false}
          values={[current.key]} options={rows.map(row=>({value:row.key,label:t('media.episodeLabel',{number:row.label})}))}
          onChange={([key])=>setParams({episode:key})}/>}
        {index+1<rows.length&&<Link className="icon-button" aria-label={t('playback.next')} title={t('playback.next')}
          to={watchPath(reference,rows[index+1].key)}><ChevronRight size={18}/></Link>}
      </div>}
    </div>
    <ol className="watch-cards">
      {rows.slice((activePage-1)*pageSize,activePage*pageSize).map(row=>{
        const selected=row.key===current?.key
        const image=row.image_url||artwork
        const label=t('media.episodeLabel',{number:row.label})
        const card=<>
          <div className="episode-thumbnail" data-label={row.label} aria-hidden="true">
            {image&&<img loading="lazy" src={image} alt="" referrerPolicy="no-referrer"
              onError={event=>{event.currentTarget.hidden=true}}/>}
            <span>{selected?<AudioLines size={18}/>:<Play size={16} fill="currentColor"/>}</span>
            {row.runtime_minutes!=null&&<small>{t('media.minutes',{count:row.runtime_minutes})}</small>}
          </div>
          <strong>{label}</strong>
          {row.title&&row.title!==label&&<p>{row.title}</p>}
        </>
        return <li key={row.key}>{selected?
          <div aria-current="true">{card}</div>:
          <Link to={watchPath(reference,row.key)} aria-label={t('playback.episode',{label:row.label})}>{card}</Link>}
        </li>
      })}
    </ol>
    <Pagination page={activePage} totalPages={totalPages} onChange={setPage}/>
  </section>
}

type SessionProps={reference:string;episode:string;account:string|null;poster?:string;children:ReactNode;providers:ReactNode}
function resolveSources(reference:string,episode:string,signal:AbortSignal){
  return api<Streams>('/playback/resolve',{signal,method:'POST',body:JSON.stringify({reference,episode_key:episode})})
}
function Session({reference,episode,account,identity,poster,children,providers}:SessionProps&{identity:string}){
  const [attempt,setAttempt]=useState(0)
  const source=useQuery({queryKey:['public','sources',reference,episode,account,attempt],gcTime:0,staleTime:Infinity,retry:false,
    queryFn:({signal})=>resolveSources(reference,episode,signal)})
  const history=useQuery({queryKey:['private',account,'position',reference],enabled:historyEnabled&&!!account,gcTime:0,retry:false,
    refetchOnWindowFocus:false,refetchOnReconnect:false,
    queryFn:async({signal})=>{
      const id=await resolveMediaId(identity,account!)
      if(!/^[0-9a-f-]{36}$/i.test(id))throw Error()
      const rows=await api<Saved[]>('/me/playback/'+id,{signal,accountId:account!})
      return {id,rows}
    }})
  if(source.error)return <>{children}<ErrorState error={source.error} retry={()=>void source.refetch()}/>{providers}</>
  if(source.isPending||(historyEnabled&&account&&history.isPending))return <Loading variant="episodes"/>
  if(!source.data.sources.length)return <>{children}<p role="alert">{t('playback.unavailable')} <Button variant="secondary" onClick={()=>void source.refetch()}>{t('common.retry')}</Button></p>{providers}</>
  const saved=history.data?.rows.find(row=>row.episode_key===episode&&row.reference===reference)
  return <>
    <Player key={attempt} reference={reference} episode={episode} account={account} streams={source.data} saved={saved}
      poster={poster} mediaId={history.data?.id} providers={providers} retry={()=>setAttempt(n=>n+1)}>{children}</Player>
    {account&&!historyEnabled&&<p role="status">{t('playback.historyDisabled')}</p>}
    {history.error&&<p role="status">{t('playback.unsaved')}</p>}
  </>
}

function Player({reference,episode,account,streams,saved,mediaId,poster,children,providers,retry}:SessionProps&{retry:()=>void;streams:Streams;saved?:Saved;mediaId?:string}){
  const host=useRef<HTMLDivElement>(null)
  const client=useQueryClient()
  const [source,setSource]=useState(()=>Math.max(0,streams.sources.findIndex(s=>s.audio===saved?.audio_language)))
  const [sources,setSources]=useState(streams.sources)
  const [status,setStatus]=useState<'ready'|'checking'|'failed'>('ready')
  const checked=useRef(false)
  const [unsaved,setUnsaved]=useState(false)
  const position=useRef(saved&&saved.position_seconds<saved.duration_seconds?saved.position_seconds:0)
  const previousDuration=useRef(saved?.duration_seconds)
  const blocked=useRef(false)
  const version=useRef(saved?.version??0)
  const queue=useRef(Promise.resolve())
  const subtitle=useRef(saved?.subtitle_language)
  const attempts=useRef(new Set<number>())
  const continuePlaying=useRef(false)
  const rate=useRef(1)
  const stream=sources[source]
  const failed=status==='failed'
  const alternative=sources.findIndex(s=>s.mode&&s.mode!==stream.mode)
  function select(index:number){
    if(index===source)return
    attempts.current.clear()
    setStatus('ready')
    setSource(index)
  }
  useEffect(()=>{
    if(failed)return
    const el=document.createElement('video-js')
    el.className='video-js alcor-video'
    host.current!.appendChild(el)
    const controller=new AbortController()
    if(stream.url.startsWith('https://'))el.setAttribute('crossorigin','anonymous')
    const player=videojs(el,{controls:true,fill:true,playsinline:true,preload:'metadata',poster,
      controlBar:{skipButtons:{backward:10,forward:10},volumePanel:{inline:false},remainingTimeDisplay:false},
      userActions:{hotkeys:true},playbackRates:[0.5,0.75,1,1.25,1.5,1.75,2],
      sources:[{src:stream.url,type:stream.type}],
      tracks:streams.subtitles.map(track=>({kind:'subtitles',src:track.url,srclang:track.language,label:track.language,
        default:track.language===(subtitle.current===undefined?'en':subtitle.current)}))})
    let loaded=false,started=false
    player.one('error',async()=>{
      attempts.current.add(source)
      const tried=new Set([...attempts.current].map(i=>sources[i].server))
      const matches=(candidate:typeof stream,i:number)=>
        !attempts.current.has(i)&&candidate.audio===stream.audio&&candidate.mode===stream.mode
      const other=sources.findIndex((candidate,i)=>matches(candidate,i)&&!tried.has(candidate.server))
      const next=other>=0?other:sources.findIndex(matches)
      if(next>=0)return setSource(next)
      if(streams.pending&&!checked.current){
        checked.current=true
        setStatus('checking')
        const late=await resolveSources(reference,episode,controller.signal).catch(()=>null)
        if(controller.signal.aborted)return
        const extra=late?.sources.filter(s=>!sources.some(old=>old.url===s.url&&old.type===s.type&&
          old.mode===s.mode&&old.audio===s.audio))??[]
        const match=extra.findIndex(s=>s.mode===stream.mode&&s.audio===stream.audio)
        if(extra.length)setSources([...sources,...extra])
        if(match>=0){
          setStatus('ready')
          return setSource(sources.length+match)
        }
      }
      setStatus('failed')
    })
    player.one('loadedmetadata',()=>{
      loaded=true
      player.playbackRate(rate.current)
      const duration=player.duration()??0
      if(position.current>0&&position.current<duration&&previousDuration.current===duration)player.currentTime(position.current)
      else if(position.current>0)continuePlaying.current=false
      if(continuePlaying.current)void player.play()?.catch(()=>{ /* Keep manual play available. */ })
    })
    player.on('ratechange',()=>{if(loaded)rate.current=player.playbackRate()??1})
    player.on('play',()=>{continuePlaying.current=true})
    player.on('playing',()=>{started=true;continuePlaying.current=true})
    function checkpoint(){
      if(!loaded||!started||player.isDisposed())return
      const duration=player.duration()??0
      const time=player.currentTime()??0
      if(!Number.isFinite(duration)||!Number.isFinite(time)||duration<=0)return
      previousDuration.current=duration
      position.current=Math.min(duration,Math.max(0,time))
      subtitle.current=null
      const tracks=player.textTracks() as unknown as ArrayLike<TextTrack>
      for(let i=0;i<tracks.length;i++)if(tracks[i].mode==='showing')subtitle.current=tracks[i].language
      if(!account||!mediaId||blocked.current)return
      const data={reference,episode_key:episode,position_seconds:position.current,duration_seconds:duration,
        audio_language:stream.audio,subtitle_language:subtitle.current}
      queue.current=queue.current.then(async()=>{
        if(blocked.current)return
        const result=await api<{version:number}>('/me/playback/'+mediaId,{method:'PUT',accountId:account,
          keepalive:true,body:JSON.stringify({...data,version:version.current})})
        version.current=result.version
        void client.invalidateQueries({queryKey:['private',account,'playback']})
      }).catch(()=>{blocked.current=true;setUnsaved(true)})
    }
    function paused(){
      if(!player.error())continuePlaying.current=false
      checkpoint()
    }
    player.on('pause',paused)
    const timer=setInterval(()=>{if(!player.paused())checkpoint()},15000)
    window.addEventListener('pagehide',checkpoint)
    return ()=>{
      controller.abort()
      checkpoint()
      clearInterval(timer)
      window.removeEventListener('pagehide',checkpoint)
      player.off('pause',paused)
      player.dispose()
    }
  },[account,client,episode,failed,mediaId,poster,reference,source,sources,stream,streams])
  return <>
    <div data-vjs-player>
      <div className="watch-host" hidden={status!=='ready'} ref={host}/>
      {status!=='ready'&&<div className="watch-recovery">
        {status==='checking'?<p role="status">{t('playback.checking')}</p>:<>
          <p role="alert">{t('playback.failed')}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>
            {alternative>=0&&<Button variant="secondary" onClick={()=>select(alternative)}>
              {t('playback.tryMode',{mode:sources[alternative].mode!.toUpperCase()})}
            </Button>}
          </div>
        </>}
      </div>}
    </div>
    <div className="watch-info">
      {children}
      {sources.length>1&&<SelectMenu compact label={t('playback.source')} placeholder={t('playback.source')} multiple={false}
        values={[String(source)]} options={sources.map((item,i)=>({value:String(i),label:[i+1,item.server,item.mode?.toUpperCase(),item.audio==='zxx'?t('playback.silent'):item.audio,item.quality].filter(Boolean).join(' · ')}))}
        onChange={([value])=>select(Number(value))}/>}
    </div>
    {status==='failed'&&providers}
    {unsaved&&<p role="status">{t('playback.unsaved')}</p>}
  </>
}
