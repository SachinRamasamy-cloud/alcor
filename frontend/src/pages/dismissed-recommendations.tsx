import {useEffect} from 'react'
import {useSearchParams} from 'react-router-dom'
import {useAuth} from '../shared/auth'
import {useBackend} from '../shared/api/backend'
import {Button,ErrorState,InfiniteBatch,InfinitePages,Loading} from '../shared/ui'
import {mediaIdentity,type InfiniteControls} from '../shared/ui/infinite-list'
import {MediaGrid} from '../entities/media'
import {CardActions} from '../features/library/actions'
import {useDismissedRecommendations} from '../features/recommendations/feedback'
import {t} from '../shared/content'

export function DismissedRecommendationsPage(){const {userId}=useAuth();return <Content key={userId??'guest'}/>}
function Content(){
  const {userId,requireSignIn}=useAuth(),{ready}=useBackend(),[params,setParams]=useSearchParams(),query=useDismissedRecommendations(params.get('cursor')??'')
  useEffect(()=>{document.title=`${t('recommendations.dismissedTitle')} · ALCOR`},[])
  return <div className="shell page-body personal-page"><div className="page-heading"><h1>{t('recommendations.dismissedTitle')}</h1></div><p className="coverage-note">{t('recommendations.dismissedHelp')}</p>
    {!userId?<Button onClick={()=>requireSignIn()}>{t('nav.signIn')}</Button>:!ready?<p role="status">{t('backend.actionUnavailable')}</p>:query.isPending?<Loading variant="library"/>:query.error?<ErrorState error={query.error} retry={()=>{void query.refetch()}}/>:query.data.total===0?<p>{t('recommendations.noDismissals')}</p>:<>
      <InfinitePages key={JSON.stringify([userId,ready,params.toString()])} initial={params.get('cursor')??''}>{(cursor,controls)=><DismissedBatch cursor={cursor} controls={controls} reset={()=>setParams({})}/>}</InfinitePages>
    </>}
  </div>
}
function DismissedBatch({cursor,controls,reset}:{cursor:string;controls:InfiniteControls<string>;reset:()=>void}){
  const query=useDismissedRecommendations(cursor)
  return <InfiniteBatch items={query.data?.data} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={query.data?.next_cursor??null} controls={controls} identity={item=>mediaIdentity(item.media)}
    empty={<Button variant="secondary" onClick={reset}>{t('pagination.first')}</Button>}>
    {items=><MediaGrid items={items.map(item=>item.media)} actions={media=><CardActions media={media} recommendationContext="management" feedbackVersion={items.find(item=>item.media.id===media.id)!.version}/>}/>}</InfiniteBatch>
}
