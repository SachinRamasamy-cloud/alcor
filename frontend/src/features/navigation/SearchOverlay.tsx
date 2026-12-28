import {useEffect,useState} from 'react'
import {Link,useNavigate} from 'react-router-dom'
import {Search,ArrowUpRight,History} from 'lucide-react'
import {useCatalogue} from '../catalogue'
import {Modal} from '../../shared/ui'
import {mediaPath} from '../../shared/api/anilist'
import {useAuth} from '../../shared/auth'
import {readRecent,remember} from './navigation'

export function SearchOverlay({path}:{path:string}){
  const [open,setOpen]=useState(false)
  const {userId}=useAuth()
  const scope='alcor:recent:'+ (userId??'guest')
  return <>
    <button className="icon-button" aria-label="Search" onClick={()=>setOpen(true)}><Search size={19}/></button>
    <Modal open={open} onOpenChange={setOpen} title="Search" className="quick-search">
      {open&&<Results key={scope} scope={scope} path={path} close={()=>setOpen(false)}/>}
    </Modal>
  </>
}

function Results({scope,path,close}:{scope:string;path:string;close:()=>void}){
  const navigate=useNavigate()
  const [text,setText]=useState('')
  const [term,setTerm]=useState('')
  const [active,setActive]=useState(-1)
  const [history,setHistory]=useState(()=>{try{return readRecent(sessionStorage.getItem(scope))}catch{return []}})
  const value=text.trim()
  useEffect(()=>{
    const id=setTimeout(()=>setTerm(value),350)
    return ()=>clearTimeout(id)
  },[value])
  const query=useCatalogue(path,new URLSearchParams({q:term}),term.length>0&&term===value)
  const matches=term===value&&value?query.data?.data.slice(0,6)??[]:[]
  const params=new URLSearchParams()
  if(path!=='/search')params.set('type',path.slice(1))
  if(value)params.set('q',value)
  const all='/search?'+params
  function finish(){
    if(value)try{sessionStorage.setItem(scope,JSON.stringify(remember(history,value)))}catch{/* storage is optional */}
    close()
  }
  function change(next:string){setText(next);setActive(-1)}
  return <form onSubmit={event=>{
    event.preventDefault()
    const pick=matches[active]
    finish()
    navigate(pick?mediaPath(pick):all)
  }}>
    <label className="quick-input"><Search size={18}/>
      <input autoFocus value={text} placeholder={path==='/search'?'Anime or manga title':path==='/anime'?'Anime title':'Manga title'} maxLength={120}
        aria-label="Search titles" role="combobox" aria-expanded={!!matches.length} aria-controls="quick-results" aria-autocomplete="list"
        aria-activedescendant={matches[active]?'match-'+active:undefined}
        onChange={e=>change(e.target.value)} onKeyDown={e=>{
          if(!matches.length||!['ArrowDown','ArrowUp'].includes(e.key))return
          e.preventDefault()
          const next=e.key==='ArrowDown'?(active+1)%matches.length:active<=0?matches.length-1:active-1
          setActive(next)
          document.getElementById('match-'+next)?.scrollIntoView({block:'nearest'})
        }}/>
    </label>
    {!value&&history.length>0&&<div className="search-recent">
      <header>Recent searches<button type="button" onClick={()=>{setHistory([]);try{sessionStorage.removeItem(scope)}catch{/* optional */}}}>Clear</button></header>
      {history.map(q=><button type="button" key={q} onClick={()=>{change(q);document.querySelector<HTMLInputElement>('.quick-input input')?.focus()}}><History size={16}/>{q}</button>)}
    </div>}
    <div role="status">{value&&(term!==value||query.isPending?'Searching…':query.error?'Search unavailable. Try again.':!matches.length?'No matches found.':'')}</div>
    <div id="quick-results" role="listbox" aria-label="Titles">
      {matches.map((media,i)=><Link role="option" id={'match-'+i} aria-selected={active===i} key={media.id} to={mediaPath(media)} onClick={finish}>
        {media.image_url&&<img alt="" src={media.image_url}/>}
        <span>{media.title}<small>{[media.original_title??media.aliases?.[0],media.year,media.format].filter(Boolean).join(' · ')}</small></span>
      </Link>)}
    </div>
    <Link to={all} onClick={finish}>{value?'See all results':'Advanced search'} <ArrowUpRight size={16}/></Link>
  </form>
}
