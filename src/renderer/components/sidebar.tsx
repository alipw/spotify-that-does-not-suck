import { useQuery } from '@tanstack/react-query'
import { Heart, House, LogOut, type LucideIcon, Search, Shuffle } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { call } from '../lib/bridge'
import { queries } from '../lib/queries'
import { href, navigate, type Route } from '../lib/router'
import { Cover, IconButton, Note } from './ui'

const PAGES: { route: Route; label: string; icon: LucideIcon }[] = [
  { route: { page: 'home' }, label: 'Home', icon: House },
  { route: { page: 'liked' }, label: 'Liked songs', icon: Heart },
  { route: { page: 'mix' }, label: 'Mix my taste', icon: Shuffle },
]

export function Sidebar({ route }: { route: Route }) {
  const playlists = useQuery(queries.playlists)
  const here = href(route)
  const link = (to: string) =>
    `flex items-center gap-3 rounded-md px-2.5 ${to === here ? 'bg-raised font-medium' : 'text-muted hover:text-fg'}`

  return (
    <nav className="flex w-60 shrink-0 flex-col bg-panel pt-4">
      <div className="px-3">
        <SearchBox query={route.page === 'search' ? route.query : ''} />
        {PAGES.map(({ route, label, icon: Icon }) => (
          <a key={label} href={href(route)} className={`h-9 ${link(href(route))}`}>
            <Icon size={16} />
            {label}
          </a>
        ))}
      </div>
      <div className="mt-4 min-h-0 flex-1 overflow-y-auto border-t border-line px-3 py-3">
        {playlists.error && !playlists.data && <Note>{playlists.error.message}</Note>}
        {playlists.data?.map((playlist) => {
          const to = href({ page: 'playlist', id: playlist.id })
          return (
            <a key={playlist.id} href={to} className={`h-11 ${link(to)}`}>
              <Cover cover={playlist.cover} className="size-8 rounded" />
              <span className="truncate">{playlist.name}</span>
            </a>
          )
        })}
      </div>
      <div className="border-t border-line p-2">
        <IconButton
          label="Sign out"
          onClick={() => {
            if (confirm('Sign out? You will need your Soloist key again to play on this computer.')) void call('auth.signOut')
          }}
        >
          <LogOut size={16} />
        </IconButton>
      </div>
    </nav>
  )
}

function SearchBox({ query }: { query: string }) {
  const [text, setText] = useState(query)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  // Follow back and forward, but never type over the person.
  useEffect(() => {
    if (document.activeElement?.id !== 'search') setText(query)
  }, [query])

  const search = (value: string) => {
    setText(value)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => {
      // One history entry per search, not one per letter.
      if (value.trim()) navigate({ page: 'search', query: value.trim() }, location.hash.startsWith('#/search'))
    }, 250)
  }

  return (
    <div className="relative mb-3">
      <Search size={16} className="pointer-events-none absolute top-2.5 left-2.5 text-muted" />
      <input
        id="search"
        type="search"
        aria-label="Search Spotify"
        placeholder="Search"
        value={text}
        onChange={(event) => search(event.target.value)}
        onFocus={(event) => event.target.select()}
        className="no-drag h-9 w-full rounded-md bg-raised pr-2 pl-9 placeholder:text-muted"
      />
    </div>
  )
}
