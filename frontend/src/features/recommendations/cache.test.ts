/** Real TanStack Query tests. Require the repository's pinned npm installation. */
import {afterEach, describe, expect, it} from 'vitest'
import {createAppQueryClient} from '../../shared/api/query-client'
import type {Media} from '../../shared/api/client'
import type {components} from '../../shared/api/schema'
import {publishLibraryEntry} from '../library/cache'
import {ALGORITHM_VERSION} from '../../core/recommendations/contracts'
import {storeContinuation} from './cursor-cache'
import {publishRecommendationFeedback} from './feedback'

const clients: ReturnType<typeof createAppQueryClient>[] = []
const client = () => {const value = createAppQueryClient(); clients.push(value); return value}
afterEach(() => {clients.splice(0).forEach(value => value.clear())})
const media: Media = {id: '00000000-0000-0000-0000-000000000001', media_type: 'anime', external_id: '1',
  source_ids: {anilist: '1'}, title: 'Fixture', genres: [], themes: [], studios: [], aliases: [],
  source: {name: 'Test fixture', url: 'https://example.test/', retrieved_at: '2026-11-27T00:00:00Z', is_fixture: true}}
const entry: components['schemas']['LibraryEntry'] = {media, status: 'completed', ever_completed: true,
  version: 2, allowed_statuses: [], completed_at: null, deleted_at: null, created_at: '2026-11-27T00:00:00Z',
  updated_at: '2026-11-27T00:00:00Z', favorite: false, notes: null, priority: 'normal', rating: null, reason: null}

describe('owned recommendation cache', () => {
  it('caps one account cursor window without evicting another account', () => {
    const queries = client(), value = {context: 'fixture', cursor: {algorithm: ALGORITHM_VERSION, page: 1, offset: 0, seen: []}}
    storeContinuation(queries, ['private', 'B'], 'keep', value)
    for (let i = 0; i < 40; i++) storeContinuation(queries, ['private', 'A'], String(i), value)
    expect(queries.getQueryCache().findAll({queryKey: ['private', 'A', 'recommendation-cursors']})).toHaveLength(32)
    expect(queries.getQueryData(['private', 'B', 'recommendation-cursors', 'keep'])).toEqual(value)
  })
  it('publishes a confirmed completion only to its account and keeps public candidates intact', () => {
    const queries = client(), feed = {items: [{media, origins: [], ratings: {}}], hasMore: false, next: null, limited: false}
    const a = ['private', 'A', 'recommendations', 'favorites', {mode: 'new_to_me'}]
    const b = ['private', 'B', 'recommendations', 'favorites', {mode: 'new_to_me'}]
    const all = ['private', 'A', 'recommendations', 'favorites', {mode: 'all'}]
    const publicKey = ['public', 'anilist', 'recommendation-edge', 'anime', 1, 1]
    for (const key of [a, b, all, publicKey]) queries.setQueryData(key, feed)
    expect(publishLibraryEntry(queries, 'A', entry)).toBe(true)
    expect(queries.getQueryData<typeof feed>(a)?.items).toHaveLength(0)
    for (const key of [b, all, publicKey]) expect(queries.getQueryData<typeof feed>(key)?.items).toHaveLength(1)
  })
  it('rejects an older confirmed status instead of overwriting newer state', () => {
    const queries = client()
    queries.setQueryData(['private', 'A', 'media-status', 'anime', media.id], {...entry, version: 3})
    expect(publishLibraryEntry(queries, 'A', entry)).toBe(false)
  })
  it('removes confirmed completions from every owned infinite page while preserving cursors and other scopes',()=>{
    const queries=client(),page={items:[{media,origins:[],ratings:{}}],hasMore:false,next:null,limited:false}
    const feed={pages:[page,page],pageParams:[null,{page:2}]}
    const own=['private','A','recommendations','similar',{mode:'new_to_me'},'infinite','']
    const other=['private','B','recommendations','similar',{mode:'new_to_me'},'infinite','']
    const all=['private','A','recommendations','similar',{mode:'all'},'infinite','']
    const publicKey=['public','anilist','recommendation-edge','anime',1,1]
    for(const key of [own,other,all,publicKey])queries.setQueryData(key,feed)
    expect(publishLibraryEntry(queries,'A',entry)).toBe(true)
    expect(queries.getQueryData<typeof feed>(own)).toEqual({...feed,pages:[{...page,items:[]},{...page,items:[]}]})
    for(const key of [other,all,publicKey])expect(queries.getQueryData(key)).toEqual(feed)
  })
  it('publishes a confirmed dismissal across all owned infinite pages without editing another account',()=>{
    const queries=client(),page={items:[{media,origins:[],ratings:{}}],hasMore:false,next:null,limited:false}
    const feed={pages:[page,page],pageParams:[null,{page:2}]}
    const own=['private','A','recommendations','similar',{mode:'all'},'infinite','']
    const other=['private','B','recommendations','similar',{mode:'all'},'infinite','']
    for(const key of [own,other])queries.setQueryData(key,feed)
    publishRecommendationFeedback(queries,'A',media,{media_id:media.id,dismissed:true,version:1,context:'similar',changed:true,updated_at:'2026-11-28T00:00:00Z'})
    expect(queries.getQueryData<typeof feed>(own)).toEqual({...feed,pages:[{...page,items:[]},{...page,items:[]}]})
    expect(queries.getQueryData(other)).toEqual(feed)
  })
  it('keeps private cache short-lived and private mutations non-retrying', () => {
    const queries = client()
    expect(queries.getQueryDefaults(['private', 'A']).gcTime).toBe(120000)
    expect(queries.getQueryDefaults(['private', 'A']).refetchOnWindowFocus).toBe(true)
    expect(queries.getDefaultOptions().mutations?.retry).toBe(false)
  })
})
