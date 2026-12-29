import { cacheableShelf, cachedShelf } from './shelf-cache'
import {providerLinks,type ProviderFields} from './provider-links'
import {mergeRecommendationWindows} from '../../core/recommendations/merge'
import type {RecommendationItem as CoreItem, RecommendationWindow as CoreWindow} from '../../core/recommendations/contracts'
import { ApiError, type CataloguePage, type HomeResponse, type Media } from './client'

export const ANILIST_ENDPOINT = 'https://graphql.anilist.co'
// Discovery tiles and hero previews never need tag lists or studio nodes.
// Detailed views, recommendations and local catalogue filters retain full fields.
export const cardFields = `id idMal type title { romaji english native } description(asHtml: false)
  coverImage { large } bannerImage format countryOfOrigin status season seasonYear startDate { year month day }
  episodes chapters duration trailer { site id } nextAiringEpisode { airingAt episode }
  averageScore genres isAdult`
export const fields = `id idMal type title { romaji english native } synonyms description(asHtml: false)
  coverImage { large } bannerImage format countryOfOrigin status season seasonYear startDate { year month day } episodes chapters duration source
  trailer { site id } nextAiringEpisode { airingAt episode }
  averageScore popularity genres tags { name isAdult isGeneralSpoiler isMediaSpoiler }
  studios(isMain: true) { nodes { name } } siteUrl isAdult`

export type AniMedia = ProviderFields & {
  id: number; idMal?: number | null; type: 'ANIME' | 'MANGA'
  title: { romaji?: string | null; english?: string | null; native?: string | null }
  synonyms?: string[]; description?: string | null; coverImage?: { large?: string | null }
  bannerImage?: string | null; format?: string | null; countryOfOrigin?:string|null; status?: string | null; season?: string | null
  seasonYear?: number | null; startDate?: { year?: number | null; month?:number|null; day?:number|null }
  trailer?:Media['trailer']; duration?:number|null; source?:string|null
  nextAiringEpisode?:{airingAt:number;episode:number}|null
  episodes?: number | null; chapters?: number | null; averageScore?: number | null
  popularity?: number | null; genres?: string[]; tags?: { name: string; isAdult?: boolean; isGeneralSpoiler?: boolean; isMediaSpoiler?: boolean }[]
  studios?: { nodes: { name: string }[] }; siteUrl?: string; isAdult?: boolean
}

// One queue per tab: below the documented temporary 30/minute quota. This is
// not a guarantee for other tabs/apps sharing the same IP; 429 remains authoritative.
export class AniListTransport {
  private pending = new Map<string, { promise: Promise<unknown>; controller: AbortController; subscribers: number }>()
  private queue: {interactive:boolean;run:()=>Promise<void>}[]=[]
  private running=false
  private starts:number[]=[]
  private nextAt = 0
  private blockedUntil = 0
  constructor(private request: typeof fetch = (...args) => fetch(...args), private spacing = 500) {}

  // Pick the next job after the wait so a click can overtake background refills.
  private async drain(){
    if(this.running)return
    this.running=true
    try{
      while(this.queue.length){
        const wait=this.nextAt-Date.now()
        if(wait>0&&Date.now()>=this.blockedUntil)await new Promise(resolve=>setTimeout(resolve,wait))
        const index=Math.max(0,this.queue.findIndex(item=>item.interactive))
        await this.queue.splice(index,1)[0].run()
      }
    }finally{this.running=false}
  }

  query<T>(query: string, variables: Record<string, unknown> = {}, signal?: AbortSignal): Promise<T> {
    if (signal?.aborted) return Promise.reject(signal.reason)
    const key = JSON.stringify({ query, variables })
    const existing = this.pending.get(key)
    if (existing && !existing.controller.signal.aborted) return this.subscribe<T>(existing, signal)
    const controller = new AbortController()
    const execute = async () => {
      controller.signal.throwIfAborted()
      if (Date.now() < this.blockedUntil) throw new ApiError(429, 'RATE_LIMITED')
      const now=Date.now()
      this.starts=this.starts.filter(start=>now-start<60000)
      if(this.starts.length>=30){
        this.blockedUntil=this.starts[0]+60000
        throw new ApiError(429,'RATE_LIMITED')
      }
      this.starts.push(now)
      // On network/GraphQL failures revert to the conservative cadence.
      this.nextAt = now + Math.max(this.spacing,2100)
      const response = await this.request(ANILIST_ENDPOINT, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: key, signal: AbortSignal.any([controller.signal, AbortSignal.timeout(15000)]),
      }).catch(error => { if (controller.signal.aborted) throw error; throw new ApiError(503, 'UPSTREAM_UNAVAILABLE') })
      const remaining = response.headers.get('X-RateLimit-Remaining')
      if (response.status === 429 || remaining === '0') {
        const retry = response.headers.get('Retry-After')
        const seconds = retry && /^\d+$/.test(retry) ? Number(retry) * 1000 : 0
        const date = retry && !seconds ? Date.parse(retry) : 0
        const reset = Number(response.headers.get('X-RateLimit-Reset')) * 1000
        this.blockedUntil = Math.max(Date.now() + (seconds || 60000), date || 0, reset || 0)
      }
      if (!response.ok) throw new ApiError(response.status, response.status === 429 ? 'RATE_LIMITED' : 'UPSTREAM_UNAVAILABLE')
      const body = await response.json().catch(()=>{throw new ApiError(503,'UPSTREAM_UNAVAILABLE')})
      if (!body||typeof body!=='object'||Array.isArray(body)||body.errors?.length || !body.data) throw new ApiError(503, 'UPSTREAM_UNAVAILABLE')
      if(remaining===null||Number(remaining)>5)this.nextAt=now+this.spacing
      return body.data as T
    }
    const job = new Promise<T>((resolve,reject)=>{
      this.queue.push({
        interactive:/^query Alcor(Details|Catalogue)\b/.test(query),
        run:()=>execute().then(resolve,reject),
      })
      queueMicrotask(()=>void this.drain())
    })
    const record = { promise: job, controller, subscribers: 0 }
    this.pending.set(key, record)
    void job.finally(() => { if (this.pending.get(key) === record) this.pending.delete(key) }).catch(() => {})
    return this.subscribe<T>(record, signal)
  }

  private subscribe<T>(record: { promise: Promise<unknown>; controller: AbortController; subscribers: number }, signal?: AbortSignal): Promise<T> {
    record.subscribers++
    return new Promise<T>((resolve, reject) => {
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        signal?.removeEventListener('abort', abort)
        record.subscribers--
        if (!record.subscribers) record.controller.abort()
      }
      const abort = () => { finish(); reject(signal?.reason) }
      signal?.addEventListener('abort', abort, { once: true })
      record.promise.then(value => { if (!finished) { finish(); resolve(value as T) } }, error => { if (!finished) { finish(); reject(error) } })
    })
  }
}

const transport = new AniListTransport()
export function publicQuery<T>(query: string, variables?: Record<string, unknown>, signal?: AbortSignal) {
  // Local development is allowed. Production clearance is a separate recorded gate.
  if (import.meta.env.PROD && import.meta.env.VITE_ANILIST_USE_APPROVED !== 'true') {
    return Promise.reject(new ApiError(503, 'PROVIDER_NOT_CONFIGURED'))
  }
  if(cacheableShelf(query,variables??{})){
    return cachedShelf<T>(JSON.stringify({query,variables}),async abort=>{
      if(import.meta.env.VITE_SHARED_HOME_CACHE==='true' && query.startsWith('query AlcorHomeBatch(')){
        const base=import.meta.env.VITE_API_BASE_URL??''
        const expanded=query.includes('trending: Page(')
        try{
          const timeout=AbortSignal.timeout(1200)
          const response=await fetch(base+'/api/v1/public/home-batch?expanded='+expanded,{
            credentials:'omit',referrerPolicy:'no-referrer',signal:abort?AbortSignal.any([abort,timeout]):timeout,
          })
          if(response.ok)return await response.json() as T
        }catch{abort?.throwIfAborted()}
      }
      return transport.query<T>(query,variables,abort)
    },signal)
  }
  return transport.query<T>(query, variables, signal)
}

function plainText(value: string | null | undefined) {
  if(!value)return null
  const document = new DOMParser().parseFromString((value ?? '').replace(/<br\s*\/?>/gi, '\n'), 'text/html')
  document.querySelectorAll('script,style').forEach(node => node.remove())
  return document.body.textContent?.replace(/\n{3,}/g,'\n\n').trim() || null
}
export function fromAniList(item: AniMedia): Media {
  const date=item.startDate
  const next=item.nextAiringEpisode
  const image = item.coverImage?.large
  const safeImage = image && /^https:\/\/s4\.anilist\.co\//.test(image) ? image : null
  return {
    id: `anilist-${item.id}`, external_id: `anilist:${item.id}`,
    media_type: item.type === 'MANGA' ? 'manga' : 'anime',
    title: item.title.english || item.title.romaji || item.title.native || String(item.id),
    start_date:date?.year&&date.month&&date.day ? [date.year,String(date.month).padStart(2,'0'),String(date.day).padStart(2,'0')].join('-') : null,
    next_airing_at:next && next.airingAt>0 && next.airingAt<1e11 ? new Date(next.airingAt*1000).toISOString() : null,
    next_airing_episode:next?.episode, trailer:item.trailer, duration:item.duration,
    country:item.countryOfOrigin, adaptation:item.source,
    original_title: item.title.native, aliases: [item.title.romaji, ...(item.synonyms ?? [])].filter((s): s is string => Boolean(s)),
    synopsis: plainText(item.description), image_url: safeImage, banner_url: item.bannerImage && /^https:\/\/s4\.anilist\.co\//.test(item.bannerImage)?item.bannerImage:null,
    format: item.format === 'NOVEL' ? 'Light Novel' : item.format === 'MANGA' ? item.countryOfOrigin==='KR'?'Manhwa':item.countryOfOrigin==='CN'?'Manhua':'Manga' : item.format === 'MOVIE' ? 'Movie' : item.format === 'SPECIAL' ? 'Special' : item.format,
    status: item.status, season: item.season?.toLowerCase() as Media['season'], year: item.seasonYear ?? item.startDate?.year,
    score: item.averageScore == null ? null : item.averageScore / 10,
    // AniList popularity is list membership count, not a vote count or MAL rank.
    rating_count: null, popularity: null, total_units: item.type === 'MANGA' ? item.chapters : item.episodes,
    genres: item.genres ?? [], themes: item.tags?.filter(tag => !tag.isAdult && !tag.isGeneralSpoiler && !tag.isMediaSpoiler).map(tag => tag.name) ?? [],
    studios: item.studios?.nodes.map(studio => studio.name) ?? [],
    source: { name: 'AniList', url: `https://anilist.co/${item.type === 'MANGA' ? 'manga' : 'anime'}/${item.id}`, retrieved_at: new Date().toISOString(), is_fixture: false },
    source_ids: { anilist: String(item.id), ...(item.idMal ? { mal: String(item.idMal) } : {}) },
  }
}

export async function aniHome(signal?: AbortSignal): Promise<HomeResponse> {
  const result = await publicQuery<{ anime: { media: AniMedia[] }; manga: { media: AniMedia[] }; genres: string[] }>(
    `query AlcorHome { anime: Page(perPage: 12) { media(type: ANIME, isAdult: false, sort: POPULARITY_DESC) { ${cardFields} } }
      manga: Page(perPage: 6) { media(type: MANGA, isAdult: false, sort: POPULARITY_DESC) { ${cardFields} } } genres: GenreCollection }`, {}, signal)
  const anime = result.anime.media.filter(m => !m.isAdult).map(fromAniList)
  return { featured: anime[0] ?? null, anime, manga: result.manga.media.filter(m => !m.isAdult).map(fromAniList), genres: result.genres.filter(g => g !== 'Hentai'), is_fixture: false, is_partial: true }
}

export const browseSections=(type:'anime'|'manga')=>[
  {key:'latest',params:new URLSearchParams({type,sort:'year',released:'true'})},
  {key:'popular',params:new URLSearchParams({type,sort:'popular'})},
  {key:'trending',params:new URLSearchParams({type,sort:'trending'})},
  {key:'top',params:new URLSearchParams({type,sort:'score'})},
  {key:'ongoing',params:new URLSearchParams({type,sort:'popular',status:type==='anime'?'NOT_YET_RELEASED':'RELEASING'})},
] as const
export type BrowseData=Record<ReturnType<typeof browseSections>[number]['key'],Media[]>
export const tomorrowDate=()=>{const date=new Date();date.setUTCDate(date.getUTCDate()+1);return date.getUTCFullYear()*10000+(date.getUTCMonth()+1)*100+date.getUTCDate()}
export async function aniBrowse(type:'anime'|'manga',signal?:AbortSignal):Promise<BrowseData>{
  const queries=browseSections(type).map(({key,params})=>{
    const sort=params.get('sort')==='year'?'START_DATE_DESC':params.get('sort')==='score'?'SCORE_DESC':params.get('sort')==='trending'?'TRENDING_DESC':'POPULARITY_DESC'
    const extra=params.get('released')==='true'?', status_not: NOT_YET_RELEASED, startDate_lesser: $tomorrow':params.has('status')?`, status: ${params.get('status')}`:''
    return `${key}: Page(perPage: 12) { media(type: $type, isAdult: false, sort: ${sort}${extra}) { ${cardFields} } }`
  })
  const result=await publicQuery<Record<keyof BrowseData,{media:AniMedia[]}>>(`query AlcorBrowse($type: MediaType, $tomorrow: FuzzyDateInt) { ${queries.join('\n')} }`,{type:type.toUpperCase(),tomorrow:tomorrowDate()},signal)
  return Object.fromEntries(browseSections(type).map(({key})=>[key,result[key].media.filter(item=>!item.isAdult).map(fromAniList)])) as BrowseData
}

export type ShelfKind='home'|'anime'|'manga'|'home-discovery'|'home-highlights'|'airing'
export type ShelfWindow=Record<string,{items:Media[];hasMore:boolean}>
export const shelfSections=(kind:ShelfKind)=>kind==='home'?['anime','manga'].map(key=>({key,params:new URLSearchParams({type:key,sort:'popular'})})):
  kind==='home-highlights'?[{key:'newMovies',params:new URLSearchParams({type:'anime',format:'Movie',sort:'year',released:'true'})},{key:'topAnime',params:new URLSearchParams({type:'anime',sort:'score'})}]:
  kind==='home-discovery'?[{key:'trending',params:new URLSearchParams({type:'anime',sort:'trending'})},{key:'airing',params:new URLSearchParams({type:'anime',sort:'popular',status:'RELEASING'})},{key:'upcoming',params:new URLSearchParams({type:'anime',sort:'popular',status:'NOT_YET_RELEASED'})}]:
    kind==='airing'?[{key:'airing',params:new URLSearchParams({type:'anime',sort:'popular',status:'RELEASING'})}]:browseSections(kind)
// Public metadata only. No account identifiers, saved titles or credentials.
export async function aniShelfWindow(kind:ShelfKind,page:number,signal?:AbortSignal,keys?:string[]):Promise<ShelfWindow>{
  if(!Number.isSafeInteger(page)||page<1||page>3)throw new ApiError(422,'INVALID_CURSOR')
  const available=shelfSections(kind)
  if(keys&&(!keys.length||keys.some(key=>!available.some(section=>section.key===key))))throw new ApiError(422,'INVALID_REQUEST')
  const sections=available.filter(section=>!keys||keys.includes(section.key))
  const usesTomorrow=sections.some(section=>section.params.get('released')==='true')
  const queries=shelfFragments(sections)
  const result=await publicQuery<Record<string,{media:AniMedia[];pageInfo:{hasNextPage:boolean}}>>(
    `query AlcorShelfWindow($page: Int${usesTomorrow?', $tomorrow: FuzzyDateInt':''}) { ${queries.join('\n')} }`,
    {page,...(usesTomorrow?{tomorrow:tomorrowDate()}:{})},signal)
  return normalizeShelves(sections,result)
}
export function shelfFragments(sections:ReturnType<typeof shelfSections>){
  return sections.map(({key,params})=>{
    const sort=params.get('sort')==='year'?'START_DATE_DESC':params.get('sort')==='score'?'SCORE_DESC':params.get('sort')==='trending'?'TRENDING_DESC':'POPULARITY_DESC'
    const format=params.get('format')==='Movie'?', format: MOVIE':''
    const extra=params.get('released')==='true'?', status_not: NOT_YET_RELEASED, startDate_lesser: $tomorrow':params.has('status')?`, status: ${params.get('status')}`:''
    return `${key}: Page(page: $page, perPage: 24) { pageInfo { hasNextPage } media(type: ${params.get('type')!.toUpperCase()}, isAdult: false, sort: ${sort}${format}${extra}) { ${cardFields} } }`
  })
}
export function normalizeShelves(sections:ReturnType<typeof shelfSections>,result:Record<string,{media:AniMedia[];pageInfo:{hasNextPage:boolean}}>):ShelfWindow{
  return Object.fromEntries(sections.map(({key})=>{
    const shelf=result[key]
    if(!Array.isArray(shelf?.media)||typeof shelf.pageInfo?.hasNextPage!=='boolean')throw new ApiError(503,'UPSTREAM_UNAVAILABLE')
    return [key,{items:shelf.media.filter(item=>!item.isAdult).map(fromAniList),hasMore:shelf.pageInfo.hasNextPage}]
  }))
}

export type {RecommendationOrigin} from '../../core/recommendations/contracts'
export type RecommendationItem = CoreItem<Media>
export type RecommendationWindow = CoreWindow<Media>
export {mergeRecommendationWindows}
export async function aniRecommendations(seeds:number[],type:'anime'|'manga',page:number,signal?:AbortSignal):Promise<RecommendationWindow>{
  if(!seeds.length||seeds.length>3||new Set(seeds).size!==seeds.length||seeds.some(id=>!Number.isSafeInteger(id)||id<1||id>2147483647)||!Number.isSafeInteger(page)||page<1||page>10000)throw new ApiError(422,'INVALID_REQUEST')
  const declarations=['$page: Int',...seeds.map((_,i)=>`$seed${i}: Int`)]
  const queries=seeds.map((_,i)=>`s${i}: Media(id: $seed${i}) { id type title { english romaji native } isRecommendationBlocked recommendations(sort: [RATING_DESC, ID], page: $page, perPage: 24) { pageInfo { hasNextPage } nodes { rating mediaRecommendation { ${fields} } } } }`)
  type SeedResult={id:number;type:string;title:AniMedia['title'];isRecommendationBlocked?:boolean;recommendations:{pageInfo:{hasNextPage:boolean};nodes:({rating:number|null;mediaRecommendation:AniMedia|null}|null)[]}|null}
  const result=await publicQuery<Record<string,SeedResult|null>>(`query AlcorRecommendations(${declarations.join(', ')}) { ${queries.join('\n')} }`,{page,...Object.fromEntries(seeds.map((id,i)=>[`seed${i}`,id]))},signal)
  const seedWindows:Record<string,RecommendationWindow>={}
  for(let i=0;i<seeds.length;i++){
    const source=result[`s${i}`]
    if(!source||source.id!==seeds[i]||source.type!==type.toUpperCase()||source.isRecommendationBlocked||!source.recommendations)throw new ApiError(503,'RECOMMENDATIONS_UNAVAILABLE')
    const connection=source.recommendations
    if(!Array.isArray(connection.nodes)||connection.nodes.length>24||typeof connection.pageInfo?.hasNextPage!=='boolean')throw new ApiError(503,'UPSTREAM_UNAVAILABLE')
    const origin={anilistId:source.id,title:[source.title?.english,source.title?.romaji,source.title?.native].find(value=>typeof value==='string'&&value.trim())??String(source.id)}
    const items=connection.nodes.flatMap(node=>{
      const media=node?.mediaRecommendation
      if(!media||!Number.isSafeInteger(media.id)||media.id<1||!media.title||media.isAdult!==false||media.type!==type.toUpperCase()||source.id===media.id)return []
      try{
        if(typeof media.title!=='object'||Array.isArray(media.title)||Object.values(media.title).some(value=>value!=null&&typeof value!=='string')||media.genres!=null&&(!Array.isArray(media.genres)||media.genres.some(genre=>typeof genre!=='string'))||media.averageScore!=null&&(typeof media.averageScore!=='number'||!Number.isFinite(media.averageScore)||media.averageScore<0||media.averageScore>100))throw new Error('Invalid public metadata')
        const normalized={...media,tags:media.tags?.filter(tag=>Boolean(tag)&&typeof tag.name==='string'),studios:media.studios?{nodes:(media.studios.nodes??[]).filter(studio=>Boolean(studio)&&typeof studio.name==='string')}:undefined}
        return [{media:fromAniList(normalized),origins:[origin],ratings:{[String(source.id)]:typeof node?.rating==='number'&&Number.isFinite(node.rating)?node.rating:null}}]
      }catch{throw new ApiError(503,'UPSTREAM_UNAVAILABLE')}
    })
    seedWindows[String(source.id)]={items,hasMore:connection.pageInfo.hasNextPage,nextSeeds:connection.pageInfo.hasNextPage?[source.id]:[]}
  }
  return {...mergeRecommendationWindows(seeds.map(id=>seedWindows[String(id)])),seedWindows}
}

export async function aniDetails(type: string, id: string, signal?: AbortSignal): Promise<Media> {
  const match = /^(anilist|mal)-(\d+)$/.exec(id)
  if (!match || Number(match[2]) < 1) throw new ApiError(404, 'NOT_FOUND')
  const providers=type==='anime'&&import.meta.env.VITE_PLAYBACK_ENABLED!=='false'
  const extra=providers?'streamingEpisodes { title site url } externalLinks { type site url }':''
  const result = await publicQuery<{ Media: AniMedia | null }>(`query AlcorDetails($id: Int, $idMal: Int, $type: MediaType) {
    Media(id: $id, idMal: $idMal, type: $type, isAdult: false) { ${fields} ${extra} } }`,
  { [match[1] === 'mal' ? 'idMal' : 'id']: Number(match[2]), type: type.toUpperCase() }, signal)
  if (!result.Media || result.Media.isAdult) throw new ApiError(404, 'NOT_FOUND')
  const media=fromAniList(result.Media)
  if(providers)media.providerLinks=providerLinks(result.Media,id)
  return media
}

export async function aniCatalogue(path: string, params: URLSearchParams, signal?: AbortSignal): Promise<CataloguePage> {
  if(params.get('memory') === 'true') throw new ApiError(422, 'UNSUPPORTED_FILTER')
  const page = Number(params.get('page') || params.get('cursor') || 1)
  if (!Number.isSafeInteger(page) || page < 1 || page > 10000) throw new ApiError(422, 'INVALID_CURSOR')
  const variables: Record<string, unknown> = { page, type: path === '/anime' ? 'ANIME' : path === '/manga' ? 'MANGA' : undefined,
    search: params.get('q') || undefined,
    sort: ({ popular: 'POPULARITY_DESC', score: 'SCORE_DESC', title: 'TITLE_ROMAJI', year: 'START_DATE_DESC',trending:'TRENDING_DESC' })[params.get('sort') ?? 'popular'] ?? 'POPULARITY_DESC' }
  const declarations = ['$page: Int', '$type: MediaType', '$search: String', '$sort: [MediaSort]']
  const args = ['type: $type', 'search: $search', 'sort: $sort', 'isAdult: false']
  function arg(name: string, gqlType: string, value: unknown) {
    if (value === undefined || value === null || value === '' || (Array.isArray(value) && !value.length)) return
    if(name in variables){variables[name]=name==='startDate_lesser'?Math.min(Number(variables[name]),Number(value)):value;return}
    declarations.push(`$${name}: ${gqlType}`); args.push(`${name}: $${name}`); variables[name] = value
  }
  const formats: Record<string, string> = { 'Light Novel': 'NOVEL', Manga: 'MANGA', Movie: 'MOVIE', Special: 'SPECIAL', TV: 'TV', OVA: 'OVA', ONA: 'ONA' }
  const format = params.get('format') ?? ''
  arg('format', 'MediaFormat', ['Manhwa','Manhua'].includes(format) ? 'MANGA' : formats[format])
  arg('countryOfOrigin', 'CountryCode', format === 'Manhwa' ? 'KR' : format === 'Manhua' ? 'CN' : undefined)
  arg('genre_in', '[String]', [...params.getAll('include_genres'), ...params.getAll('genre')])
  arg('genre_not_in', '[String]', params.getAll('exclude_genres'))
  arg('tag_in', '[String]', params.getAll('include_themes'))
  arg('tag_not_in', '[String]', params.getAll('exclude_themes'))
  arg('season', 'MediaSeason', params.get('season')?.toUpperCase())
  arg('status', 'MediaStatus', params.get('status')?.toUpperCase().replaceAll(' ', '_'))
  if(params.get('released')==='true'){arg('status_not','MediaStatus','NOT_YET_RELEASED');arg('startDate_lesser','FuzzyDateInt',tomorrowDate())}
  const year = params.get('year')
  const from = year || params.get('year_from'), to = year || params.get('year_to')
  if (from) arg('startDate_greater', 'FuzzyDateInt', Number(from) * 10000 - 1)
  if (to) arg('startDate_lesser', 'FuzzyDateInt', (Number(to) + 1) * 10000)
  if (params.has('score_min')) arg('averageScore_greater', 'Int', Math.ceil(Number(params.get('score_min')) * 10) - 1)
  if (params.has('units_max') && variables.type) arg(variables.type === 'MANGA' ? 'chapters_lesser' : 'episodes_lesser', 'Int', Number(params.get('units_max')) + 1)
  if(params.has('units_max') && !variables.type) throw new ApiError(422, 'UNSUPPORTED_FILTER')
  const result = await publicQuery<{ Page: { pageInfo: { hasNextPage: boolean; lastPage?: number; total?: number }; media: AniMedia[] } }>(
    `query AlcorCatalogue(${declarations.join(', ')}) { Page(page: $page, perPage: 24) { pageInfo { hasNextPage lastPage total } media(${args.join(', ')}) { ${fields} } } }`, variables, signal)
  return { page, total: result.Page.pageInfo.total ?? null, total_pages: result.Page.pageInfo.lastPage ?? (result.Page.pageInfo.hasNextPage?null:page), data: result.Page.media.filter(m => !m.isAdult).map(fromAniList), has_more: result.Page.pageInfo.hasNextPage, next_cursor: result.Page.pageInfo.hasNextPage ? String(page + 1) : null, is_partial: true, is_stale: false, source: 'AniList' }
}

export function mediaPath(media: Media) {
  const reference = media.source_ids?.anilist ? `anilist-${media.source_ids.anilist}` : /^\d+$/.test(media.external_id) ? `mal-${media.external_id}` : media.id
  return `/${media.media_type}/${reference}`
}
