import {useLayoutEffect,useRef,useState} from 'react'
import {CheckCheck} from 'lucide-react'
import {useReducedMotion} from 'motion/react'
import {useMutation,useQuery,useQueryClient} from '@tanstack/react-query'
import {api,ApiError,type Media} from '../../shared/api/client'
import {useAuth} from '../../shared/auth'
import {useFeedback} from '../../shared/feedback'
import {Button,ErrorState} from '../../shared/ui'
import {t} from '../../shared/content'
import type {Entry} from '.'
import {publishLibraryEntry} from './cache'
import {readSavedStatus} from './status'
import {completionUnavailable} from './completion-policy'
import type {components} from '../../shared/api/schema'
type Session={id:string;version:number;active:boolean}
type CompletionRequest={session:Session|null;accountId:string|null;version:number|undefined}

export function CompleteTitle({entry,media,onComplete,label,menuItem=false}:{entry?:Entry;media?:Media;onComplete:()=>void;label?:string;menuItem?:boolean}){
  const {userId}=useAuth(),queries=useQueryClient(),notify=useFeedback()
  const systemReduced=useReducedMotion()
  const submitting=useRef(false)
  const currentAccount=useRef(userId)
  useLayoutEffect(()=>{currentAccount.current=userId;return()=>{currentAccount.current=null}},[userId])
  const title=entry?.media??media!
  const route=title.media_type==='anime'?'watch-sessions':'reading-sessions'
  const legacy=entry?.active_session===undefined
  const sessions=useQuery({queryKey:['private',userId,'tracking',title.id],enabled:Boolean(userId&&legacy),queryFn:({signal})=>api<Session[]>(`/me/${route}?media_id=${title.id}`,{accountId:userId!,signal}),retry:false})
  const [confirmation,setConfirmation]=useState<CompletionRequest|null>(null)
  const write=useMutation({scope:{id:`library:${userId}`},onMutate:()=>({accountId:userId}),mutationFn:async(request:CompletionRequest)=>{
    if(!userId||request.accountId!==userId||currentAccount.current!==userId)throw new Error(t('errors.auth'))
    const session=request.session
    if(!session)return api<{entry:Entry;changed:boolean}>(`/me/library/${title.id}`,{accountId:userId,method:'PUT',body:JSON.stringify({status:'completed',expected_version:request.version})})
    const result=await api<Session>(`/me/${route}/${session.id}/complete`,{accountId:userId,method:'POST',body:JSON.stringify({expected_version:session.version})})
    if(currentAccount.current!==userId)throw new ApiError(401,'UNAUTHORIZED')
    const saved=await readSavedStatus(title,userId)
    if(!saved||saved.status!=='completed')throw new Error(t('errors.saveUnverified'))
    return {entry:saved,changed:result.version!==session.version}
  },onSuccess:(value,_variables,context)=>{
    if(context.accountId!==currentAccount.current)return
    const published=publishLibraryEntry(queries,context.accountId!,value.entry,[title.id,...(title.source_ids?.anilist?[`anilist-${title.source_ids.anilist}`]:[])])
    if(value.changed&&published){
      if(menuItem){
        const reduced=systemReduced||queries.getQueryData<components['schemas']['PreferencesRead']>(['private',context.accountId,'preferences'])?.data.motion==='reduced'
        notify(t(title.media_type==='anime'?'library.markedWatched':'library.markedRead'),{success:true,reducedMotion:Boolean(reduced)})
      }else notify(t('library.completed'))
    }
    onComplete()
  },onError:(error:Error,_variables,context)=>{if(context?.accountId===currentAccount.current)notify(error.message)},onSettled:(_value,_error,_variables,context)=>{submitting.current=false;void queries.invalidateQueries({queryKey:['private',context?.accountId]})}})
  function submit(request:CompletionRequest){if(submitting.current)return;submitting.current=true;write.mutate(request)}
  if(legacy&&sessions.error)return <ErrorState error={sessions.error} retry={()=>{void sessions.refetch()}}/>
  if(completionUnavailable(title))return menuItem?<Button menuItem disabled title={t('tracking.completionUnavailable')}><CheckCheck size={16} aria-hidden="true"/>{label??t('tracking.complete')}</Button>:<div><Button variant="secondary" disabled>{label??t('tracking.complete')}</Button><p className="text-sm text-muted">{t('tracking.completionUnavailable')}</p></div>
  const confirm=<div className="completion-confirmation"><p>{t('tracking.completeHelp')}</p><div className="personal-dialog-actions"><Button variant="secondary" disabled={write.isPending} onClick={()=>setConfirmation(null)}>{t('common.cancel')}</Button><Button disabled={write.isPending} onClick={()=>{if(confirmation)submit(confirmation)}}>{t('tracking.complete')}</Button></div></div>
  if(confirmation&&!menuItem)return confirm
  const active=legacy?sessions.data?.find(item=>item.active)??null:entry?.active_session?{...entry.active_session,active:true}:null
  const allowed=!entry||entry.status==='planned'||entry.status==='in_progress'||Boolean(active)
  return <Button menuItem={menuItem} variant="secondary" disabled={write.isPending||legacy&&sessions.isPending||!allowed} aria-busy={write.isPending} onClick={()=>{const request={session:active,accountId:userId,version:entry?.version};if(menuItem)submit(request);else setConfirmation(request)}}>{menuItem&&<CheckCheck size={16} aria-hidden="true"/>}{label??t('tracking.complete')}</Button>
}
