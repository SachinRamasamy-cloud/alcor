import {useEffect,useRef,useState} from 'react'
import {Link,useParams,useSearchParams} from 'react-router-dom'
import {useQuery,useQueryClient} from '@tanstack/react-query'
import videojs from 'video.js'
import 'video.js/dist/video-js.css'
import './watch.css'
import {useMedia,useEpisodes} from '../catalogue'
import {api} from '../../shared/api/client'
import {resolveMediaId} from '../../shared/api/identity'
import {useAuth} from '../../shared/auth'
import {t} from '../../shared/content'
import {Button,ErrorState,Loading} from '../../shared/ui'
import {SelectMenu} from '../../shared/ui/select-menu'
import {historyEnabled,mergeEpisodes,useInventory,watchPath,type Saved,type Streams} from './library'

export default function Watch(){
  const {id=''}=useParams()
  const [params,setParams]=useSearchParams()
  const episode=params.get('episode')??''
  const media=useMedia('anime',id)
  const metadata=useEpisodes(id,!!media.data)
  const inventory=useInventory(id)
  const {userId,loading}=useAuth()
  if(media.error||inventory.error)return <ErrorState error={media.error??inventory.error!} retry={()=>location.reload()}/>
  if(loading||media.isPending||metadata.isPending||inventory.isPending)return <Loading variant="episodes"/>
  const {rows,playable}=mergeEpisodes(media.data,metadata.data?.data??[],inventory.data)
  const list=rows.filter(row=>playable.has(row.key))
  const index=list.findIndex(row=>row.key===episode)
  return <div className="shell page-body">
    <Link className="button button-ghost" to={'/anime/'+id}>{t('common.back')}</Link>
    <div className="page-heading"><h1>{media.data.title}</h1></div>
    {index<0?<p role="alert">{t('playback.unavailable')}</p>:<>
      <Session identity={id.startsWith('mal-')&&media.data.source_ids?.anilist?'anilist-'+media.data.source_ids.anilist:id} key={JSON.stringify([userId,id,episode])} reference={id} episode={episode} account={userId}/>
      <div className="my-6 flex flex-wrap items-center justify-between gap-3">
        {index>0&&<Link className="button button-secondary" to={watchPath(id,list[index-1].key)}>{t('playback.previous')}</Link>}
        <SelectMenu label={t('media.episodes')} placeholder={t('media.episodes')} multiple={false}
          values={[episode]} options={list.map(row=>({value:row.key,label:t('media.episodeLabel',{number:row.label})}))}
          onChange={([key])=>setParams({episode:key})}/>
        {index+1<list.length&&<Link className="button button-secondary" to={watchPath(id,list[index+1].key)}>{t('playback.next')}</Link>}
      </div>
    </>}
  </div>
}

type SessionProps={reference:string;episode:string;account:string|null}
function Session({reference,episode,account,identity}:SessionProps&{identity:string}){
  const source=useQuery({queryKey:['public','sources',reference,episode],gcTime:0,staleTime:Infinity,retry:false,
    queryFn:({signal})=>api<Streams>('/playback/resolve',{signal,method:'POST',body:JSON.stringify({reference,episode_key:episode})})})
  const history=useQuery({queryKey:['private',account,'position',reference],enabled:historyEnabled&&!!account,gcTime:0,retry:false,
    refetchOnWindowFocus:false,refetchOnReconnect:false,
    queryFn:async({signal})=>{
      const id=await resolveMediaId(identity,account!)
      if(!/^[0-9a-f-]{36}$/i.test(id))throw Error()
      const rows=await api<Saved[]>('/me/playback/'+id,{signal,accountId:account!})
      return {id,rows}
    }})
  if(source.error)return <ErrorState error={source.error} retry={()=>void source.refetch()}/>
  if(source.isPending||(historyEnabled&&account&&history.isPending))return <Loading variant="episodes"/>
  const saved=history.data?.rows.find(row=>row.episode_key===episode&&row.reference===reference)
  return <>
    {account&&!historyEnabled&&<p role="status">{t('playback.historyDisabled')}</p>}
    {history.error&&<p role="status">{t('playback.unsaved')}</p>}
    <Player reference={reference} episode={episode} account={account} streams={source.data} saved={saved} mediaId={history.data?.id}/>
  </>
}

function Player({reference,episode,account,streams,saved,mediaId}:SessionProps&{streams:Streams;saved?:Saved;mediaId?:string}){
  const host=useRef<HTMLDivElement>(null)
  const client=useQueryClient()
  const [source,setSource]=useState(()=>Math.max(0,streams.sources.findIndex(s=>s.audio===saved?.audio_language)))
  const [failed,setFailed]=useState(false)
  const [unsaved,setUnsaved]=useState(false)
  const position=useRef(saved&&saved.position_seconds<saved.duration_seconds?saved.position_seconds:0)
  const version=useRef(saved?.version??0)
  const queue=useRef(Promise.resolve())
  const subtitle=useRef(saved?.subtitle_language)
  const attempts=useRef(new Set<number>())
  const continuePlaying=useRef(false)
  useEffect(()=>{
    const el=document.createElement('video-js')
    el.className='video-js alcor-video'
    host.current!.appendChild(el)
    const stream=streams.sources[source]
    if(stream.url.startsWith('https://'))el.setAttribute('crossorigin','anonymous')
    const player=videojs(el,{controls:true,fluid:true,playsinline:true,preload:'metadata',
      playbackRates:[0.5,0.75,1,1.25,1.5,2],sources:[{src:stream.url,type:stream.type}],
      tracks:streams.subtitles.map(track=>({kind:'subtitles',src:track.url,srclang:track.language,label:track.language,
        default:track.language===(subtitle.current===undefined?'en':subtitle.current)}))})
    let loaded=false,started=false,blocked=false
    player.on('error',()=>{
      attempts.current.add(source)
      const next=streams.sources.findIndex((_,i)=>!attempts.current.has(i))
      if(next<0)setFailed(true)
      else setSource(next)
    })
    player.one('loadedmetadata',()=>{
      loaded=true
      if(position.current>0&&position.current<(player.duration()??0))player.currentTime(position.current)
      if(continuePlaying.current)void player.play()?.catch(()=>{ /* Keep manual play available. */ })
    })
    player.on('playing',()=>{started=true;continuePlaying.current=true})
    function checkpoint(){
      if(!loaded||!started||player.isDisposed())return
      const duration=player.duration()??0
      const time=player.currentTime()??0
      if(!Number.isFinite(duration)||!Number.isFinite(time)||duration<=0)return
      position.current=Math.min(duration,Math.max(0,time))
      subtitle.current=null
      const tracks=player.textTracks() as unknown as ArrayLike<TextTrack>
      for(let i=0;i<tracks.length;i++)if(tracks[i].mode==='showing')subtitle.current=tracks[i].language
      if(!account||!mediaId||blocked)return
      const data={reference,episode_key:episode,position_seconds:position.current,duration_seconds:duration,
        audio_language:stream.audio,subtitle_language:subtitle.current}
      queue.current=queue.current.then(async()=>{
        if(blocked)return
        const result=await api<{version:number}>('/me/playback/'+mediaId,{method:'PUT',accountId:account,
          keepalive:true,body:JSON.stringify({...data,version:version.current})})
        version.current=result.version
        void client.invalidateQueries({queryKey:['private',account,'playback']})
      }).catch(()=>{blocked=true;setUnsaved(true)})
    }
    function paused(){
      if(!player.error())continuePlaying.current=false
      checkpoint()
    }
    player.on('pause',paused)
    const timer=setInterval(()=>{if(!player.paused())checkpoint()},15000)
    window.addEventListener('pagehide',checkpoint)
    return ()=>{
      checkpoint()
      clearInterval(timer)
      window.removeEventListener('pagehide',checkpoint)
      player.off('pause',paused)
      player.dispose()
    }
  },[account,client,episode,mediaId,reference,source,streams])
  return <section className="alcor-watch">
    <div data-vjs-player ref={host}/>
    {failed&&<p role="alert">{t('playback.unavailable')} <Button variant="secondary" onClick={()=>location.reload()}>{t('common.retry')}</Button></p>}
    {unsaved&&<p role="status">{t('playback.unsaved')}</p>}
    {streams.sources.length>1&&<SelectMenu label={t('playback.source')} placeholder={t('playback.source')} multiple={false}
      values={[String(source)]} options={streams.sources.map((item,i)=>({value:String(i),label:[i+1,item.audio==='zxx'?t('playback.silent'):item.audio,item.quality].join(' · ')}))}
      onChange={([value])=>{attempts.current.clear();setFailed(false);setSource(Number(value))}}/>}
  </section>
}
