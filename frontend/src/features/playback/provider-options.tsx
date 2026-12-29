import { useState } from 'react'
import type { ProviderLink } from '../../shared/api/provider-links'
import { t } from '../../shared/content'

function domainFor(link: ProviderLink): string {
  const key = link.site.toLowerCase().replace(/[^a-z0-9]/g, '')
  const known: [string, string][] = [
    ['crunchyroll', 'crunchyroll.com'],
    ['netflix', 'netflix.com'],
    ['hulu', 'hulu.com'],
    ['disney', 'disneyplus.com'],
    ['prime', 'primevideo.com'],
    ['amazon', 'primevideo.com'],
    ['apple', 'tv.apple.com'],
    ['hbo', 'max.com'],
    ['youtube', 'youtube.com'],
    ['hidive', 'hidive.com'],
    ['bilibili', 'bilibili.tv'],
    ['funimation', 'funimation.com'],
    ['tubi', 'tubitv.com'],
    ['vrv', 'vrv.co'],
    ['paramount', 'paramountplus.com'],
    ['peacock', 'peacocktv.com'],
  ]
  const match = known.find(([needle]) => key.includes(needle))
  if (match) return match[1]
  try {
    return new URL(link.url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
}

function ProviderIcon({ link }: { link: ProviderLink }) {
  const domain = domainFor(link)
  const sources = domain
    ? [
        `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`,
        `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`,
      ]
    : []
  const [step, setStep] = useState(0)
  const src = sources[step]
  if (!src) {
    return (
      <span className="provider-icon provider-icon-fallback" aria-hidden="true">
        {link.site.slice(0, 2).toUpperCase()}
      </span>
    )
  }
  return (
    <span className="provider-icon" aria-hidden="true">
      <img
        src={src}
        alt=""
        width={68}
        height={68}
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setStep(current => current + 1)}
      />
    </span>
  )
}

export function ProviderOptions({ links }: { links: ProviderLink[] }) {
  const unique = new Map<string, ProviderLink>()
  for (const link of links.filter(item => !item.title)) {
    const key = link.site.toLowerCase()
    if (!unique.has(key)) unique.set(key, link)
  }
  for (const link of links) {
    const key = link.site.toLowerCase()
    if (!unique.has(key)) unique.set(key, link)
  }
  const platforms = [...unique.values()]
  if (!platforms.length) return null
  return (
    <section id="providers" className="providers-section">
      <div className="section-heading">
        <h2>{t('playback.providers')}</h2>
      </div>
      <div className="providers-rail" role="region" aria-label={t('playback.providers')} tabIndex={0}>
        {platforms.map(link => (
          <a
            key={link.url}
            className="provider-tile"
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={t('playback.openProvider', { site: link.site })}
            title={link.site}
          >
            <ProviderIcon link={link} />
            <span className="provider-name">{link.site}</span>
          </a>
        ))}
      </div>
    </section>
  )
}
