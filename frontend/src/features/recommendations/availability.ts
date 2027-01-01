import {useQuery} from '@tanstack/react-query'
import {api} from '../../shared/api/client'

type Title={media_type:string;id:string;source_ids?:Record<string,string>}
const empty=new Set<number>()

export function useListings(type:string,enabled=true){
  const query=useQuery({
    queryKey:['public','playback','availability'],
    enabled:enabled&&type==='anime',staleTime:300000,retry:false,
    queryFn:async({signal})=>{
      const ids=await api<number[]>('/playback/availability',{signal})
      return new Set(ids.filter(Number.isSafeInteger))
    }
  })
  return type==='anime'?query.data??empty:empty
}

export function listed(media:Title,ids:Set<number>){
  const id=media.source_ids?.anilist??/^anilist-([1-9]\d*)$/.exec(media.id)?.[1]
  return media.media_type==='anime'&&ids.has(Number(id))
}

export function listedFirst<T extends {media:Title}>(items:T[],ids:Set<number>){
  if(!ids.size)return items
  return [...items].sort((a,b)=>Number(listed(b.media,ids))-Number(listed(a.media,ids)))
}
