const {test, beforeEach, afterEach} = require('node:test')
const assert = require('node:assert/strict')
const path = require('node:path')
const root = path.resolve(__dirname, '../src')
global.window = new EventTarget()
const client = require(path.join(root, 'shared/api/client.ts'))
const candidates = require(path.join(root, 'features/recommendations/candidate-state.ts'))
const {loadFeed} = require(path.join(root, 'features/recommendations/feed.ts'))
const {personalPage} = require(path.join(root, 'features/catalogue/personal-page.ts'))
const exposure = require(path.join(root, 'features/recommendations/exposure-client.ts'))
const savedFetch = global.fetch
const media = (id, type = 'anime') => ({id: `anilist-${id}`, media_type: type, source_ids: {anilist: String(id)}, title: `Title ${id}`, genres: []})
const windowOf = (ids, more = false) => ({items: ids.map(id => ({media: media(id), origins: [], ratings: {}})), hasMore: more})
function response(refs, version = 7, excluded = new Set()) {
  return {preferences_version: version, include_planned: true, items: refs.map(ref => ({
    ...ref, source_key: `anilist:${ref.media_type}:${ref.external_id}`, canonical_id: null, resolution: 'unrecorded',
    personal_history: 'unrecorded', library_status: null, ever_completed: null, library_version: null,
    removed: false, dismissed: excluded.has(ref.external_id), feedback_version: 0, feedback_updated_at: null, feedback_context: null,
    include: !excluded.has(ref.external_id), reasons: excluded.has(ref.external_id) ? ['RECOMMENDATION_DISMISSED'] : [],
  }))}
}
beforeEach(() => {
  client.setBackendReady(true)
  client.setTokenProvider(async () => ({token: 'fixture-token-not-a-secret', userId: 'owner-A'}))
  global.__ALCOR_TEST_ENV__.VITE_CANDIDATE_STATE_ENABLED = 'true'
  global.fetch = async () => {throw new Error('Unexpected network access')}
})
afterEach(() => {global.fetch = savedFetch; exposure.clearExposureQueue()})

test('candidate transport batches 205 references into 100/100/5 without writes', async () => {
  const batches = []
  global.fetch = async (url, options) => {
    assert.equal(url, '/api/v1/me/candidate-state')
    assert.equal(options.headers.get('Authorization'), 'Bearer fixture-token-not-a-secret')
    const body = JSON.parse(options.body); batches.push(body.candidates.length)
    assert.equal(body.mode, 'new_to_me'); assert.equal(body.recommendation_context, 'favorites')
    assert.equal(Object.hasOwn(body, 'user_id'), false)
    return Response.json(response(body.candidates))
  }
  const result = await candidates.readCandidateState(Array.from({length: 205}, (_, i) => media(i + 1)), 'new_to_me', 'owner-A', undefined, true, 'favorites')
  assert.deepEqual(batches, [100, 100, 5]); assert.equal(result.items.length, 205)
})

test('conflicting preference snapshots across chunks abort the composite read', async () => {
  let version = 0
  global.fetch = async (_url, options) => Response.json(response(JSON.parse(options.body).candidates, ++version))
  await assert.rejects(candidates.readCandidateState(Array.from({length: 101}, (_, i) => media(i + 1)), 'new_to_me', 'owner-A'), {code: 'RECOMMENDATION_CONTEXT_CHANGED'})
})

test('unknown, completed and dismissed API states are validated without false history', () => {
  const refs = candidates.candidateReferences([media(1)])
  const payload = response(refs)
  assert.equal(candidates.validateCandidateState(payload, refs).items[0].ever_completed, null)
  Object.assign(payload.items[0], {canonical_id: '00000000-0000-0000-0000-000000000001', resolution: 'known', personal_history: 'recorded', library_status: 'in_progress', ever_completed: true, library_version: 2, include: false, reasons: ['EVER_COMPLETED']})
  assert.equal(candidates.validateCandidateState(payload, refs).items[0].include, false)
})

for (const mutation of [
  x => {x.items = []}, x => {x.preferences_version = -1}, x => {x.items[0].source_key = 'anilist:manga:1'},
  x => {x.items[0].include = 'yes'}, x => {x.items[0].reasons = ['fake']}, x => {x.items[0].ever_completed = false},
  x => {x.items[0].library_version = 1}, x => {x.items[0].removed = true}, x => {x.items[0].canonical_id = 'not-a-uuid'},
  x => {x.items[0].feedback_context = 'bad'}, x => {x.items[0].external_id = null},
]) test(`malformed personal state fails closed: ${mutation.toString()}`, () => {
  const refs = candidates.candidateReferences([media(1)]), payload = response(refs)
  mutation(payload)
  assert.throws(() => candidates.validateCandidateState(payload, refs), {code: 'CANDIDATE_STATE_UNAVAILABLE'})
})

test('typed candidate references do not collapse anime and manga', () => {
  assert.equal(candidates.candidateReferences([media(1), media(1, 'manga'), media(1)]).length, 2)
  assert.throws(() => candidates.candidateReferences([{...media(1), source_ids: {anilist: '1', mal: '2'}}, {...media(1), source_ids: {anilist: '1', mal: '3'}}]), {code: 'IDENTITY_CONFLICT'})
})

test('empty state and empty source window issue no personal request', async () => {
  assert.equal((await candidates.readCandidateState([], 'new_to_me', 'owner-A')).items.length, 0)
  const result = await loadFeed({source: async () => windowOf([]), filters: new URLSearchParams(), mode: 'new_to_me', owner: 'owner-A', signal: new AbortController().signal, recommendation: true})
  assert.deepEqual(result.items, []); assert.equal(result.hasMore, false)
})

test('read failure never relaxes exclusions or uses legacy fallback', async () => {
  let calls = 0
  global.fetch = async (url) => {calls++; assert.equal(url, '/api/v1/me/candidate-state'); return Response.json({error: {code: 'BACKEND_WAKING'}}, {status: 503})}
  await assert.rejects(loadFeed({source: async () => windowOf([1, 2]), filters: new URLSearchParams(), mode: 'new_to_me', owner: 'owner-A', signal: new AbortController().signal}), {code: 'BACKEND_WAKING'})
  assert.equal(calls, 1)
})

test('actual asynchronous feed preserves unread offset and rechecks current history', async () => {
  let sourceCalls = 0, stateCalls = 0
  const ids = Array.from({length: 50}, (_, i) => i + 1)
  const options = {source: async () => {sourceCalls++; return windowOf(ids)}, filters: new URLSearchParams(), mode: 'new_to_me', owner: 'owner-A', signal: new AbortController().signal,
    readState: async items => {stateCalls++; return response(candidates.candidateReferences(items), 7, new Set(stateCalls > 1 ? ['25'] : []))}}
  const first = await loadFeed(options)
  assert.deepEqual(first.items.map(i => i.media.source_ids.anilist), ids.slice(0, 24).map(String))
  const second = await loadFeed({...options, cursor: first.next})
  assert.deepEqual(second.items.map(i => i.media.source_ids.anilist), ids.slice(25, 49).map(String))
  assert.equal(sourceCalls, 1); assert.equal(stateCalls, 2)
})

test('all-filtered provider windows stop at the three-window budget with continuation', async () => {
  const pages = []
  const result = await loadFeed({source: async page => {pages.push(page); return windowOf([page], true)}, filters: new URLSearchParams(), mode: 'new_to_me', owner: 'owner-A', signal: new AbortController().signal,
    readState: async items => response(candidates.candidateReferences(items), 7, new Set(items.map(i => i.source_ids.anilist)))})
  assert.deepEqual(pages, [1, 2, 3]); assert.equal(result.next.page, 4); assert.equal(result.limited, true); assert.deepEqual(result.items, [])
})

test('malformed source window produces a controlled source error before state lookup', async () => {
  await assert.rejects(loadFeed({source: async () => ({hasMore: false}), filters: new URLSearchParams(), mode: 'new_to_me', owner: 'owner-A', signal: new AbortController().signal}), {code: 'UPSTREAM_UNAVAILABLE'})
})

test('explicit rollout rollback sends same-number anime/manga to separate legacy batches', async () => {
  global.__ALCOR_TEST_ENV__.VITE_CANDIDATE_STATE_ENABLED = 'false'
  const batches = []
  global.fetch = async (url, options) => {assert.equal(url, '/api/v1/me/discovery-exclusions'); const body = JSON.parse(options.body); batches.push(body.candidates); return Response.json(body.candidates[0].media_type === 'anime' ? [1] : [])}
  const {exclusions} = require(path.join(root, 'features/catalogue/personal-page.ts'))
  assert.deepEqual(await exclusions([media(1), media(1, 'manga')], 'new_to_me', 'owner-A'), ['anilist:anime:1'])
  assert.equal(batches.length, 2)
})

test('existing personal-page adapter consumes typed exclusions correctly', async () => {
  const result = await personalPage('/anime', new URLSearchParams('mode=new_to_me'), 'owner-A', undefined,
    async () => ({data: [media(1), media(1, 'manga')], has_more: false}), async () => ['anilist:anime:1'])
  assert.deepEqual(result.data.map(m => m.media_type), ['manga'])
})

test('account changes during request reject late successful state', async () => {
  global.fetch = async () => {client.setTokenProvider(async () => ({token: 'other-fixture', userId: 'owner-B'})); return Response.json({items: []})}
  await assert.rejects(client.api('/me/candidate-state', {accountId: 'owner-A'}), {code: 'UNAUTHORIZED'})
})

test('account changes during response JSON parsing reject late errors too', async () => {
  global.fetch = async () => ({ok: false, status: 409, headers: new Headers(), json: async () => {client.setTokenProvider(async () => ({token: 'other-fixture', userId: 'owner-B'})); return {error: {code: 'CONFLICT'}}}})
  await assert.rejects(client.api('/me/candidate-state', {accountId: 'owner-A'}), {code: 'UNAUTHORIZED'})
})

const event = id => ({event_id: crypto.randomUUID(), namespace: 'anilist', media_type: 'anime', external_id: String(id), kind: 'favorites', context_hash: 'a'.repeat(64), observed_at: '2026-11-27T12:00:00Z'})
test('exposure queue sends only actual queued observations once per title/context/day', async () => {
  const batches = []
  global.fetch = async (url, options) => {assert.equal(url, '/api/v1/me/recommendation-exposures'); batches.push(JSON.parse(options.body).events); return Response.json({accepted: 1, unchanged: 0})}
  exposure.queueExposure('owner-A', event(1)); exposure.queueExposure('owner-A', event(1))
  await exposure.flushExposureQueue('owner-A')
  assert.equal(batches.length, 1); assert.equal(batches[0].length, 1)
})

test('exposure queue batches at 100 and drops pending work on account switch', async () => {
  const batches = []
  global.fetch = async (_url, options) => {batches.push(JSON.parse(options.body).events.length); return Response.json({accepted: 100, unchanged: 0})}
  for (let i = 1; i <= 101; i++) exposure.queueExposure('owner-A', event(i))
  await new Promise(resolve => setImmediate(resolve))
  window.dispatchEvent(new Event('alcor:account-changed'))
  await exposure.flushExposureQueue('owner-A')
  assert.deepEqual(batches, [100])
})
