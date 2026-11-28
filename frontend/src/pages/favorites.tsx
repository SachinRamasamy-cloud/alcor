import {useEffect} from 'react'
import {Link,useSearchParams} from 'react-router-dom'
import {useAuth} from '../shared/auth'
import {useBackend} from '../shared/api/backend'
import {t} from '../shared/content'
import {Button,ErrorState,InfiniteBatch,InfinitePages,Loading} from '../shared/ui'
import {mediaIdentity,type InfiniteControls} from '../shared/ui/infinite-list'
import {PersonalNav} from '../widgets/personal-nav'
import {MediaGrid} from '../entities/media'
import {CardActions,CardStatus} from '../features/library/actions'
import {useFavorites} from '../features/library/favorites'

export function FavoritesPage(){const {userId}=useAuth();return <FavoritesContent key={userId??'guest'}/>}
function FavoritesContent(){
  const {userId,requireSignIn}=useAuth(),{ready}=useBackend(),[params,setParams]=useSearchParams()
  const query=useFavorites(params.get('cursor')??'')
  useEffect(()=>{document.title=`${t('favorites.title')} · ALCOR`},[])
  return <div className="shell page-body personal-page"><PersonalNav/><div className="page-heading personal-heading"><div className="personal-title"><h1>{t('favorites.title')}</h1>{query.data&&<span className="personal-count">{query.data.total}</span>}</div><Link className="subtle-link" to="/profile">{t('settings.profile')}</Link></div>
    {!userId?<div className="state-box"><p>{t('favorites.signIn')}</p><Button onClick={()=>requireSignIn('library')}>{t('nav.signIn')}</Button></div>:!ready?<p role="status">{t('backend.actionUnavailable')}</p>:query.isPending?<Loading variant="library"/>:query.error?<ErrorState error={query.error} retry={()=>{void query.refetch()}}/>:query.data.total===0?<div className="state-box"><h2>{t('favorites.empty')}</h2><p>{t('favorites.emptyBody')}</p><Link className="button button-secondary" to="/anime">{t('nav.anime')}</Link></div>:<>
      <InfinitePages key={JSON.stringify([userId,ready,params.toString()])} initial={params.get('cursor')??''}>{(cursor,controls)=><FavoritesBatch cursor={cursor} controls={controls} reset={()=>setParams({})}/>}</InfinitePages>
    </>}
  </div>
}
function FavoritesBatch({cursor,controls,reset}:{cursor:string;controls:InfiniteControls<string>;reset:()=>void}){
  const query=useFavorites(cursor)
  return <InfiniteBatch items={query.data?.data} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={query.data?.next_cursor??null} controls={controls} identity={mediaIdentity}
    empty={<div className="state-box"><p>{t('favorites.pageEmpty')}</p><Button variant="secondary" onClick={reset}>{t('pagination.first')}</Button></div>}>
    {items=><MediaGrid items={items} actions={media=><CardActions media={media}/>} context={media=><CardStatus media={media}/>}/>}</InfiniteBatch>
}
