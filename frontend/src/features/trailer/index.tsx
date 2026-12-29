import {useEffect,useRef,useState} from 'react'
import {CirclePlay,Volume2,VolumeX,Pause,Play} from 'lucide-react'
import {Modal} from '../../shared/ui'
import type {Media} from '../../shared/api/client'
import {trailerSource} from './source'
import './trailer.css'

export function TrailerButton({media}:{media:Media}){
  const source=trailerSource(media)
  const [open,setOpen]=useState(false)
  const [failed,setFailed]=useState(false)
  if(!source)return null
  return <>
    <button type="button" className="trailer-trigger" onClick={()=>{setFailed(false);setOpen(true)}}>
      <CirclePlay size={19}/>Watch trailer
    </button>
    <Modal open={open} onOpenChange={setOpen} title={media.title+' · Trailer'} className="trailer-dialog">
      {source.embed?<iframe title={media.title+' trailer'} src={source.embed+'?autoplay=1'} allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen referrerPolicy="strict-origin-when-cross-origin"/>:
        failed?<p role="status">Trailer unavailable.</p>:<video src={source.direct!} autoPlay playsInline controls onError={()=>setFailed(true)}/>}
    </Modal>
  </>
}

export function TrailerPreview({media,embedBanner=false}:{media:Media;embedBanner?:boolean}){
  const source=trailerSource(media)
  if(source?.direct)return <Preview key={source.direct} url={source.direct}/>
  if(embedBanner&&source?.embed)return <EmbedBanner key={source.embed} embed={source.embed} title={media.title}/>
  return null
}

function EmbedBanner({embed,title}:{embed:string;title:string}){
  const frame=useRef<HTMLIFrameElement>(null)
  const [paused,setPaused]=useState(false)
  const [muted,setMuted]=useState(true)
  const [playing,setPlaying]=useState(false)
  const [failed,setFailed]=useState(false)
  const videoId=embed.split('/').pop()??''
  const origin=typeof window!=='undefined'?window.location.origin:''
  const params=new URLSearchParams({
    autoplay:'1',
    mute:'1',
    loop:'1',
    playlist:videoId,
    controls:'0',
    modestbranding:'1',
    rel:'0',
    iv_load_policy:'3',
    playsinline:'1',
    disablekb:'1',
    fs:'0',
    enablejsapi:'1',
    vq:'hd1080',
    ...(origin?{origin}:{}),
  })
  function command(func:string,args:unknown[]=[]){
    frame.current?.contentWindow?.postMessage(JSON.stringify({event:'command',func,args}),'https://www.youtube-nocookie.com')
  }
  useEffect(()=>{
    function onMessage(event:MessageEvent){
      if(event.origin!=='https://www.youtube-nocookie.com'&&event.origin!=='https://www.youtube.com')return
      if(typeof event.data!=='string')return
      try{
        const data=JSON.parse(event.data) as {event?:string;info?:{playerState?:number}|number}
        if(data.event==='onError'){
          setFailed(true)
          return
        }
        const state=typeof data.info==='number'?data.info:data.info?.playerState
        if(state===1){
          setPlaying(true)
          command('setPlaybackQuality',['hd1080'])
        }
      }catch{/* ignore unrelated postMessage payloads */}
    }
    window.addEventListener('message',onMessage)
    return ()=>window.removeEventListener('message',onMessage)
  },[])
  function onLoad(){
    frame.current?.contentWindow?.postMessage(JSON.stringify({event:'listening',id:'alcor-trailer'}),'https://www.youtube-nocookie.com')
    command('setPlaybackQuality',['hd1080'])
  }
  function togglePause(){
    const next=!paused
    setPaused(next)
    command(next?'pauseVideo':'playVideo')
  }
  function toggleMute(){
    const next=!muted
    setMuted(next)
    command(next?'mute':'unMute')
  }
  if(failed)return null
  const visible=playing&&!paused
  return <>
    <div className="trailer-embed-wrap" aria-hidden="true">
      <iframe
        ref={frame}
        className="trailer-embed-frame"
        style={{opacity:visible?1:0}}
        title={title+' trailer'}
        src={`${embed}?${params}`}
        allow="autoplay; encrypted-media; picture-in-picture"
        referrerPolicy="strict-origin-when-cross-origin"
        tabIndex={-1}
        onLoad={onLoad}
        onError={()=>setFailed(true)}
      />
    </div>
    {playing&&<div className="preview-options">
      <button type="button" aria-label={paused?'Resume trailer':'Pause trailer'} onClick={togglePause}>{paused?<Play/>:<Pause/>}</button>
      <button type="button" aria-label={muted?'Unmute trailer':'Mute trailer'} onClick={toggleMute}>{muted?<VolumeX/>:<Volume2/>}</button>
    </div>}
  </>
}

function Preview({url}:{url:string}){
  const film=useRef<HTMLVideoElement>(null)
  const [visible,setVisible]=useState(false)
  const [paused,setPaused]=useState(false)
  const [muted,setMuted]=useState(true)
  const [ended,setEnded]=useState(false)
  useEffect(()=>{
    const el=film.current
    if(!el||ended||!window.IntersectionObserver)return
    const preference=matchMedia('(prefers-reduced-motion: reduce)')
    const connection=(navigator as Navigator & {connection?:{saveData?:boolean}}).connection
    let inView=false,timer:number|undefined
    function update(){
      clearTimeout(timer)
      if(!el)return
      if(!inView||document.hidden||document.fullscreenElement||document.querySelector('[role=dialog]')||preference.matches||connection?.saveData){
        el.pause()
        setVisible(false)
        return
      }
      if(paused){el.pause();return}
      timer=window.setTimeout(()=>{
        if(!el.src)el.src=url
        void el.play().catch(error=>{if(error.name!=='AbortError')setEnded(true)})
      },el.src?0:2000)
    }
    const observer=new IntersectionObserver(([entry])=>{inView=entry.isIntersecting; update()})
    observer.observe(el)
    const modal=new MutationObserver(update)
    modal.observe(document.body,{childList:true})
    document.addEventListener('visibilitychange',update)
    document.addEventListener('fullscreenchange',update)
    preference.addEventListener('change',update)
    return ()=>{
      observer.disconnect()
      modal.disconnect()
      document.removeEventListener('visibilitychange',update)
      document.removeEventListener('fullscreenchange',update)
      preference.removeEventListener('change',update)
      clearTimeout(timer)
      el.pause()
    }
  },[url,paused,ended])
  if(ended)return null
  return <>
    <video ref={film} className="trailer-film" aria-hidden="true" style={{opacity:visible?1:0}} playsInline muted={muted}
      onPlaying={()=>setVisible(true)} onEnded={()=>setEnded(true)} onError={()=>setEnded(true)}/>
    {visible&&<div className="preview-options">
      <button type="button" aria-label={paused?'Resume preview':'Pause preview'} onClick={()=>setPaused(!paused)}>{paused?<Play/>:<Pause/>}</button>
      <button type="button" aria-label={muted?'Unmute preview':'Mute preview'} onClick={()=>setMuted(!muted)}>{muted?<VolumeX/>:<Volume2/>}</button>
    </div>}
  </>
}
