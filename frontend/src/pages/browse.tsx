import { useEffect } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { Calendar } from 'lucide-react'
import { useBrowse, useCatalogue, useGenres } from '../features/catalogue'
import { DiscoveryControls } from '../features/discovery'
import { useDiscoveryMode, type DiscoveryMode } from '../features/catalogue/policy'
import { useDiscoveryShelves } from '../features/catalogue/shelf-refill'
import { DiscoveryNotice } from '../features/catalogue/visibility'
import { CardActions, CardStatus } from '../features/library/actions'
import { MediaGrid } from '../entities/media'
import { mediaPath } from '../shared/api/anilist'
import type { Media } from '../shared/api/client'
import { useAuth } from '../shared/auth'
import { useBackend } from '../shared/api/backend'
import { formatDate, t, type MessageKey } from '../shared/content'
import { Button, InfiniteBatch, InfinitePages } from '../shared/ui'
import { mediaIdentity, type InfiniteControls, type PagePosition } from '../shared/ui/infinite-list'
import { SelectMenu } from '../shared/ui/select-menu'
export { BrowseShelf } from '../features/catalogue/shelf'

function chipLabel(key: string, value: string): string {
  if (key === 'has_score') return t('discovery.ratedOnly')
  if (key === 'has_image') return t('discovery.coversOnly')
  if (key === 'released') return t('catalogue.released')
  if (key === 'memory') return t('discovery.memory')
  if (key === 'genre_match') return t(value === 'any' ? 'discovery.matchAny' : 'discovery.matchAll')
  if (key === 'mode') return t(value === 'hide_watched' ? 'discovery.hideWatched' : value === 'new_to_me' ? 'discovery.newToMe' : 'discovery.all')
  if (key === 'sort' && ['popular', 'score', 'title', 'year', 'trending'].includes(value)) return t(`catalogue.${value}` as MessageKey)
  if (key === 'status' && ['FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'HIATUS', 'CANCELLED'].includes(value)) return t(`release.${value}` as MessageKey)
  const labels: Record<string, MessageKey> = {
    year: 'catalogue.year',
    year_from: 'discovery.yearFrom',
    year_to: 'discovery.yearTo',
    studio: 'media.studio',
    score_min: 'discovery.scoreMin',
    units_max: 'discovery.unitsMax',
  }
  return labels[key] ? `${t(labels[key])}: ${value}` : value.replaceAll('_', ' ')
}

function FeaturedRail({ type, mode }: { type: 'anime' | 'manga'; mode: DiscoveryMode }) {
  const browse = useBrowse(type)
  const visibility = useDiscoveryShelves(type, browse.data ? { ongoing: browse.data.ongoing } : {}, mode)
  if (browse.isPending || visibility.pending) {
    return (
      <section className="home-section upcoming-section">
        <div className="section-heading"><h2>{t(type === 'anime' ? 'browse.upcoming' : 'browse.publishing')}</h2></div>
        <div className="upcoming-rail" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => <div key={i} className="skeleton-block upcoming-skeleton" />)}
        </div>
      </section>
    )
  }
  if (browse.error) return null
  const items = visibility.shelves.ongoing ?? []
  if (!items.length) return null
  const badge = t(type === 'anime' ? 'browse.upcoming' : 'browse.publishing')
  return (
    <section className="home-section upcoming-section">
      <div className="section-heading">
        <h2>{badge}</h2>
      </div>
      <div className="upcoming-rail" role="region" aria-label={badge} tabIndex={0}>
        {items.map((media: Media) => {
          const art = media.banner_url || media.image_url
          const when = media.start_date ? formatDate(media.start_date) : media.year ? String(media.year) : null
          return (
            <Link key={media.id} className="upcoming-card" to={mediaPath(media)}>
              <div className="upcoming-art">
                {art && <img src={art} alt="" loading="lazy" onError={event => { event.currentTarget.hidden = true }} />}
                <span className="upcoming-shade" aria-hidden="true" />
                <span className="upcoming-badge">{badge}</span>
              </div>
              <div className="upcoming-copy">
                <p className="upcoming-title">{media.title}</p>
                {when && <p className="upcoming-date"><Calendar size={12} aria-hidden="true" />{when}</p>}
              </div>
            </Link>
          )
        })}
      </div>
    </section>
  )
}

function AllMediaBatch({
  type,
  params,
  position,
  controls,
  reset,
}: {
  type: 'anime' | 'manga'
  params: URLSearchParams
  position: PagePosition
  controls: InfiniteControls<PagePosition>
  reset: () => void
}) {
  const request = new URLSearchParams(params)
  if (controls.index > 0) {
    request.set('page', String(position.page))
    request.delete('cursor')
    if (position.cursor) request.set('cursor', position.cursor)
  }
  if (request.get('memory') === 'true' && request.has('cursor')) request.delete('page')
  const query = useCatalogue(`/${type}`, request)
  const data = query.data
  if (query.personalUnavailable) return <DiscoveryNotice unavailable refetch={query.refetch} />
  const next = data?.has_more && data.next_cursor && data.next_cursor !== position.cursor
    ? { page: position.page + 1, cursor: data.next_cursor }
    : null
  return (
    <InfiniteBatch
      items={data?.data}
      pending={query.isPending}
      fetching={query.isFetching}
      error={query.error}
      retry={() => { void query.refetch() }}
      next={next}
      controls={controls}
      identity={mediaIdentity}
      empty={
        <div className="state-box">
          <h2>{t('catalogue.noResults')}</h2>
          <p>{t('catalogue.noResultsBody')}</p>
          <Button variant="secondary" onClick={reset}>{t('catalogue.reset')}</Button>
        </div>
      }
    >
      {items => (
        <MediaGrid
          nested
          items={items}
          actions={media => <CardActions media={media} />}
          context={media => <CardStatus media={media} />}
        />
      )}
    </InfiniteBatch>
  )
}

export function BrowsePage() {
  const type = useLocation().pathname === '/manga' ? 'manga' : 'anime'
  const { userId } = useAuth()
  const { ready } = useBackend()
  const [params, setParams] = useSearchParams()
  const mode = useDiscoveryMode(params)
  const requestParams = new URLSearchParams(params)
  requestParams.set('mode', mode)
  const genres = useGenres(true)

  useEffect(() => {
    document.title = `${t(type === 'anime' ? 'nav.anime' : 'nav.manga')} · ${t('brand')}`
  }, [type])

  function select(key: string, values: string[]) {
    setParams(previous => {
      const next = new URLSearchParams(previous)
      next.delete(key)
      if (key === 'include_genres') next.delete('genre')
      values.forEach(value => next.append(key, value))
      next.delete('page')
      next.delete('cursor')
      return next
    })
  }

  const options = (values: string[]) => values.map(value => ({ value, label: value }))
  const hasFilters = [...params].some(([key, value]) => !['page', 'cursor', 'mode'].includes(key) && value && value !== 'false' && value !== 'all')
  const preview = useCatalogue(`/${type}`, requestParams)
  const years = Array.from({ length: new Date().getFullYear() - 1898 }, (_, i) => String(new Date().getFullYear() + 1 - i))
  const formats = type === 'manga' ? ['Manga', 'Manhwa', 'Manhua', 'Light Novel'] : ['TV', 'Movie', 'OVA', 'ONA', 'Special']

  return (
    <div className="shell page-body browse-catalog">
      <header className="browse-top">
        <div className="browse-top-copy">
          <h1>{t(type === 'anime' ? 'nav.anime' : 'nav.manga')}</h1>
          <p>{t(type === 'anime' ? 'browse.animeIntro' : 'browse.mangaIntro')}</p>
        </div>
        <div className="browse-filter-pills" role="group" aria-label={t('catalogue.filters')}>
          <SelectMenu
            compact
            label={t('catalogue.genre')}
            placeholder={t('catalogue.genre')}
            options={options(genres.data ?? [])}
            values={[...params.getAll('include_genres'), ...params.getAll('genre')]}
            onChange={values => select('include_genres', values)}
          />
          <SelectMenu
            compact
            label={t('catalogue.year')}
            placeholder={t('catalogue.year')}
            options={options(years)}
            values={params.getAll('year')}
            onChange={values => select('year', values)}
          />
          <SelectMenu
            compact
            label={t('catalogue.format')}
            placeholder={t('catalogue.format')}
            options={options(formats)}
            values={params.getAll('format')}
            onChange={values => select('format', values)}
          />
          <SelectMenu
            compact
            label={t('media.status')}
            placeholder={t('media.status')}
            options={(['FINISHED', 'RELEASING', 'NOT_YET_RELEASED', 'HIATUS', 'CANCELLED'] as const).map(value => ({ value, label: t(`release.${value}`) }))}
            values={params.getAll('status')}
            onChange={values => select('status', values)}
          />
          <SelectMenu
            compact
            label={t('catalogue.sort')}
            placeholder={t('catalogue.popular')}
            options={(['popular', 'score', 'trending', 'year', 'title'] as const).map(value => ({ value, label: t(`catalogue.${value}`) }))}
            values={[params.get('sort') ?? 'popular']}
            multiple={false}
            onChange={values => select('sort', values)}
          />
          <DiscoveryControls params={params} mode={mode} onChange={setParams} items={preview.data?.data} />
        </div>
      </header>

      {hasFilters && (
        <div className="browse-active-bar">
          <div className="active-filters" aria-label={t('catalogue.activeFilters')}>
            {[...params]
              .filter(([key, value]) => !['page', 'cursor', 'mode'].includes(key) && value && value !== 'false' && value !== 'all')
              .map(([key, value], index) => (
                <button
                  key={`${key}:${value}:${index}`}
                  type="button"
                  className="filter-chip"
                  onClick={() => {
                    setParams(previous => {
                      const next = new URLSearchParams(previous)
                      const remaining = next.getAll(key).filter(item => item !== value)
                      next.delete(key)
                      remaining.forEach(item => next.append(key, item))
                      next.delete('page')
                      next.delete('cursor')
                      return next
                    })
                  }}
                >
                  {chipLabel(key, value)}
                  <span aria-hidden="true">&times;</span>
                  <span className="sr-only">{t('catalogue.removeFilter')}</span>
                </button>
              ))}
          </div>
          <button type="button" className="reset-button" onClick={() => setParams(mode !== 'all' ? { mode } : {})}>
            {t('catalogue.reset')}
          </button>
        </div>
      )}

      {!hasFilters && <FeaturedRail key={`${type}:${mode}`} type={type} mode={mode} />}

      <section className="home-section browse-all-section">
        <div className="section-heading">
          <h2>{t(type === 'anime' ? 'browse.allAnime' : 'browse.allManga')}</h2>
        </div>
        <InfinitePages
          key={JSON.stringify([userId, ready, type, requestParams.toString()])}
          initial={{ page: Math.max(1, Number(params.get('page')) || 1), cursor: params.get('cursor') ?? '' }}
        >
          {(position, controls) => (
            <AllMediaBatch
              type={type}
              params={requestParams}
              position={position}
              controls={controls}
              reset={() => setParams(mode !== 'all' ? { mode } : {})}
            />
          )}
        </InfinitePages>
      </section>
    </div>
  )
}
