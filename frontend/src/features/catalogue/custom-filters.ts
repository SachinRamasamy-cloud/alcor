
export const multiValueFields=['format','year','season','status'] as const
export const hasMultipleValues=(params:URLSearchParams)=>multiValueFields.some(key=>params.getAll(key).length>1)
export const supportsSavedFilters=(params:URLSearchParams)=>!hasMultipleValues(params)&&params.getAll('genre').length<2&&params.getAll('studio').length<2&&params.get('released')!=='true'&&params.get('sort')!=='trending'
export function sourceFilterParams(params:URLSearchParams){
  const next=new URLSearchParams(params);next.delete('page')
  if(next.get('genre_match')==='any'){next.delete('include_genres');next.delete('genre')}
  for(const key of multiValueFields)if(next.getAll(key).length>1)next.delete(key)
  return next
}
export function needsLocalFilters(params:URLSearchParams) {
  return Boolean(hasMultipleValues(params)||params.getAll('genre').length>1||params.get('studio') || params.getAll('include_genres').length>1 || params.getAll('include_themes').length>1 || params.get('genre_match')==='any' || params.get('has_score')==='true' || params.get('has_image')==='true')
}
export {matchesCustomFilters} from '../../core/recommendations/constraints'
