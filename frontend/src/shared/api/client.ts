import type { components } from './schema'
import { t, type MessageKey } from '../content'

export type Media = components['schemas']['Media'] & {
  providerLinks?:import('./provider-links').ProviderLink[]
  trailer?: {site:string;id:string}|null
  next_airing_at?:string|null
  next_airing_episode?:number|null
  start_date?:string|null
  duration?:number|null
  country?:string|null
  adaptation?:string|null
}
export type CataloguePage = components['schemas']['CataloguePage']
export type HomeResponse = components['schemas']['HomeResponse']
export type EpisodePage = components['schemas']['EpisodePage']
const base = import.meta.env.VITE_API_BASE_URL ?? ''
let backendReady = true
export function setBackendReady(value: boolean) { backendReady = value }
let tokenProvider: () => Promise<{ token: string; userId: string } | null> = async () => null
export function setTokenProvider(provider: typeof tokenProvider) { tokenProvider = provider }

const errorKeys: Record<string, MessageKey> = {
  ADAPTIVE_DISABLED: 'adaptive.unavailable', ADAPTIVE_UNAVAILABLE: 'adaptive.unavailable', ADAPTIVE_CONTEXT_CHANGED: 'adaptive.changed',
  IDENTITY_CONFLICT: 'errors.identity', CANDIDATE_STATE_UNAVAILABLE: 'discovery.filterUnavailable', PERSONAL_STATE_UNAVAILABLE: 'discovery.filterUnavailable',
  NOT_FOUND: 'errors.notFound', INVALID_REQUEST: 'errors.invalid', INVALID_CURSOR: 'errors.invalid',
  UPSTREAM_UNAVAILABLE: 'errors.unavailable', CONFLICT: 'errors.conflict',
  RATE_LIMITED: 'errors.rateLimit', UNAUTHORIZED: 'errors.auth', AUTH_UNAVAILABLE: 'auth.unconfigured',
  UNSUPPORTED_FILTER: 'discovery.unsupportedFilter',
  FAVORITE_LIMIT: 'favorites.limit',
  COMPLETION_UNAVAILABLE: 'tracking.completionUnavailable',
  COMPLETION_REQUIRES_SESSION: 'tracking.completionRequiresSession',
  RECOMMENDATIONS_UNAVAILABLE: 'recommendations.unavailable',
  RECOMMENDATION_CONTEXT_CHANGED: 'recommendations.contextChanged',
  LIBRARY_QUERY_UNAVAILABLE: 'library.queryUnavailable',
  BACKEND_WAKING: 'backend.actionUnavailable', PROVIDER_NOT_CONFIGURED: 'catalogue.providerPending',
  PROVIDER_UNAVAILABLE: 'playback.providerUnavailable',
}
export class ApiError extends Error {
  constructor(public status: number, public code: string, public requestId?: string, public retryAfterSeconds?: number) {
    super(t(errorKeys[code] ?? 'errors.generic'))
  }
}

export async function api<T>(path: string, options: RequestInit & { accountId?: string; onHeaders?:(headers:Headers)=>void } = {}): Promise<T> {
  if (path.startsWith('/me') && !backendReady) throw new ApiError(503, 'BACKEND_WAKING')
  const { accountId, onHeaders, ...requestOptions } = options
  // Let synchronous route cleanup cancel obsolete work before fetch starts.
  const session = await (path.startsWith('/playback/') && !accountId ? null : tokenProvider())
  options.signal?.throwIfAborted()
  if (accountId && session?.userId !== accountId) throw new ApiError(401, 'UNAUTHORIZED')
  const headers = new Headers(options.headers)
  if (options.body) headers.set('Content-Type', 'application/json')
  if (session) headers.set('Authorization', `Bearer ${session.token}`)
  let response: Response
  try {
    const playback = path.startsWith('/playback/')
    const limit = playback && path.includes('/episodes') ? 22000 :
      path.startsWith('/playback/resolve') ? 31000 : 15000
    const signal = options.signal && playback
      ? AbortSignal.any([options.signal, AbortSignal.timeout(limit)])
      : options.signal ?? AbortSignal.timeout(limit)
    response = await fetch(`${base}/api/v1${path}`, { ...requestOptions, headers, signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    if (path.startsWith('/me')) window.dispatchEvent(new Event('alcor:backend-unavailable'))
    throw new Error(t('errors.network'), { cause: error })
  }
  options.signal?.throwIfAborted()
  if (accountId && (await tokenProvider())?.userId !== accountId) throw new ApiError(401, 'UNAUTHORIZED')
  if (!response.ok) {
    if (path.startsWith('/me') && [502, 504].includes(response.status)) window.dispatchEvent(new Event('alcor:backend-unavailable'))
    const body = await response.json().catch(() => ({}))
    options.signal?.throwIfAborted()
    if (accountId && (await tokenProvider())?.userId !== accountId) throw new ApiError(401, 'UNAUTHORIZED')
    if (path.startsWith('/me') && ['BACKEND_WAKING','LIMITER_UNAVAILABLE'].includes(body.error?.code)) window.dispatchEvent(new Event('alcor:backend-unavailable'))
    const retry=response.headers.get('Retry-After')
    const seconds=retry&&/^\d+$/.test(retry)?Number(retry):retry?Math.max(0,Math.ceil((Date.parse(retry)-Date.now())/1000)):undefined
    throw new ApiError(response.status, body.error?.code ?? 'UNKNOWN', body.error?.request_id,seconds!==undefined&&Number.isFinite(seconds)?seconds:undefined)
  }
  const result = response.status === 204 ? undefined as T : await response.json().catch(()=>{
    if(path.startsWith('/me'))window.dispatchEvent(new Event('alcor:backend-unavailable'))
    throw new ApiError(503,'UPSTREAM_UNAVAILABLE')
  })
  options.signal?.throwIfAborted()
  if (accountId && (await tokenProvider())?.userId !== accountId) throw new ApiError(401, 'UNAUTHORIZED')
  onHeaders?.(response.headers)
  return result as T
}
