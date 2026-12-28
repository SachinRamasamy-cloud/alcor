import {useState} from 'react'
import {ArrowUpRight} from 'lucide-react'
import type {ProviderLink} from '../../shared/api/provider-links'
import {t} from '../../shared/content'

export function ProviderOptions({links}:{links:ProviderLink[]}){
  const [selection,setSelection]=useState('')
  const episodes=links.filter(link=>link.title)
  const current=episodes.find(link=>link.url===selection)??episodes[0]
  return <section id="providers" className="my-5 grid gap-3 rounded-xl border border-ink/10 p-4">
    <h2 className="font-semibold">{t('playback.providers')}</h2>
    <div className="flex flex-wrap gap-2">{links.filter(link=>!link.title).map(link=>
      <a className="button button-secondary" key={link.url} href={link.url} target="_blank" rel="noopener noreferrer">{link.site}<ArrowUpRight size={15} aria-hidden/></a>)}</div>
    {current&&<div className="flex flex-wrap items-center gap-2">
      <select className="min-w-0 max-w-full flex-1 truncate rounded-lg border border-ink/20 p-2 text-sm" aria-label={t('playback.providerEpisode')} value={current.url} onChange={event=>setSelection(event.target.value)}>
        {episodes.map(link=><option key={link.url} value={link.url}>{link.site} · {link.title}</option>)}
      </select>
      <a className="button button-primary" href={current.url} target="_blank" rel="noopener noreferrer">{t('playback.openProvider',{site:current.site})}<ArrowUpRight size={15} aria-hidden/></a>
    </div>}
    <p className="text-xs text-muted">{t('playback.providerNotice')}</p>
  </section>
}
