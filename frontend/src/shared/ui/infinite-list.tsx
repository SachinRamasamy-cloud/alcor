import {Fragment,useEffect,useLayoutEffect,useRef,useState,type ReactNode} from 'react'
import type {Media} from '../api/client'
import {t} from '../content'
import {Button,ErrorState} from '.'
import {Loading,type SkeletonKind} from './skeleton'

export type PagePosition={page:number;cursor:string}
export type InfiniteControls<P>={index:number;last:boolean;focus:boolean;previousIds:Set<string>;register:(ids:string[])=>void;append:(next:P,focus?:boolean)=>void}
export const mediaIdentity=(media:Media)=>`${media.media_type}:${media.source_ids?.anilist?`anilist:${media.source_ids.anilist}`:media.source_ids?.mal?`mal:${media.source_ids.mal}`:media.id}`
export function nextPosition(data:{next_cursor?:string|null;total_pages?:number|null;has_more?:boolean},current:PagePosition):PagePosition|null{
  if(data.has_more===false)return null
  if(data.next_cursor)return data.next_cursor!==current.cursor?{page:current.page+1,cursor:data.next_cursor}:null
  if(data.total_pages!=null&&current.page<data.total_pages)return {page:current.page+1,cursor:''}
  return null
}

// Callers key this component by account and complete filter/context identity.
// Each child keeps the original query hook mounted, rather than caching stale JSX/data.
export function InfinitePages<P>({initial,children,layout='media'}:{initial:P;children:(position:P,controls:InfiniteControls<P>)=>ReactNode;layout?:'media'|'list'}){
  const [rows,setRows]=useState(()=>[{position:initial,ids:[] as string[],focus:false}])
  return <div className={`infinite-pages${layout==='media'?' media-grid':''}`}>{rows.map((row,index)=><Fragment key={index}>{children(row.position,{
    index,last:index===rows.length-1,focus:row.focus,previousIds:new Set(rows.slice(0,index).flatMap(item=>item.ids)),
    register:ids=>setRows(previous=>JSON.stringify(previous[index]?.ids)===JSON.stringify(ids)?previous:previous.map((item,i)=>i===index?{...item,ids}:item)),
    append:(position,focus=false)=>setRows(previous=>index!==previous.length-1||previous.some(item=>JSON.stringify(item.position)===JSON.stringify(position))?previous:[...previous,{position,ids:[],focus}]),
  })}</Fragment>)}</div>
}

export function InfiniteMore({onLoad,automatic=true,busy=false}:{onLoad:(manual?:boolean)=>void;automatic?:boolean;busy?:boolean}){
  const target=useRef<HTMLDivElement>(null),requested=useRef(false)
  useEffect(()=>{
    if(!automatic||busy||!target.current||typeof IntersectionObserver==='undefined')return
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)&&!requested.current){requested.current=true;onLoad(Boolean(target.current?.contains(document.activeElement)))}
    },{rootMargin:'320px 0px'})
    observer.observe(target.current)
    return()=>observer.disconnect()
  },[automatic,busy,onLoad])
  return <div ref={target} className="infinite-more"><Button variant="secondary" disabled={busy} onClick={()=>{if(!requested.current){requested.current=true;onLoad(true)}}}>{t('common.loadMore')}</Button></div>
}

export function InfiniteBatch<T,P>({items,pending,fetching=false,error,retry,next,controls,identity,children,empty,variant='catalogue'}:{
  items:T[]|undefined;pending:boolean;fetching?:boolean;error?:Error|null;retry:()=>void;next:P|null;controls:InfiniteControls<P>;
  identity:(item:T)=>string;children:(items:T[])=>ReactNode;empty?:ReactNode;variant?:SkeletonKind;
}){
  const signature=JSON.stringify(items?.map(identity)),register=controls.register
  const root=useRef<HTMLDivElement>(null),focused=useRef(false)
  useLayoutEffect(()=>{if(signature!==undefined)register(JSON.parse(signature) as string[])},[signature,register])
  useLayoutEffect(()=>{
    if(controls.focus&&!pending&&!focused.current){const target=root.current?.querySelector<HTMLElement>('a,button,input,summary,[tabindex]');if(target){focused.current=true;target.focus({preventScroll:true})}}
  },[controls.focus,pending,signature,error])
  if(pending&&!items)return <Loading variant={variant} count={7}/>
  const seen=new Set(controls.previousIds)
  const visible=(items??[]).filter(item=>{const key=identity(item);if(seen.has(key))return false;seen.add(key);return true})
  return <div ref={root} className="infinite-batch">
    {visible.length?children(visible):!error&&controls.index===0&&!next?empty:null}
    {error?<ErrorState error={error} retry={retry}/>:controls.last&&next!==null?<>
      {!visible.length&&<p className="coverage-note">{t('catalogue.batchEmptyBody')}</p>}
      <InfiniteMore busy={fetching} automatic={Boolean(visible.length)} onLoad={manual=>controls.append(next,manual)}/>
    </>:null}
  </div>
}
