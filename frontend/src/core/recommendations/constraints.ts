import type {RecommendationMedia} from './contracts'
const normalized = (value: string) => value.normalize('NFKC').trim().toLocaleLowerCase('en')

export function matchesCustomFilters(media:RecommendationMedia,params:URLSearchParams) {
  const genres=(media.genres??[]).map(normalized),themes=(media.themes??[]).map(normalized)
  const includes=[...params.getAll('include_genres'),...params.getAll('genre')].map(normalized)
  const included=includes.length===0 || (params.get('genre_match')==='any'?includes.some(g=>genres.includes(g)):includes.every(g=>genres.includes(g)))
  const any=(key:string,value:string|null|undefined)=>!params.has(key)||params.getAll(key).some(item=>value!=null&&normalized(item)===normalized(value))
  const formats=params.getAll('format')
  const formatMatch=!formats.length||formats.some(format=>normalized(format)===normalized(media.format??'')||(format==='Manga'&&['Manga','Manhwa','Manhua'].includes(media.format??'')))
  return included && formatMatch && any('year',media.year?.toString()) && any('season',media.season) && any('status',media.status) && params.getAll('exclude_genres').every(g=>!genres.includes(normalized(g)))
    && params.getAll('include_themes').every(tag=>themes.includes(normalized(tag)))
    && params.getAll('exclude_themes').every(tag=>!themes.includes(normalized(tag)))
    && (!params.get('studio') || params.getAll('studio').some(selected=>media.studios?.some(studio=>normalized(studio)===normalized(selected))))
    && (params.get('has_score')!=='true' || media.score!=null)
    && (params.get('has_image')!=='true' || Boolean(media.image_url))
}


export function matchesFeed(media: RecommendationMedia, params: URLSearchParams): boolean {
  const knownBound = (key: string, value: number | null | undefined, upper: boolean) => {
    if (!params.has(key)) return true
    const raw = params.get(key)!, bound = Number(raw)
    return raw.trim() !== '' && Number.isFinite(bound) && value != null
      && (upper ? value <= bound : value >= bound)
  }
  return matchesCustomFilters(media, params)
    && knownBound('units_max', media.total_units, true)
    && knownBound('units_min', media.total_units, false)
    && knownBound('score_min', media.score, false)
    && knownBound('score_max', media.score, true)
}
