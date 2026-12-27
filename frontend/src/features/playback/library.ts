import {useQuery} from '@tanstack/react-query'
import {api,type EpisodePage,type Media} from '../../shared/api/client'
import type {components} from '../../shared/api/schema'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'

type Listing=components['schemas']['Listing']
export type Saved=components['schemas']['Saved']
export type Streams=components['schemas']['Streams']
export const enabled=import.meta.env.VITE_PLAYBACK_ENABLED==='true'
export const historyEnabled=import.meta.env.VITE_PLAYBACK_HISTORY_ENABLED!=='false'
export const watchPath=(ref:string,key:string)=>'/anime/'+encodeURIComponent(ref)+'/watch?episode='+encodeURIComponent(key)
export function useInventory(ref:string,active=true){
  return useQuery({queryKey:['public','playback',ref],enabled:enabled&&active&&!!ref,retry:false,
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
  const rows=[...metadata]
  const playable=new Set<string>()
  if(media.status==='NOT_YET_RELEASED')return {rows,playable}
  for(const listing of inventory){
    const existing=metadata.find(ep=>ep.key===listing.key)
    if(existing){
      if(existing.source_episode_id&&listing.source_episode_id&&existing.source_episode_id!==listing.source_episode_id)continue
      if(existing.released_at&&Date.parse(existing.released_at)>Date.now())continue
      if(existing.label!==listing.label)continue
    }else rows.push({...listing,order:rows.length+1,filler:false,recap:false})
    playable.add(listing.key)
  }
  const count=media.total_units
  if(media.status==='FINISHED'&&count&&Number.isInteger(count)&&count>rows.length&&count<=5000){
    const numbered=new Map(rows.map(row=>[row.key,row]))
    // Never infer positions for padded keys, specials or ambiguous numbering.
    if(numbered.size===rows.length&&rows.every(row=>row.kind==='regular'&&row.key===row.label&&
      /^[1-9][0-9]*$/.test(row.key)&&Number(row.key)<=count)){
      const complete=Array.from({length:count},(_,i)=>{
        const key=String(i+1)
        return numbered.get(key)??{key,label:key,order:i+1,kind:'regular' as const,filler:false,recap:false}
      })
      return {rows:complete,playable}
    }
  }
  return {rows,playable}
}
