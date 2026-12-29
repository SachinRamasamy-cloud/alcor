import { useState } from 'react'
import { ListChecks } from 'lucide-react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type Media } from '../../shared/api/client'
import type { components } from '../../shared/api/schema'
import { useAuth } from '../../shared/auth'
import { useFeedback } from '../../shared/feedback'
import { t } from '../../shared/content'
import { Button, ErrorState, InfiniteBatch, InfinitePages, Loading, Modal } from '../../shared/ui'
import type {InfiniteControls} from '../../shared/ui/infinite-list'
import {completionUnavailable} from '../library/completion-policy'

type Session = components['schemas']['SessionRead']
// Matches ProgressWrite.keys max_length in the backend tracking schema.
const selectionLimit=100
type Index = { id: string; media_id: string; kind: 'initial' | 'repeat'; active: boolean; version: number }
export function Tracker({ media }: { media: Media }) {
  const { userId, requireSignIn } = useAuth()
  const queries = useQueryClient()
  const notify = useFeedback()
  const [selected, setSelected] = useState('')
  const offset=0
  const [labels, setLabels] = useState('')
  const [skipCounts, setSkipCounts] = useState(false)
  const [confirm, setConfirm] = useState(false)
  const [details,setDetails]=useState<{key:string;rating:number|null;notes:string;version:number}|null>(null)
  const [checked, setChecked] = useState<string[]>([])
  const route = media.media_type === 'anime' ? 'watch-sessions' : 'reading-sessions'
  const unit = media.media_type === 'anime' ? 'episodes' : 'chapters'
  const done = media.media_type === 'anime' ? 'watched' : 'read'
  const index = useQuery({ queryKey: ['private',userId,'tracking',media.id], enabled: Boolean(userId), queryFn: ({signal}) => api<Index[]>(`/me/${route}?media_id=${media.id}`,{signal,accountId:userId!}) })
  const id = selected || index.data?.find(s=>s.active)?.id || index.data?.[0]?.id || ''
  const session = useQuery({ queryKey: ['private',userId,'session',id,offset], enabled: Boolean(userId && id), queryFn:({signal})=>api<Session>(`/me/${route}/${id}/${unit}?offset=${offset}`,{signal,accountId:userId!}) })
  const write = useMutation({
    scope: {id:`tracking:${userId}:${media.id}`},
    mutationFn: ({path,body,method='POST'}:{path:string;body:unknown;method?:string}) => api<Session>(path,{accountId:userId!,method,body:JSON.stringify(body)}),
    onSuccess: (value, variables) => { setSelected(value.id);setChecked([]);setConfirm(false);setDetails(null);setLabels('');if (value.version !== (variables.body as {expected_version?:number}).expected_version) notify(t('tracking.saved')) },
    onError:(error:Error)=>notify(error.message),
    onSettled:()=>{void queries.invalidateQueries({queryKey:['private',userId]})},
  })
  function start(repeat=false) {
    const manual = labels.split(/[\n,]/).map(s=>s.trim()).filter(Boolean)
    write.mutate({path:`/me/${route}`,body:{media_id:media.id,request_id:crypto.randomUUID(),repeat,skip_counts:skipCounts,manual_labels:manual}})
  }
  function mark(keys:string[],state:string,version=session.data?.version) {
    if (version===undefined) return
    write.mutate({path:`/me/${route}/${id}/${unit}/bulk`,body:{expected_version:version,keys,state}})
  }
  function selectUnit(key:string,value:boolean){setChecked(previous=>!value?previous.filter(item=>item!==key):previous.includes(key)||previous.length>=selectionLimit?previous:[...previous,key])}
  const manualForm = <div className="my-5 rounded border border-line p-4"><label className="block text-sm">{t('tracking.manualLabels')}<textarea className="mt-2 block min-h-20 w-full rounded border border-line p-3" value={labels} onChange={e=>setLabels(e.target.value)} /></label><p className="mt-2 text-xs text-muted">{t('tracking.manualHelp')}</p><label className="my-3 flex items-center gap-2 text-sm"><input type="checkbox" checked={skipCounts} onChange={e=>setSkipCounts(e.target.checked)} />{t('tracking.skipPolicy')}</label></div>
  if (!userId) return (
    <section className="progress-callout" aria-labelledby="progress-callout-title">
      <div className="progress-callout-copy">
        <span className="progress-callout-icon" aria-hidden="true"><ListChecks size={20}/></span>
        <div>
          <h2 id="progress-callout-title">{t('tracking.progress')}</h2>
          <p>{t('auth.progress')}</p>
        </div>
      </div>
      <Button onClick={()=>requireSignIn('progress')}>{t('tracking.track')}</Button>
    </section>
  )
  return <section className="mt-8 border-t border-line pt-6"><h2 className="text-xl font-medium">{t('tracking.progress')}</h2>
    {index.isPending ? <Loading variant="tracking"/> : index.error ? <ErrorState error={index.error} retry={()=>{void index.refetch()}}/> : <>
      {index.data.length>0 && <label className="my-4 block text-sm">{t('tracking.session')}<select className="ml-3 min-h-11 rounded border border-line px-3" value={id} onChange={e=>{setSelected(e.target.value);setChecked([])}}>{index.data.map((s,i)=><option key={s.id} value={s.id}>{t(s.kind==='repeat'?'tracking.repeat':'tracking.initial')} {i+1}{s.active?` · ${t('tracking.active')}`:''}</option>)}</select></label>}
      {!id ? <>{manualForm}<Button disabled={write.isPending} onClick={()=>start()}>{t('tracking.start')}</Button></> : session.isPending ? <Loading variant="tracking"/> : session.error ? <ErrorState error={session.error} retry={()=>{void session.refetch()}}/> : <>
        <p className="my-4 text-sm" role="status">{t('tracking.counts',{done:session.data.summary.done,skipped:session.data.summary.skipped,remaining:session.data.summary.remaining})}</p>
        {!session.data.coverage_complete && <p className="my-3 text-xs text-muted">{t('tracking.unknownCoverage')}</p>}
        {session.data.summary.caught_up && <p>{t('tracking.caughtUp')}</p>}
        {session.data.active && session.data.summary.next_key && <Button disabled={write.isPending} variant="secondary" onClick={()=>mark([session.data.summary.next_key!],done)}>{t('tracking.next',{label:session.data.summary.next_key})}</Button>}
        <InfinitePages layout="list" key={`${userId}:${media.id}:${id}`} initial={0}>{(batchOffset,controls)=><TrackingBatch id={id} route={route} unit={unit} offset={batchOffset} controls={controls} checked={checked} onSelect={selectUnit} onDetails={setDetails} onMark={mark} busy={write.isPending} done={done} mediaType={media.media_type}/>}</InfinitePages>
        {checked.length>=selectionLimit&&<p role="status" className="text-sm text-muted">{t('tracking.selectionLimit',{count:selectionLimit})}</p>}
        {checked.length>0&&<div className="my-4 flex flex-wrap gap-3"><Button disabled={write.isPending} onClick={()=>mark(checked,done)}>{t('tracking.markSelected')}</Button><Button disabled={write.isPending} variant="secondary" onClick={()=>mark(checked,'skipped')}>{t('tracking.skipSelected')}</Button></div>}
        {session.data.active&&completionUnavailable(session.data.media)&&<p className="my-3 text-sm text-muted">{t('tracking.completionUnavailable')}</p>}
        {session.data.active ? <><Button variant="secondary" disabled={write.isPending||completionUnavailable(session.data.media)} onClick={()=>setConfirm(true)}>{t('tracking.complete')}</Button>{manualForm}<Button variant="secondary" disabled={write.isPending||!labels.trim()} onClick={()=>write.mutate({path:`/me/media/${media.id}/manual-${unit}`,body:{media_id:media.id,session_id:id,request_id:crypto.randomUUID(),expected_version:session.data.version,manual_labels:labels.split(/[\n,]/).map(s=>s.trim()).filter(Boolean)}})}>{t('tracking.addManual')}</Button></> : <>{manualForm}<Button disabled={write.isPending} onClick={()=>start(true)}>{t(media.media_type==='anime'?'tracking.rewatch':'tracking.reread')}</Button></>}
        <Modal open={Boolean(details)} onOpenChange={open=>{if(!open)setDetails(null)}} title={t('personal.unitDetails')}>
          {details&&<form onSubmit={e=>{e.preventDefault();write.mutate({path:`/me/${route}/${id}/${unit}/${encodeURIComponent(details.key)}/details`,method:'PUT',body:{expected_version:details.version,rating:details.rating,notes:details.notes}})}}><label className="block text-sm">{t('personal.rating')}<select className="ml-3 min-h-11 border border-line rounded px-3" value={details.rating??''} onChange={e=>setDetails({...details,rating:e.target.value?Number(e.target.value):null})}><option value="">{t('media.notRated')}</option>{Array.from({length:10},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label><label className="my-5 block text-sm">{t('personal.notes')}<textarea className="mt-2 block min-h-24 w-full border border-line rounded p-3" maxLength={10000} value={details.notes} onChange={e=>setDetails({...details,notes:e.target.value})}/></label><Button disabled={write.isPending}>{t('common.save')}</Button></form>}
        </Modal>
        <Modal open={confirm} onOpenChange={setConfirm} title={t('tracking.completeQuestion')} description={t('tracking.completeHelp')}><div className="flex gap-3"><Button variant="secondary" onClick={()=>setConfirm(false)}>{t('common.cancel')}</Button><Button disabled={write.isPending||completionUnavailable(session.data.media)} onClick={()=>write.mutate({path:`/me/${route}/${id}/complete`,body:{expected_version:session.data.version}})}>{t('tracking.complete')}</Button></div></Modal>
      </>}
    </>}
  </section>
}

function TrackingBatch({id,route,unit,offset,controls,checked,onSelect,onDetails,onMark,busy,done,mediaType}:{
  id:string;route:string;unit:string;offset:number;controls:InfiniteControls<number>;checked:string[];onSelect:(key:string,value:boolean)=>void;
  onDetails:(value:{key:string;rating:number|null;notes:string;version:number})=>void;onMark:(keys:string[],state:string,version:number)=>void;busy:boolean;done:string;mediaType:Media['media_type'];
}){
  const {userId}=useAuth()
  const query=useQuery({queryKey:['private',userId,'session',id,offset],enabled:Boolean(userId&&id),queryFn:({signal})=>api<Session>(`/me/${route}/${id}/${unit}?offset=${offset}`,{signal,accountId:userId!}),retry:false}),data=query.data
  return <InfiniteBatch items={data?.units} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={data?.next_offset!=null&&data.next_offset>offset?data.next_offset:null} controls={controls} identity={item=>item.key} variant="tracking">
    {items=><ul className="my-5 divide-y divide-line">{items.map(item=><li key={item.key} className="flex flex-wrap items-center gap-3 py-3 text-sm"><label className="flex min-h-11 items-center gap-3"><input aria-label={t('tracking.select',{label:item.label})} type="checkbox" disabled={!data!.active||!item.released} checked={checked.includes(item.key)} onChange={event=>onSelect(item.key,event.target.checked)}/><span>{item.label}</span></label><span className="mr-auto">{item.title}</span><span className="text-xs text-muted">{t(`tracking.${item.state}`)}</span><Button variant="ghost" aria-label={t('personal.unitDetailsLabel',{label:item.label})} onClick={()=>onDetails({key:item.key,rating:item.rating??null,notes:item.notes??'',version:data!.version})}>{t('personal.unitDetails')}</Button>{data!.active&&item.released&&<><Button variant="ghost" disabled={busy} onClick={()=>onMark([item.key],done,data!.version)}>{t(mediaType==='anime'?'tracking.markWatched':'tracking.markRead')}</Button><Button variant="ghost" disabled={busy} onClick={()=>onMark([item.key],'skipped',data!.version)}>{t('tracking.skip')}</Button><Button variant="ghost" disabled={busy||item.state==='unresolved'} onClick={()=>onMark([item.key],'unresolved',data!.version)}>{t('tracking.unmark')}</Button></>}</li>)}</ul>}</InfiniteBatch>
}
