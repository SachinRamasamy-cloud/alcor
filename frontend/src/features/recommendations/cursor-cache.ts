import type {QueryClient} from '@tanstack/react-query'
import type {FeedCursor} from './feed'

export type Continuation = {context: string; cursor: FeedCursor}
export const MAX_CURSORS_PER_OWNER = 32
export function storeContinuation(queries: QueryClient, scope: readonly (string | null)[], token: string, continuation: Continuation) {
  const prefix = [...scope, 'recommendation-cursors']
  const existing = queries.getQueryCache().findAll({queryKey: prefix})
    .sort((a, b) => a.state.dataUpdatedAt - b.state.dataUpdatedAt)
  for (const query of existing.slice(0, Math.max(0, existing.length - MAX_CURSORS_PER_OWNER + 1))) {
    queries.removeQueries({queryKey: query.queryKey, exact: true})
  }
  queries.setQueryData<Continuation>([...prefix, token], continuation)
}
