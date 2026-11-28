import {QueryClient} from '@tanstack/react-query'
import {ApiError} from './client'

export function createAppQueryClient() {
  const client = new QueryClient({defaultOptions: {
    queries: {refetchOnWindowFocus: false, gcTime: 300000,
      retry: (count, error) => count < 1 && (!(error instanceof ApiError) || error.status >= 500)},
    mutations: {networkMode: 'always', retry: false},
  }})
  client.setQueryDefaults(['private'], {gcTime: 120000, refetchOnWindowFocus: true, refetchOnReconnect: true})
  client.setQueryDefaults(['public', 'guest'], {gcTime: 120000})
  return client
}
