import { MoreHorizontal } from 'lucide-react'
import type { Media } from '../shared/api/client'
import { PersonalNav } from '../widgets/personal-nav'
import { useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { useAuth } from '../shared/auth'
import { useCollection, useCollections, useCollectionWrite } from '../features/collections'
import { MediaCard } from '../entities/media'
import { t } from '../shared/content'
import { Button, InfiniteBatch, InfinitePages, Modal } from '../shared/ui'
import {mediaIdentity,nextPosition,type InfiniteControls,type PagePosition} from '../shared/ui/infinite-list'
import {useBackend} from '../shared/api/backend'

export function CollectionsPage() {
  const {userId,requireSignIn}=useAuth()
  const {ready}=useBackend()
  const {id=''}=useParams()
  const [params]=useSearchParams()
  const detail=useCollection(id,0)
  const write=useCollectionWrite()
  const [name,setName]=useState('')
  const [deleting,setDeleting]=useState(false)
  const [managedItem,setManagedItem]=useState<{media:Media;position:number;version:number}|null>(null)
  const data=detail.data
  return <div className="shell page-body personal-page"><PersonalNav/><div className="page-heading"><h1>{data?.name??t('collections.title')}</h1><Link className="subtle-link" to="/library">{t('nav.library')}</Link></div>
    {!userId?<div className="state-box"><p>{t('auth.library')}</p><Button onClick={()=>requireSignIn()}>{t('nav.signIn')}</Button></div>:<>
      <form className="personal-toolbar" onSubmit={e=>{e.preventDefault();if(id&&data)write.mutate({path:`/me/collections/${id}`,method:'PATCH',body:{name,expected_version:data.version}});else write.mutate({path:'/me/collections',method:'POST',body:{name,request_id:crypto.randomUUID()}});setName('')}}><label className="text-sm">{t('collections.name')}<input className="ml-3 min-h-11 rounded border border-line px-3" maxLength={100} value={name} onChange={e=>setName(e.target.value)} required/></label><Button disabled={!name.trim()||write.isPending}>{t(id?'collections.rename':'collections.create')}</Button>{id&&<Button type="button" variant="secondary" onClick={()=>setDeleting(true)}>{t('collections.delete')}</Button>}</form>
      {id?<InfinitePages key={JSON.stringify([userId,ready,id])} initial={0}>{(offset,controls)=><CollectionItemsBatch id={id} offset={offset} controls={controls} onManage={setManagedItem}/>}</InfinitePages>:<InfinitePages layout="list" key={JSON.stringify([userId,ready,params.toString()])} initial={{page:Number(params.get('page'))||1,cursor:params.get('cursor')??''}}>{(position,controls)=><CollectionListBatch position={position} controls={controls}/>}</InfinitePages>}
    </>}
    <Modal open={Boolean(managedItem)} onOpenChange={open=>{if(!open)setManagedItem(null)}} title={managedItem?.media.title??t('collections.title')}><form className="personal-form" onSubmit={e=>{e.preventDefault();if(managedItem&&data)write.mutate({path:`/me/collections/${id}/items/${managedItem.media.id}`,method:'PUT',body:{expected_version:managedItem.version,position:Number(new FormData(e.currentTarget).get('position'))}},{onSuccess:()=>setManagedItem(null)})}}><label>{t('collections.position')}<input key={managedItem?.media.id} type="number" min={0} max={100000} name="position" defaultValue={managedItem?.position}/></label><div className="personal-dialog-actions"><Button disabled={write.isPending}>{t('common.save')}</Button><Button type="button" variant="secondary" disabled={write.isPending} onClick={()=>{if(managedItem&&data)write.mutate({path:`/me/collections/${id}/items/${managedItem.media.id}?expected_version=${managedItem.version}`,method:'DELETE'},{onSuccess:()=>setManagedItem(null)})}}>{t('common.remove')}</Button></div></form></Modal>
    <Modal open={deleting} onOpenChange={setDeleting} title={t('collections.deleteQuestion')} description={t('collections.deleteHelp')}><div className="flex gap-3"><Button variant="secondary" onClick={()=>setDeleting(false)}>{t('common.cancel')}</Button><Button disabled={write.isPending||!data} onClick={()=>{if(data)write.mutate({path:`/me/collections/${id}?expected_version=${data.version}`,method:'DELETE'},{onSuccess:()=>{setDeleting(false);window.location.assign('/collections')}})}}>{t('collections.delete')}</Button></div></Modal>
  </div>
}
function CollectionItemsBatch({id,offset,controls,onManage}:{id:string;offset:number;controls:InfiniteControls<number>;onManage:(item:{media:Media;position:number;version:number})=>void}){
  const query=useCollection(id,offset),data=query.data
  return <InfiniteBatch items={data?.items} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={data?.next_offset??null} controls={controls} identity={item=>mediaIdentity(item.media)} variant="collection-detail" empty={<p className="my-8 text-sm text-muted">{t('collections.noItems')}</p>}>
    {items=><div className="media-grid">{items.map(item=><MediaCard key={item.media.id} media={item.media} context={<p className="card-meta">{t('collections.position')}: {item.position}</p>} actions={<button className="card-save" aria-label={t('media.manageLabel',{title:item.media.title})} onClick={()=>onManage({...item,version:data!.version})}><MoreHorizontal size={18}/></button>}/>)}</div>}</InfiniteBatch>
}
function CollectionListBatch({position,controls}:{position:PagePosition;controls:InfiniteControls<PagePosition>}){
  const query=useCollections(position.cursor,position.page)
  return <InfiniteBatch items={query.data?.data} pending={query.isPending} fetching={query.isFetching} error={query.error} retry={()=>{void query.refetch()}} next={query.data?nextPosition(query.data,position):null} controls={controls} identity={item=>item.id} variant="collections" empty={<p>{t('collections.empty')}</p>}>
    {items=><div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">{items.map(item=><Link key={item.id} to={`/collections/${item.id}`} className="rounded border border-line p-6"><h2 className="text-lg font-medium">{item.name}</h2><p className="mt-3 text-sm text-muted">{t('collections.count',{count:item.total})}</p></Link>)}</div>}</InfiniteBatch>
}
