import {useQuery} from '@tanstack/react-query'
import {api,type EpisodePage,type Media} from '../../shared/api/client'
import type {components} from '../../shared/api/schema'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'

type Listing=components['schemas']['Listing']
export type Saved=components['schemas']['Saved']
export type Streams=components['schemas']['Streams']
export const enabled=import.meta.env.VITE_PLAYBACK_ENABLED!=='false'
export const historyEnabled=import.meta.env.VITE_PLAYBACK_HISTORY_ENABLED!=='false'
export const watchPath=(ref:string,key:string)=>'/anime/'+encodeURIComponent(ref)+'/watch?episode='+encodeURIComponent(key)
export function useInventory(ref:string,active=true){
  return useQuery({queryKey:['public','playback',ref],enabled:enabled&&active&&!!ref,retry:false,staleTime:60000,
    queryFn:({signal})=>api<Listing[]>('/playback/media/'+encodeURIComponent(ref)+'/episodes',{signal})})
}
export function useRecent(active=true){
  const {userId}=useAuth()
  const {ready}=useBackend()
  return useQuery({queryKey:['private',userId,'playback'],enabled:enabled&&historyEnabled&&active&&!!userId&&ready,retry:false,
    queryFn:({signal})=>api<Saved[]>('/me/playback',{signal,accountId:userId!})})
}
export function resumeText(row:Saved){
  const seconds=Math.floor(row.position_seconds)
  return Math.floor(seconds/60)+':'+String(seconds%60).padStart(2,'0')
}

export function mergeEpisodes(media:Pick<Media,'status'|'total_units'>,metadata:EpisodePage['data'],inventory:Listing[]){
  const byKey=new Map<string,EpisodePage['data'][number]&Pick<Listing,'modes'>>()
  const ambiguous=new Set<string>()
  const sourceKeys=new Map<string,string>()
  const playable=new Set<string>()
  const seen=new Set<string>()
  for(const row of metadata){
    if(byKey.has(row.key))ambiguous.add(row.key)
    else byKey.set(row.key,row)
  }
  if(media.status==='NOT_YET_RELEASED')return {rows:[...byKey.values()],playable}
  for(const row of inventory){
    if(seen.has(row.key))ambiguous.add(row.key)
    seen.add(row.key)
  }
  for(const {source_episode_id:id,key} of [...metadata,...inventory]){
    if(!id)continue
    const previous=sourceKeys.get(id)
    if(previous!==undefined&&previous!==key){
      ambiguous.add(previous)
      ambiguous.add(key)
    }
    sourceKeys.set(id,key)
  }
  const now=Date.now()
  for(const listing of inventory){
    const existing=byKey.get(listing.key)
    if(ambiguous.has(listing.key)||!(Date.parse(listing.released_at)<=now))continue
    if(existing){
      if(existing.source_episode_id&&listing.source_episode_id&&existing.source_episode_id!==listing.source_episode_id)continue
      if(existing.released_at&&!(Date.parse(existing.released_at)<=now))continue
      if(existing.label!==listing.label||(existing.kind??'regular')!==(listing.kind??'regular'))continue
      byKey.set(listing.key,{...existing,modes:listing.modes})
    }else byKey.set(listing.key,{...listing,order:byKey.size+1,filler:false,recap:false})
    playable.add(listing.key)
  }
  const rows=[...byKey.values()]
  const numbered=rows.every(row=>row.kind==='regular'&&row.key===row.label&&/^[1-9][0-9]*$/.test(row.key))
  if(numbered&&playable.size)rows.sort((a,b)=>Number(a.key)-Number(b.key))
  const count=media.total_units
  if(numbered&&!ambiguous.size&&media.status==='FINISHED'&&count&&Number.isInteger(count)&&count>rows.length&&count<=5000&&
    rows.every(row=>Number(row.key)<=count)){
    const complete=Array.from({length:count},(_,i)=>{
      const key=String(i+1)
      return byKey.get(key)??{key,label:key,order:i+1,kind:'regular' as const,filler:false,recap:false}
    })
    return {rows:complete,playable}
  }
  return {rows,playable}
}
