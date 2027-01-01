import {useEffect,useId,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import {ArrowLeft,ArrowUpRight,Check,ChevronLeft,ChevronRight,Play,AudioLines,SlidersHorizontal,X} from 'lucide-react'
import {Link,useParams,useSearchParams} from 'react-router-dom'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import './watch.css'
import {useMedia,useEpisodes} from '../catalogue'
import {api,type EpisodePage} from '../../shared/api/client'
import {resolveMediaId} from '../../shared/api/identity'
import {useAuth} from '../../shared/auth'
import {t} from '../../shared/content'
import {Button,ErrorState,Loading,Pagination} from '../../shared/ui'
import {SelectMenu} from '../../shared/ui/select-menu'
import type {components} from '../../shared/api/schema'
import {MegaPlayer} from './megaplay'
import {ProviderOptions} from './provider-options'
import {historyEnabled,mergeEpisodes,playbackReference,useInventory,watchPath,type Saved,type Streams} from './library'

// One active-time budget per episode, including discovery and source failover.
// A paused player with metadata can legitimately be waiting for a user gesture.
function startupClock(expire:()=>void){
  const configured=Number(import.meta.env.VITE_PLAYBACK_STARTUP_MS)
  const limit=Number.isInteger(configured)&&configured>=500&&configured<=60000?configured:36000
  let remaining=limit, since=0, timer:number|undefined
  function pause(){
    if(timer===undefined)return
    window.clearTimeout(timer)
    timer=undefined
    remaining=Math.max(0,remaining-(performance.now()-since))
  }
  function resume(){
    if(timer!==undefined)return
    since=performance.now()
    timer=window.setTimeout(expire,remaining)
  }
  function ready(){
    pause()
    remaining=limit
  }
  return {pause,resume,ready}
}
type Clock=ReturnType<typeof startupClock>

export default function Watch(){
  const {id=''}=useParams()
  const [params]=useSearchParams()
  const episode=params.get('episode')??''
  useEffect(()=>{window.scrollTo(0,0)},[episode])
  const [attempt,setAttempt]=useState(0)
  return <WatchAttempt key={JSON.stringify([id,episode,attempt])} id={id} episode={episode}
    retry={()=>setAttempt(n=>n+1)}/>
}

function WatchAttempt({id,episode,retry}:{id:string;episode:string;retry:()=>void}){
  const [expired,setExpired]=useState(false)
  const [clock]=useState(()=>startupClock(()=>setExpired(true)))
  useLayoutEffect(()=>{
    clock.resume()
    return clock.pause
  },[clock])
  if(expired)return <div className="shell page-body alcor-watch">
    <ErrorState error={new Error(t('playback.unavailable'))} retry={retry}/>
  </div>
  return <WatchEpisode id={id} episode={episode} clock={clock} retry={retry}/>
}

function WatchEpisode({id,episode,clock,retry}:{id:string;episode:string;clock:Clock;retry:()=>void}){
  const media=useMedia('anime',id)
  const reference=playbackReference(id,media.data)
  // The same title-level request includes metadata for subsequent episodes.
  const metadata=useEpisodes(reference,!!media.data||/^anilist-[1-9][0-9]*$/.test(reference))
  const inventory=useInventory(reference,!id.startsWith('mal-')||!!media.data)
  const {userId,loading}=useAuth()
  const merged=media.data&&mergeEpisodes(media.data,metadata.data?.data??[],inventory.data??[])
  const list=merged?.rows.filter(row=>merged.playable.has(row.key))??[]
  const index=list.findIndex(row=>row.key===episode)
  const current=list[index]
  const waiting=!current&&(inventory.partial||inventory.isFetching)
  const pending=loading||media.isPending||inventory.isPending
  const settled=!!media.error||(!pending&&!waiting&&!current)
  useEffect(()=>{if(settled)clock.pause()},[settled,clock])
  if(media.error)return <ErrorState error={media.error} retry={retry}/>
  if(pending||!media.data)return <div className="shell page-body alcor-watch"><Loading variant="video"/></div>
  const providers=media.data.providerLinks?.length
    ?<ProviderOptions links={media.data.providerLinks} episode={episode}/>:null
  const artwork=media.data.banner_url||media.data.image_url
  const title=<div className="watch-title">
    <h1><Link to={'/anime/'+id}>{media.data.title} <ArrowUpRight size={18} aria-hidden="true"/></Link></h1>
    {current&&<p>{t('media.episodeLabel',{number:current.label})}
      {current.title&&current.title!==media.data.title&&<> · {current.title}</>}</p>}
  </div>
  return <div className="shell page-body alcor-watch">
    <div className="watch-topbar">
      <Link className="watch-back" to={'/anime/'+id} aria-label={t('common.back')} title={t('common.back')}>
        <ArrowLeft size={18} aria-hidden="true"/>
      </Link>
      <span className="watch-topbar-title">{media.data.title}{current?` · ${t('media.episodeLabel',{number:current.label})}`:''}</span>
    </div>
    {waiting?<Loading variant="video"/>:!current?<>{title}
      <ErrorState error={inventory.error??new Error(t('playback.unavailable'))} retry={()=>{clock.ready();clock.resume();void inventory.refetch()}}/>
      {providers}
    </>:
      <Session clock={clock} retry={retry}
        key={JSON.stringify([userId,reference,episode])} reference={reference} episode={episode} account={userId}
        providers={providers}
        poster={current.image_url||media.data.banner_url||undefined}>{title}</Session>}
    {list.length>0&&<EpisodeCards key={episode} reference={reference} rows={list} index={index} artwork={artwork}/>}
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

type SessionProps={clock:Clock;retry:()=>void;reference:string;episode:string;account:string|null;poster?:string;children:ReactNode;providers:ReactNode}
function resolveSources(reference:string,episode:string,signal:AbortSignal,complete=false){
  return api<Streams|components['schemas']['Embedded']>(complete?'/playback/resolve?complete=true':'/playback/resolve',{signal,method:'POST',body:JSON.stringify({reference,episode_key:episode})})
}
function Session({reference,episode,account,poster,children,providers,clock,retry}:SessionProps){
  const sessionId=useId()
  const source=useQuery({queryKey:['public','sources',reference,episode,account,sessionId],gcTime:0,staleTime:Infinity,retry:false,
    queryFn:({signal})=>resolveSources(reference,episode,signal)})
  const history=useQuery({queryKey:['private',account,'position',reference],enabled:historyEnabled&&!!account,gcTime:0,retry:false,
    refetchOnWindowFocus:false,refetchOnReconnect:false,
    queryFn:async({signal})=>{
      const id=await resolveMediaId(reference,account!)
      if(!/^[0-9a-f-]{36}$/i.test(id))throw Error()
      const rows=await api<Saved[]>('/me/playback/'+id,{signal,accountId:account!})
      return {id,rows}
    }})
  // The backend inventory verifies release and identity. AniZip only enriches it.
  const embedded=source.data&&'embed' in source.data
  const unavailable=!!source.error||!!embedded||(source.data&&'sources' in source.data&&source.data.sources.length===0)
  useEffect(()=>{if(unavailable)clock.pause()},[unavailable,clock])
  if(source.error)return <>{children}<ErrorState error={source.error} retry={retry}/>{providers}</>
  if(source.isPending)return <Loading variant="video"/>
  if('embed' in source.data){
    if(history.isLoading)return <Loading variant="video"/>
    const saved=history.data?.rows.find(row=>row.episode_key===episode&&row.reference===reference)
    return <>
      <MegaPlayer reference={reference} episode={episode} account={account}
        mediaId={history.data?.id} saved={saved} mal={source.data.mal_id} anikoto={source.data.anikoto}/>
      <div className="watch-info">{children}</div>
      {account&&!historyEnabled&&<p role="status">{t('playback.historyDisabled')}</p>}
      {history.error&&<p role="status">{t('playback.unsaved')}</p>}
      {providers}
    </>
  }
  if(!source.data.sources.length)return <>{children}<p role="alert">{t('playback.unavailable')} <Button variant="secondary" onClick={retry}>{t('common.retry')}</Button></p>{providers}</>
  const saved=history.data?.rows.find(row=>row.episode_key===episode&&row.reference===reference)
  return <>
    <Player clock={clock} reference={reference} episode={episode} account={account} streams={source.data} saved={saved}
      poster={poster} mediaId={history.data?.id} providers={providers} retry={retry}>{children}</Player>
    {account&&!historyEnabled&&<p role="status">{t('playback.historyDisabled')}</p>}
    {history.error&&<p role="status">{t('playback.unsaved')}</p>}
  </>
}

type QualityOption={id:string;label:string;height:number}
type VhsRepresentation={id:string;height?:number;bandwidth?:number;enabled:(value?:boolean)=>boolean}
type VhsTech={vhs?:{representations?:()=>VhsRepresentation[]}}

function Player({reference,episode,account,streams,saved,mediaId,poster:artwork,providers,retry,children,clock}:SessionProps&{streams:Streams;saved?:Saved;mediaId?:string}){
  // Changing the AniZip poster must not dispose a healthy Video.js instance.
  const [poster]=useState(artwork)
  const host=useRef<HTMLDivElement>(null)
  const playerRef=useRef<ReturnType<typeof videojs>|null>(null)
  const settingsRef=useRef<HTMLDivElement>(null)
  const client=useQueryClient()
  const [source,setSource]=useState(()=>Math.max(0,streams.sources.findIndex(s=>s.audio===saved?.audio_language)))
  const [sources,setSources]=useState(streams.sources)
  const [status,setStatus]=useState<'ready'|'checking'|'failed'>('ready')
  const [menuOpen,setMenuOpen]=useState(false)
  const [qualities,setQualities]=useState<QualityOption[]>([])
  const [selectedQuality,setSelectedQuality]=useState<string>('auto')
  const available=useRef(streams.sources)
  const completeSources=useRef<(()=>Promise<void>)|null>(null)
  const historyId=useRef(mediaId)
  const interacted=useRef(false)
  const protectHistory=useRef<Saved|undefined>(undefined)
  const metadataReady=useRef(false)
  const [unsaved,setUnsaved]=useState(false)
  const position=useRef(saved&&saved.position_seconds<saved.duration_seconds?saved.position_seconds:0)
  const previousDuration=useRef(saved?.duration_seconds)
  const blocked=useRef(false)
  const version=useRef(saved?.version??0)
  const queue=useRef(Promise.resolve())
  const subtitle=useRef(saved?.subtitle_language)
  const attempts=useRef(new Set<number>())
  const manualChoice=useRef(false)
  const continuePlaying=useRef(false)
  const rate=useRef(1)
  const stream=sources[source]
  const failed=status==='failed'
  const modes=[...new Set(sources.map(item=>item.mode?.toUpperCase()).filter((value):value is string=>Boolean(value)))]
  const activeMode=stream?.mode?.toUpperCase()??modes[0]??''
  const filteredSources=sources.map((item,index)=>({item,index})).filter(({item})=>!activeMode||item.mode?.toUpperCase()===activeMode)
  const alternative=sources.findIndex(s=>s.mode&&s.mode!==stream?.mode)
  const serverCounts=new Map<string,number>()
  for(const {item} of filteredSources){
    const key=item.server||'Server'
    serverCounts.set(key,(serverCounts.get(key)??0)+1)
  }
  const serverSeen=new Map<string,number>()
  const serverOptions=filteredSources.map(({item,index})=>{
    const base=item.server||'Server'
    const count=(serverSeen.get(base)??0)+1
    serverSeen.set(base,count)
    const label=(serverCounts.get(base)??0)>1?`${base} ${count}`:base
    const quality=item.quality&&item.quality!=='Auto'?item.quality:''
    return {index,label,quality,audio:item.audio==='zxx'?t('playback.silent'):item.audio!== 'und'?item.audio:''}
  })
  const activeQualityLabel=selectedQuality==='auto'
    ?(stream?.quality||'Auto')
    :(qualities.find(q=>q.id===selectedQuality)?.label??'Auto')
  function select(index:number,manual=true){
    if(index===source){setMenuOpen(false);return}
    clock.ready()
    clock.resume()
    manualChoice.current=manual
    attempts.current.clear()
    setSelectedQuality('auto')
    setQualities([])
    setStatus('ready')
    setMenuOpen(false)
    setSource(index)
  }
  function selectMode(mode:string){
    const target=sources.findIndex(item=>item.mode?.toUpperCase()===mode)
    if(target>=0)select(target)
  }
  function selectQuality(id:string){
    setSelectedQuality(id)
    const tech=playerRef.current?.tech(true) as VhsTech|undefined
    const reps=tech?.vhs?.representations?.()??[]
    if(!reps.length)return
    if(id==='auto')reps.forEach(rep=>rep.enabled(true))
    else reps.forEach(rep=>rep.enabled(String(rep.id)===id))
  }
  useEffect(()=>{
    if(!menuOpen)return
    function onPointerDown(event:MouseEvent){
      if(!settingsRef.current?.contains(event.target as Node))setMenuOpen(false)
    }
    function onKeyDown(event:KeyboardEvent){
      if(event.key==='Escape')setMenuOpen(false)
    }
    document.addEventListener('mousedown',onPointerDown)
    document.addEventListener('keydown',onKeyDown)
    return ()=>{
      document.removeEventListener('mousedown',onPointerDown)
      document.removeEventListener('keydown',onKeyDown)
    }
  },[menuOpen])
  useEffect(()=>{
    if(!streams.pending)return
    const controller=new AbortController()
    let request:Promise<void>|undefined
    function complete(){
      request??=resolveSources(reference,episode,controller.signal,true).then(result=>{
        if(controller.signal.aborted||!('sources' in result))return
        const extra=result.sources.filter(item=>!available.current.some(old=>
          old.url===item.url&&old.type===item.type&&old.mode===item.mode&&old.audio===item.audio))
        if(extra.length){
          available.current=[...available.current,...extra]
          setSources(available.current)
        }
      }).catch(()=>{ /* A failed completion is retried only on explicit retry. */ })
      return request
    }
    completeSources.current=complete
    // Join the server's active resolution before the last checks finish.
    const timer=window.setTimeout(complete,0)
    return ()=>{
      window.clearTimeout(timer)
      controller.abort()
      completeSources.current=null
    }
  },[streams.pending,reference,episode])
  useEffect(()=>{
    if(historyId.current||!mediaId)return
    historyId.current=mediaId
    if(!saved)return
    version.current=saved.version
    // Late history must neither move an active viewer nor overwrite their
    // saved position with playback started before the lookup completed.
    if(interacted.current||manualChoice.current||attempts.current.size){
      if(saved.position_seconds>0){
        protectHistory.current=saved
      }
      return
    }
    previousDuration.current=saved.duration_seconds
    position.current=saved.position_seconds<saved.duration_seconds?saved.position_seconds:0
    subtitle.current=saved.subtitle_language
    const preferred=available.current.findIndex((item,i)=>item.audio===saved.audio_language&&!attempts.current.has(i))
    if(preferred>=0&&preferred!==source){
      const task=window.setTimeout(()=>{
        if(!interacted.current&&!manualChoice.current)setSource(preferred)
      },0)
      return ()=>window.clearTimeout(task)
    }
    const player=playerRef.current
    if(player&&metadataReady.current&&position.current>0&&player.duration()===saved.duration_seconds){
      player.currentTime(position.current)
    }
    if(player&&saved.subtitle_language!==undefined){
      const tracks=player.textTracks() as unknown as ArrayLike<TextTrack>
      for(let i=0;i<tracks.length;i++){
        if(tracks[i].kind==='subtitles')tracks[i].mode=tracks[i].language===saved.subtitle_language?'showing':'disabled'
      }
    }
  },[mediaId,saved,source])
  useEffect(()=>{
    if(failed||!stream){clock.pause();return}
    clock.resume()
    const el=document.createElement('video-js')
    el.className='video-js alcor-video'
    host.current!.appendChild(el)
    const controller=new AbortController()
    if(stream.url.startsWith('https://'))el.setAttribute('crossorigin','anonymous')
    const connection=(navigator as Navigator & {connection?:{saveData?:boolean;effectiveType?:string}}).connection
    const conserve=connection?.saveData||['slow-2g','2g'].includes(connection?.effectiveType??'')
    const player=videojs(el,{controls:true,fill:true,playsinline:true,preload:conserve?'metadata':'auto',poster,
      controlBar:{skipButtons:{backward:10,forward:10},volumePanel:{inline:false},remainingTimeDisplay:false},
      userActions:{hotkeys:true},playbackRates:[0.5,0.75,1,1.25,1.5,1.75,2],
      sources:[{src:stream.url,type:stream.type}],
      tracks:streams.subtitles.map(track=>({kind:'subtitles',src:track.url,srclang:track.language,label:track.language,
        default:track.language===(subtitle.current===undefined?'en':subtitle.current)}))})
    playerRef.current=player
    let loaded=false,started=false
    function syncQualities(){
      const tech=player.tech(true) as VhsTech|undefined
      const reps=tech?.vhs?.representations?.()??[]
      if(!reps.length)return
      const byHeight=new Map<number,QualityOption>()
      for(const rep of reps){
        const height=rep.height??0
        if(height<=0)continue
        const label=`${height}p`
        if(!byHeight.has(height))byHeight.set(height,{id:String(rep.id),label,height})
      }
      const list=[...byHeight.values()].sort((a,b)=>b.height-a.height)
      if(list.length)setQualities(list)
    }
    // Some media requests hang without firing a Video.js error. A real play
    // or initial metadata request gets one timer, never renewed by waiting events.
    let stall:number|undefined, switching=false
    function disarm(){
      window.clearTimeout(stall)
      stall=undefined
    }
    function arm(){
      if(stall!==undefined||switching||controller.signal.aborted)return
      stall=window.setTimeout(()=>void recover(),8000)
    }
    async function recover(){
      if(switching||controller.signal.aborted||player.isDisposed())return
      switching=true
      disarm()
      attempts.current.add(source)
      clock.resume()
      if(!manualChoice.current){
        const fallback=()=>{
          const options=available.current
          const tried=new Set([...attempts.current].map(i=>options[i].server))
          // Failed URLs stay excluded for this attempt even when another
          // provider returns the same URL under a different server name.
          const rejected=new Set([...attempts.current].map(i=>options[i].url))
          const matches=(candidate:typeof stream)=>
            !rejected.has(candidate.url)&&candidate.audio===stream.audio&&candidate.mode===stream.mode
          const other=options.findIndex(candidate=>matches(candidate)&&!tried.has(candidate.server))
          return other>=0?other:options.findIndex(matches)
        }
        let next=fallback()
        if(next<0&&completeSources.current){
          setStatus('checking')
          await completeSources.current()
          if(controller.signal.aborted||manualChoice.current)return
          next=fallback()
        }
        if(next>=0){
          setStatus('ready')
          return setSource(next)
        }
      }
      setStatus('failed')
    }
    player.one('error',recover)
    arm()
    player.on('waiting',()=>{if(!player.paused())arm()})
    player.one('loadedmetadata',()=>{
      loaded=true
      metadataReady.current=true
      player.playbackRate(rate.current)
      syncQualities()
      const duration=player.duration()??0
      if(position.current>0&&position.current<duration&&previousDuration.current===duration)player.currentTime(position.current)
      else if(position.current>0)continuePlaying.current=false
      if(player.paused()&&!continuePlaying.current){disarm();clock.pause()}
      if(continuePlaying.current)void player.play()?.catch(error=>{
        if(controller.signal.aborted||switching||!player.paused())return
        if(error?.name==='NotAllowedError'){
          continuePlaying.current=false
          disarm()
          clock.pause()
        }
      })
    })
    player.on('loadeddata',()=>{if(player.paused()&&!continuePlaying.current){disarm();clock.ready()}syncQualities()})
    player.on('ratechange',()=>{if(loaded)rate.current=player.playbackRate()??1})
    player.on('play',()=>{arm();clock.resume();interacted.current=true;continuePlaying.current=true})
    player.on('seeking',()=>{if(!historyId.current)interacted.current=true})
    player.on('playing',()=>{disarm();clock.ready();interacted.current=true;started=true;continuePlaying.current=true;syncQualities()})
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
      const destination=historyId.current
      if(!account||!destination||blocked.current)return
      const guard=protectHistory.current
      if(guard){
        if(guard.duration_seconds!==duration||position.current<guard.position_seconds){
          setUnsaved(true)
          return
        }
        protectHistory.current=undefined
        setUnsaved(false)
      }
      const data={reference,episode_key:episode,position_seconds:position.current,duration_seconds:duration,
        audio_language:stream.audio,subtitle_language:subtitle.current}
      queue.current=queue.current.then(async()=>{
        if(blocked.current)return
        const result=await api<{version:number}>('/me/playback/'+destination,{method:'PUT',accountId:account,
          keepalive:true,body:JSON.stringify({...data,version:version.current})})
        version.current=result.version
        void client.invalidateQueries({queryKey:['private',account,'playback']})
      }).catch(()=>{blocked.current=true;setUnsaved(true)})
    }
    function paused(){
      if(!player.error()&&!switching){continuePlaying.current=false;if(loaded){disarm();clock.pause()}}
      checkpoint()
    }
    player.on('pause',paused)
    const timer=setInterval(()=>{if(!player.paused())checkpoint()},15000)
    window.addEventListener('pagehide',checkpoint)
    return ()=>{
      disarm()
      controller.abort()
      checkpoint()
      clearInterval(timer)
      window.removeEventListener('pagehide',checkpoint)
      player.off('pause',paused)
      metadataReady.current=false
      playerRef.current=null
      player.dispose()
    }
  },[account,client,clock,episode,failed,poster,reference,source,stream,streams])
  return <>
    <div data-vjs-player className={`watch-player-frame${menuOpen?' menu-open':''}`}>
      <div className="watch-host" hidden={status!=='ready'} ref={host}/>
      {(sources.length>1||qualities.length>0)&&<div ref={settingsRef} className="watch-overlay-controls">
        <button type="button" className="watch-overlay-trigger" aria-label={t('playback.source')} aria-haspopup="dialog" aria-expanded={menuOpen} onClick={()=>setMenuOpen(open=>!open)}>
          <SlidersHorizontal size={14} aria-hidden="true"/>
          <span>{[stream.server,activeMode,activeQualityLabel].filter(Boolean).join(' · ')}</span>
        </button>
        {menuOpen&&<div className="watch-settings-panel" role="dialog" aria-label={t('playback.source')}>
          <div className="watch-settings-head">
            <span>Playback options</span>
            <button type="button" className="watch-settings-close" aria-label={t('common.close')} onClick={()=>setMenuOpen(false)}><X size={15}/></button>
          </div>
          {modes.length>1&&<div className="watch-settings-group">
            <p className="watch-settings-label">Audio</p>
            <div className="watch-mode-tabs">
              {modes.map(mode=><button type="button" key={mode} aria-pressed={mode===activeMode} onClick={()=>selectMode(mode)}>{mode}</button>)}
            </div>
          </div>}
          {qualities.length>0&&<div className="watch-settings-group">
            <p className="watch-settings-label">Resolution</p>
            <div className="watch-quality-grid">
              <button type="button" aria-pressed={selectedQuality==='auto'} onClick={()=>selectQuality('auto')}>Auto</button>
              {qualities.map(option=><button type="button" key={option.id} aria-pressed={selectedQuality===option.id} onClick={()=>selectQuality(option.id)}>{option.label}</button>)}
            </div>
          </div>}
          {serverOptions.length>1&&<div className="watch-settings-group">
            <p className="watch-settings-label">Server</p>
            <div className="watch-server-list">
              {serverOptions.map(option=><button type="button" key={option.index} aria-pressed={option.index===source} onClick={()=>select(option.index)}>
                <span>{option.label}</span>
                {option.quality&&<small>{option.quality}</small>}
                {option.index===source&&<Check size={14} aria-hidden="true"/>}
              </button>)}
            </div>
          </div>}
        </div>}
      </div>}
      {status!=='ready'&&<div className="watch-recovery">
        {status==='checking'?<p role="status">{t('playback.checking')}</p>:<>
          <p role="alert">{t('playback.failed')}</p>
          <div className="flex flex-wrap justify-center gap-3">
            <Button variant="secondary" onClick={retry}>{t('common.retry')}</Button>
            {sources.length>1&&<Button variant="secondary" onClick={()=>setMenuOpen(true)}>Switch server</Button>}
            {alternative>=0&&<Button variant="secondary" onClick={()=>select(alternative)}>
              {t('playback.tryMode',{mode:sources[alternative].mode!.toUpperCase()})}
            </Button>}
          </div>
        </>}
      </div>}
    </div>
    <div className="watch-info">{children}</div>
    {status==='failed'&&providers}
    {unsaved&&<p role="status">{t('playback.unsaved')}</p>}
  </>
}
