import type {AniMedia} from './anilist'

export type ProviderLink={site:string;url:string;title?:string}
type Item={site?:string;url?:string;title?:string;type?:string}
export type ProviderFields={externalLinks?:Item[];streamingEpisodes?:Item[]}

// Public title and episode pages only. Never forward tokens or use these as video URLs.
const destinations=new Map([
  ['Crunchyroll',/^www\.crunchyroll\.com\/(?:[\w-]+|(?:watch|series)\/[A-Z0-9]+(?:\/[\w-]+)?|[\w-]+\/episode-[\w-]+-\d+)\/?$/],
  ['Netflix',/^www\.netflix\.com\/title\/\d+\/?$/],
  ['Hulu',/^www\.hulu\.com\/(?:series\/)?[\w-]+\/?$/],
  ['Tubi TV',/^tubitv\.com\/series\/\d+(?:\/[\w-]+)?\/?$/],
  ['Bilibili TV',/^www\.bilibili\.tv\/en\/media\/\d+\/?$/],
  ['YouTube',/^www\.youtube\.com\/playlist\?list=[\w-]+$/],
])

export function providerLinks(media:AniMedia,ref:string):ProviderLink[]{
  if(media.type!=='ANIME'||media.isAdult!==false||!['FINISHED','RELEASING','HIATUS','CANCELLED'].includes(media.status??''))return []
  if(ref!=='anilist-'+media.id&&(!media.idMal||ref!=='mal-'+media.idMal))return []
  const links=new Map<string,ProviderLink>()
  function add(item:Item,episode:boolean){
    if(typeof item?.site!=='string'||typeof item.url!=='string'||!/^https?:\/\//.test(item.url))return
    if(episode?(typeof item.title!=='string'||!item.title.trim()):item.type!=='STREAMING')return
    const path=item.url.replace(/^https?:\/\//,'')
    if(!destinations.get(item.site)?.test(path))return
    const url='https://'+path
    links.set(url,{site:item.site,url,title:episode?item.title:undefined})
  }
  if(Array.isArray(media.externalLinks))for(const item of media.externalLinks)add(item,false)
  if(Array.isArray(media.streamingEpisodes))for(const item of media.streamingEpisodes)add(item,true)
  return [...links.values()]
}
