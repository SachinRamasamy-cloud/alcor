import {useCallback,useEffect,useRef,useState} from 'react'
import {useQueryClient} from '@tanstack/react-query'
import {api} from '../../shared/api/client'
import {t} from '../../shared/content'
import {resumeText,type Saved} from './library'

const origin='https://megaplay.buzz'
type Tick={time:number;duration:number}
type Props={anikoto?:Record<string,number>;reference:string;episode:string;mal:number|null;account:string|null;mediaId?:string;saved?:Saved}

function parseMessage(input:unknown):Tick|'error'|'complete'|null{
  if(typeof input==='string'){
    if(input.length>4096)return null
    try{input=JSON.parse(input)}catch{return null}
  }
  if(!input||typeof input!=='object')return null
  const data=input as Record<string,unknown>
  if(data.channel!==undefined&&data.channel!=='megacloud')return null
  if(data.event==='error'||data.event==='complete')return data.event
  const time=data.type==='watching-log'?data.currentTime:data.event==='time'?data.time:null
  const duration=data.duration
  return typeof time==='number'&&Number.isFinite(time)&&time>=0&&typeof duration==='number'&&
    Number.isFinite(duration)&&duration>0&&time<=duration?{time,duration}:null
}

export function MegaPlayer({anikoto,reference,episode,mal,account,mediaId,saved}:Props){
  const client=useQueryClient()
  const frame=useRef<HTMLIFrameElement>(null)
  const [mode,setMode]=useState<'sub'|'dub'>(saved?.audio_language==='en'?'dub':'sub')
  const [route,setRoute]=useState(0)
  const [consent,setConsent]=useState(false)
  const [attempt,setAttempt]=useState(0)
  const [status,setStatus]=useState<'loading'|'ready'|'playing'|'failed'>('loading')
  const [unsaved,setUnsaved]=useState(false)
  const version=useRef(saved?.version??0)
  const queue=useRef(Promise.resolve())
  const blocked=useRef(false)
  const floor=useRef(saved&&saved.position_seconds<saved.duration_seconds?saved.position_seconds:0)
  const match=/^anilist-([1-9]\d{0,9})$/.exec(reference)
  const id=anikoto?.[mode]
  const primary=Number.isSafeInteger(id)&&Number(id)>0&&Number(id)<1e10
  const paths=[
    ...(primary?[{name:'AniKoto',path:'s-2/'+id}]:[]),
    {name:'AniList',path:'ani/'+match?.[1]+'/'+episode},
    ...(mal&&Number.isSafeInteger(mal)&&mal>0?[{name:'MAL',path:'mal/'+mal+'/'+episode}]:[])
  ]
  const selected=paths[route]??paths[0]
  const url=origin+'/stream/'+selected.path+'/'+mode
  const recover=primary&&route+1<paths.length
  const failed=useCallback(()=>{
    if(recover){setRoute(route+1);restart()}
    else setStatus('failed')
  },[recover,route])
  function restart(){
    setStatus('loading')
    setAttempt(n=>n+1)
  }

  useEffect(()=>{
    const active=frame.current
    if(!active)return
    let latest:Tick|undefined
    let last=-1
    let finished=false
    const timer=window.setTimeout(()=>setStatus(s=>s==='loading'?'failed':s),36000)
    function save(){
      if(!latest||!account||!mediaId||blocked.current||latest.time===last||latest.time<floor.current)return
      const {time,duration}=latest
      if(time===0)return
      last=time
      floor.current=time<duration?time:0
      const payload={reference,episode_key:episode,position_seconds:time,duration_seconds:duration,
        audio_language:mode==='dub'?'en':'ja',subtitle_language:null}
      queue.current=queue.current.then(async()=>{
        if(blocked.current)return
        const result=await api<{version:number}>('/me/playback/'+mediaId,{method:'PUT',accountId:account,
          keepalive:true,body:JSON.stringify({...payload,version:version.current})})
        version.current=result.version
        void client.invalidateQueries({queryKey:['private',account,'playback']})
      }).catch(()=>{blocked.current=true;setUnsaved(true)})
    }
    function receive(event:MessageEvent){
      if(finished||event.origin!==origin||!event.source||event.source!==active?.contentWindow)return
      const tick=parseMessage(event.data)
      if(!tick)return
      if(tick==='error'){
        finished=true
        save()
        failed()
      }else if(tick==='complete'){
        if(!latest)return
        finished=true
        latest={time:latest.duration,duration:latest.duration}
        save()
      }else{
        latest=tick
        setStatus('playing')
        if(last<0)save()
      }
    }
    window.addEventListener('message',receive)
    window.addEventListener('pagehide',save)
    const interval=window.setInterval(save,15000)
    return ()=>{
      window.clearTimeout(timer)
      window.clearInterval(interval)
      window.removeEventListener('message',receive)
      window.removeEventListener('pagehide',save)
      save()
    }
  },[account,attempt,client,consent,episode,failed,mediaId,mode,reference,url])

  if(!match||!/^([1-9]\d{0,8})$/.test(episode))return <p role="alert">{t('playback.unavailable')}</p>
  if(!consent)return <div className="megaplay-stage megaplay-prompt">
    <p>MegaPlay is an external player. It may show ads or open new tabs.</p>
    <button type="button" className="button cinema-play" onClick={()=>setConsent(true)}>Load MegaPlay</button>
  </div>
  return <>
    <div className="megaplay-stage">
      {status==='failed'?<div className="watch-recovery"><p role="alert">{t('playback.failed')}</p></div>:
        <iframe key={attempt} ref={frame} title={'MegaPlay · Episode '+episode+' · '+mode.toUpperCase()}
          src={url} referrerPolicy="strict-origin"
          allow="fullscreen; picture-in-picture; autoplay" allowFullScreen
          onLoad={()=>setStatus(s=>s==='loading'?'ready':s)} onError={failed}/>}
    </div>
    <div className="watch-mode-tabs megaplay-controls">
      {(['sub','dub'] as const).map(value=><button key={value} type="button" aria-pressed={mode===value}
        onClick={()=>{if(value!==mode){setMode(value);setRoute(0);restart()}}}>{value.toUpperCase()}</button>)}
      <button type="button" onClick={restart}>{t('common.retry')}</button>
      <span role="status">{selected.name}</span>
      {paths.length>1&&<button type="button" onClick={()=>{setRoute((route+1)%paths.length);restart()}}>
        {route===paths.length-1?'Use original link':'Try alternate link'}
      </button>}
      {saved&&saved.position_seconds>0&&saved.position_seconds<saved.duration_seconds&&
        <span>Saved at {resumeText(saved)}</span>}
    </div>
    {unsaved&&<p role="status">{t('playback.unsaved')}</p>}
  </>
}
