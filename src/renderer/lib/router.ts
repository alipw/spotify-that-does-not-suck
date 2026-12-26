import { useMemo, useSyncExternalStore } from 'react'

/** Pages live in the URL hash, so back and forward (and mouse buttons) just work. */
export type Route =
  | { page: 'home' | 'liked' | 'mix' }
  | { page: 'playlist' | 'album' | 'artist'; id: string }
  | { page: 'search'; query: string }

export function href(route: Route): string {
  if ('id' in route) return `#/${route.page}/${encodeURIComponent(route.id)}`
  if (route.page === 'search') return `#/search/${encodeURIComponent(route.query)}`
  return `#/${route.page}`
}

function parse(hash: string): Route {
  const [page, value = ''] = hash.replace(/^#\//, '').split('/')
  if (page === 'liked' || page === 'mix') return { page }
  if (page === 'playlist' || page === 'album' || page === 'artist') return { page, id: decodeURIComponent(value) }
  if (page === 'search') return { page, query: decodeURIComponent(value) }
  return { page: 'home' }
}

export function navigate(route: Route, replace = false) {
  if (replace) location.replace(href(route))
  else location.hash = href(route)
}

const subscribe = (listener: () => void) => {
  window.addEventListener('hashchange', listener)
  return () => window.removeEventListener('hashchange', listener)
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash)
  return useMemo(() => parse(hash), [hash])
}
