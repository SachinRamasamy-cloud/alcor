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
export function playbackReference(id:string,media?:Pick<Media,'source_ids'|'media_type'>){
  const target=media?.source_ids?.anilist
  return id.startsWith('mal-')&&media?.media_type==='anime'&&media.source_ids?.mal===id.slice(4)&&
    target&&/^[1-9][0-9]{0,9}$/.test(target)?'anilist-'+target:id
}

export function useInventory(ref:string,active=true){
  const ready=enabled&&active&&!!ref
  const path='/playback/media/'+encodeURIComponent(ref)+'/episodes'
  const initial=useQuery<{rows:Listing[];partial:boolean}>({queryKey:['public','playback',ref],enabled:ready,retry:false,
    staleTime:q=>q.state.data?.rows.length?60000:10000,
    queryFn:async({signal})=>{
      let partial=false
      const rows=await api<Listing[]>(path,{signal,onHeaders:h=>{partial=h.get('X-Alcor-Pending')==='1'}})
      return {rows,partial}
    }})
  const pending=Boolean(ready&&initial.data?.partial)
  // One completion read per initial snapshot, shared across details and watch.
  const final=useQuery({queryKey:['public','playback',ref,'complete',initial.dataUpdatedAt],
    enabled:pending,staleTime:Infinity,gcTime:60000,retry:false,
    queryFn:({signal})=>api<Listing[]>(path+'?complete=true',{signal})})
  const partial=pending&&final.isPending
  return {...initial,data:pending&&final.data?.length?final.data:initial.data?.rows,
    partial,isFetching:initial.isFetching||partial}
}

function normalized(value:string){
  if(/^\d{1,9}(?:\.\d{1,6})?$/.test(value))return value.replace(/^0+(?=\d)/,'')
  return /^(SP|OVA|ONA|OAD|SPECIAL)-?\d{1,6}$/i.test(value)?value.toUpperCase():value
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
  // Preserve provider keys in links and progress. Map padded metadata only
  // when the inventory has exactly one equivalent identity.
  const aliases=new Map<string,string|null>()
  for(const row of inventory){
    const canonical=normalized(row.key)
    aliases.set(canonical,aliases.has(canonical)?null:row.key)
  }
  const descriptions=metadata.map(row=>{
    const key=aliases.get(normalized(row.key))
    return key&&key!==row.key?{...row,key}:row
  })
  for(const row of descriptions){
    if(byKey.has(row.key))ambiguous.add(row.key)
    else byKey.set(row.key,row)
  }
  if(media.status==='NOT_YET_RELEASED')return {rows:[...byKey.values()],playable}
  for(const row of inventory){
    if(seen.has(row.key))ambiguous.add(row.key)
    seen.add(row.key)
  }
  for(const {source_episode_id:id,key} of [...descriptions,...inventory]){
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
      if(normalized(existing.label)!==normalized(listing.label))continue
      if((existing.kind??'regular')!==(listing.kind??'regular')&&listing.key!=='0')continue
      byKey.set(listing.key,{...existing,kind:listing.kind??existing.kind,modes:listing.modes})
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
