import { dehydrate, hydrate, infiniteQueryOptions, QueryClient, queryOptions } from '@tanstack/react-query'
import type { Track } from '@shared/types'
import { type CommandError, call } from './bridge'

const MINUTE = 60_000

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 5 * MINUTE,
      gcTime: 60 * MINUTE,
      // The main process already waits and retries where that helps.
      retry: false,
      refetchOnWindowFocus: false,
      networkMode: 'always',
    },
  },
})

const playlists = queryOptions({ queryKey: ['playlists'], queryFn: () => call('library.playlists') })

const liked = infiniteQueryOptions({
  queryKey: ['liked'],
  queryFn: ({ pageParam }) => call('library.liked', pageParam),
  initialPageParam: 0,
  getNextPageParam: (page) => page.next,
})

export const queries = {
  playlists,
  liked,
  recent: queryOptions({ queryKey: ['recent'], queryFn: () => call('library.recent'), staleTime: MINUTE }),
  top: queryOptions({ queryKey: ['top'], queryFn: () => call('library.topTracks', 'short_term'), staleTime: 60 * MINUTE }),
  saved: (uri: string) => queryOptions({ queryKey: ['saved', uri], queryFn: () => call('library.contains', uri) }),
  playlist: (id: string) =>
    queryOptions({
      queryKey: ['playlist', id],
      queryFn: () => call('catalog.playlist', id),
      placeholderData: () => queryClient.getQueryData(playlists.queryKey)?.find((p) => p.id === id),
    }),
  playlistTracks: (id: string) =>
    infiniteQueryOptions({
      queryKey: ['playlist-tracks', id],
      queryFn: ({ pageParam }) => call('catalog.playlistTracks', id, pageParam),
      initialPageParam: 0,
      getNextPageParam: (page) => page.next,
    }),
  album: (id: string) => queryOptions({ queryKey: ['album', id], queryFn: () => call('catalog.album', id) }),
  artist: (id: string) => queryOptions({ queryKey: ['artist', id], queryFn: () => call('catalog.artist', id) }),
  search: (query: string) =>
    queryOptions({ queryKey: ['search', query], queryFn: () => call('catalog.search', query), enabled: query !== '' }),
  lyrics: (track: Track) =>
    queryOptions({ queryKey: ['lyrics', track.uri], queryFn: () => call('lyrics.get', track), staleTime: Infinity }),
  /** Out of date as soon as it is not shown. */
  queue: queryOptions({ queryKey: ['queue'], queryFn: () => call('playback.queue'), staleTime: 0, gcTime: 0 }),
  /** What "Mix my taste" draws from. */
  mixSources: queryOptions({
    queryKey: ['mix-sources'],
    staleTime: 60 * MINUTE,
    queryFn: async () => {
      const { pages } = await queryClient.fetchInfiniteQuery({ ...liked, pages: 200 })
      return Promise.all([
        call('library.topTracks', 'short_term'),
        call('library.topTracks', 'medium_term'),
        call('library.topTracks', 'long_term'),
        pages.flatMap((page) => page.items),
        call('library.recent'),
      ])
    },
  }),
}

/** What the first screen shows, kept so the next start has it before Spotify answers. */
const KEPT = new Set(['playlists', 'recent', 'top'])
const CACHE = 'queries'

export function restoreQueries() {
  try {
    hydrate(queryClient, JSON.parse(localStorage.getItem(CACHE) ?? 'null'))
  } catch {
    localStorage.removeItem(CACHE)
  }
  window.addEventListener('pagehide', () => {
    const state = dehydrate(queryClient, {
      shouldDehydrateQuery: ({ queryKey, state }) => state.status === 'success' && KEPT.has(String(queryKey[0])),
    })
    if (state.queries.length) localStorage.setItem(CACHE, JSON.stringify(state))
  })
}

/** On sign-out, so the next account does not see this one's library. */
export function forgetQueries() {
  queryClient.clear()
  localStorage.removeItem(CACHE)
}

export const statusOf = (error: Error | null) => (error as CommandError | null)?.status ?? 0
