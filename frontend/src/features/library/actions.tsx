import {useLayoutEffect,useRef,useState} from 'react'
import * as Menu from '@radix-ui/react-dropdown-menu'
import {Link} from 'react-router-dom'
import {useQuery} from '@tanstack/react-query'
import {Ban,BookOpen,FolderPlus,ListChecks,MoreHorizontal,Pause,Play,SlidersHorizontal,X} from 'lucide-react'
import {SaveButton,useLibraryWrite,type Entry} from '.'
import {CompleteTitle} from './complete'
import {readSavedStatus} from './status'
import {PersonalDetails} from './details'
import {CollectionPicker} from '../collections'
import type {Media} from '../../shared/api/client'
import {resolveMedia} from '../../shared/api/identity'
import {mediaPath} from '../../shared/api/anilist'
import {useAuth} from '../../shared/auth'
import {useBackend} from '../../shared/api/backend'
import {t} from '../../shared/content'
import {Button,ErrorState,Loading,Modal,focusWithoutScroll} from '../../shared/ui'
import {captureFlyOrigin,type FlyOrigin} from '../../shared/motion'
import {libraryStatusLabel} from './labels'
import {FavoriteButton} from './favorites'
import {RecommendationFeedbackAction,type FeedbackContext} from '../recommendations/feedback'

type RecommendationAction={recommendationContext?:FeedbackContext;feedbackVersion?:number}

export function useSavedEntry(media:Media){
  const {userId}=useAuth(),{ready}=useBackend()
  return useQuery({queryKey:['private',userId,'media-status',media.media_type,media.id],enabled:Boolean(userId&&ready),queryFn:()=>readSavedStatus(media,userId!),staleTime:30000,retry:false})
}
export function CardStatus({media}:{media:Media}){
  const {userId}=useAuth(),saved=useSavedEntry(media)
  return userId&&saved.data?<div className="card-context"><span className="personal-card-status">{libraryStatusLabel(saved.data)}</span></div>:null
}
export function StatusActions({entry,close,menuItem=false}:{entry:Entry;close:()=>void;menuItem?:boolean}){
  const write=useLibraryWrite(),{userId}=useAuth(),account=useRef(userId)
  useLayoutEffect(()=>{account.current=userId;return()=>{account.current=null}},[userId])
  return <>{entry.allowed_statuses?.filter(status=>status!=='completed'&&!(status==='in_progress'&&entry.status==='planned')).map(status=>{const Icon=status==='in_progress'?Play:status==='on_hold'?Pause:status==='dropped'?X:status==='not_interested'?Ban:BookOpen;return <Button menuItem={menuItem} key={status} variant="secondary" disabled={write.isPending} onClick={()=>{const owner=userId;write.mutate({id:entry.media.id,status,version:entry.version},{onSuccess:()=>{if(account.current===owner)close()}})}}>{menuItem&&<Icon size={16} aria-hidden="true"/>}{t(status==='in_progress'?'library.resume':`status.${status}`)}</Button>})}</>
}
function Management({media,entry:initialEntry,close,origin,recommendationContext,feedbackVersion}:{media:Media;entry:Entry|null;close:()=>void;origin?:FlyOrigin}&RecommendationAction){
  const [entry]=useState(initialEntry)
  const [editor,setEditor]=useState<'collections'|'details'|null>(null)
  const write=useLibraryWrite(),{userId}=useAuth(),account=useRef(userId)
  useLayoutEffect(()=>{account.current=userId;return()=>{account.current=null}},[userId])
  function change(status:Entry['status']){const owner=userId;write.mutate({id:media.id,status,version:entry?.version},{onSuccess:()=>{if(account.current===owner)close()}})}
  return <>
    {(!entry||entry.status==='planned')&&<><SaveButton menuItem media={media} origin={origin} onSaved={close}/><Button menuItem disabled={write.isPending} onClick={()=>change('in_progress')}><Play size={16} aria-hidden="true"/>{t(media.media_type==='anime'?'library.startWatching':'library.startReading')}</Button></>}
    {(!entry||['planned','in_progress','on_hold','dropped','completed'].includes(entry.status))&&<CompleteTitle menuItem media={media} entry={entry??undefined} label={t(media.media_type==='anime'?'library.markWatched':'library.markRead')} onComplete={close}/>}
    {entry?<StatusActions menuItem entry={entry} close={close}/>:<Button menuItem disabled={write.isPending} onClick={()=>change('not_interested')}><Ban size={16} aria-hidden="true"/>{t('status.not_interested')}</Button>}
    <Menu.Separator className="select-separator"/>
    <FavoriteButton menuItem media={media}/>
    {recommendationContext&&<RecommendationFeedbackAction menuItem media={media} context={recommendationContext} version={feedbackVersion} onDone={close}/>}
    <Button menuItem onClick={()=>setEditor('collections')}><FolderPlus size={16} aria-hidden="true"/>{t('collections.add')}</Button>
    {entry&&<Button menuItem onClick={()=>setEditor('details')}><SlidersHorizontal size={16} aria-hidden="true"/>{t('personal.title')}</Button>}
    <Menu.Separator className="select-separator"/>
    <Menu.Item asChild><Link className="select-option card-action-option" to={`${mediaPath(media)}#your-progress`}><ListChecks size={16} aria-hidden="true"/>{t('media.yourProgress')}</Link></Menu.Item>
    <Modal open={Boolean(editor)} onOpenChange={open=>{if(!open)setEditor(null)}} title={t(editor==='collections'?'collections.add':'personal.title')}>
      {editor==='collections'?<><CollectionPicker media={media}/><Link className="subtle-link" to="/collections">{t('collections.title')}</Link></>:editor==='details'?<PersonalDetails media={media} showFavorite={false}/>:null}
    </Modal>
  </>
}
function ResolvedManagement({media,close,origin,...recommendation}:{media:Media;close:()=>void;origin?:FlyOrigin}&RecommendationAction){
  const {userId}=useAuth()
  const saved=useSavedEntry(media)
  const resolved=useQuery({queryKey:['private',userId,'source-identity',media.id],enabled:!saved.isPending&&!saved.error,queryFn:()=>saved.data?Promise.resolve(saved.data.media):resolveMedia(media,userId!),retry:false,staleTime:Infinity})
  if(resolved.error||saved.error)return <ErrorState error={saved.error??resolved.error} retry={()=>{if(saved.error)void saved.refetch();else void resolved.refetch()}}/>
  if(resolved.isPending||saved.isPending)return <Loading variant="card-menu"/>
  return <Management media={resolved.data} entry={saved.data??null} origin={origin} close={close} {...recommendation}/>
}
export function stableFocusFallback(button: HTMLElement): HTMLElement | null {
  const card=button.closest('[data-media-source]')
  return card?.closest<HTMLElement>('.media-grid,.browse-rail,.infinite-batch,.infinite-pages')
    ?? button.closest<HTMLElement>('.infinite-batch,.infinite-pages,section,.page-body,main')
    ?? document.getElementById('main')
}
function SignedInActions({media,presentation='card',...recommendation}:{media:Media;presentation?:'card'|'hero'}&RecommendationAction){
  const [open,setOpen]=useState(false),{ready}=useBackend(),saved=useSavedEntry(media)
  const [origin,setOrigin]=useState<FlyOrigin>()
  const focusFallback=useRef<HTMLElement|null>(null)
  const trigger=useRef<HTMLButtonElement|null>(null)
  function rememberFallback(button:HTMLElement){setOrigin(captureFlyOrigin(button));focusFallback.current=stableFocusFallback(button)}
  return <Menu.Root open={open} onOpenChange={setOpen} modal={false}><Menu.Trigger asChild><button ref={trigger} className={presentation==='hero'?'button button-secondary':'card-save'} aria-label={t('media.manageLabel',{title:media.title})} title={ready?saved.data?libraryStatusLabel(saved.data):t('media.cardActions'):t('backend.actionUnavailable')} disabled={!ready} onPointerDown={event=>rememberFallback(event.currentTarget)} onKeyDown={event=>{if(['Enter',' ','ArrowDown'].includes(event.key))rememberFallback(event.currentTarget)}}><MoreHorizontal size={18} aria-hidden="true"/>{presentation==='hero'&&t('media.cardActions')}</button></Menu.Trigger>
    <Menu.Portal><Menu.Content className="select-popup card-actions-popup" align="end" sideOffset={8} collisionPadding={12} aria-label={t('media.manageLabel',{title:media.title})} onInteractOutside={event=>{if(event.target instanceof Element&&event.target.closest('[role="dialog"],.dialog-overlay'))event.preventDefault()}} onCloseAutoFocus={event=>{event.preventDefault();focusWithoutScroll(trigger.current?.isConnected?trigger.current:focusFallback.current?.isConnected?focusFallback.current:document.getElementById('main'))}}>
      {open&&ready&&<ResolvedManagement media={media} origin={origin} close={()=>setOpen(false)} {...recommendation}/>} {!ready&&<p role="status">{t('backend.actionUnavailable')}</p>}
    </Menu.Content></Menu.Portal></Menu.Root>
}
export function CardActions({media,presentation='card',...recommendation}:{media:Media;presentation?:'card'|'hero'}&RecommendationAction){
  const {userId}=useAuth()
  if(!userId)return <SaveButton media={media} compact={presentation==='card'}/>
  return <><SignedInActions key={`${userId}:${media.id}`} media={media} presentation={presentation} {...recommendation}/>{presentation==='card'&&<SaveButton media={media} compact/>}</>
}
