import { useEffect, useState } from 'react'
import { PlayerBar } from './components/player-bar'
import { ScrollContext } from './components/scroll'
import { Sidebar } from './components/sidebar'
import { SignIn } from './components/sign-in'
import { toggle, transport } from './lib/controls'
import { forgetQueries } from './lib/queries'
import { type Route, useRoute } from './lib/router'
import { auth, toast } from './lib/state'
import { AlbumPage } from './pages/album'
import { ArtistPage } from './pages/artist'
import { HomePage } from './pages/home'
import { LikedPage } from './pages/liked'
import { MixPage } from './pages/mix'
import { PlaylistPage } from './pages/playlist'
import { SearchPage } from './pages/search'

export function App() {
  const status = auth.use()
  const signedOut = status?.state === 'signed-out'
  useEffect(() => {
    if (signedOut) forgetQueries()
  }, [signedOut])

  if (!status) return null
  return status.state === 'signed-in' ? <Shell /> : <SignIn status={status} />
}

function Shell() {
  const route = useRoute()
  // State, not a ref: pages measure against this element, so they wait for it.
  const [scroll, setScroll] = useState<HTMLElement | null>(null)
  const message = toast.use()
  const page = 'id' in route ? `${route.page}/${route.id}` : route.page

  useShortcuts()
  useEffect(() => {
    scroll?.scrollTo(0, 0)
  }, [page, scroll])

  return (
    <div className="flex h-full flex-col">
      <div className="flex min-h-0 flex-1">
        <Sidebar route={route} />
        <main ref={setScroll} className="min-w-0 flex-1 overflow-y-auto px-8 pt-8 pb-10">
          {scroll && (
            <ScrollContext value={scroll}>
              <CurrentPage key={page} route={route} />
            </ScrollContext>
          )}
        </main>
      </div>
      <PlayerBar />
      <div role="status" className="pointer-events-none fixed inset-x-0 bottom-28 flex justify-center px-6">
        {message && <p className="rounded-lg bg-fg px-4 py-2.5 text-bg shadow-lg">{message}</p>}
      </div>
    </div>
  )
}

function CurrentPage({ route }: { route: Route }) {
  switch (route.page) {
    case 'home':
      return <HomePage />
    case 'liked':
      return <LikedPage />
    case 'mix':
      return <MixPage />
    case 'playlist':
      return <PlaylistPage id={route.id} />
    case 'album':
      return <AlbumPage id={route.id} />
    case 'artist':
      return <ArtistPage id={route.id} />
    case 'search':
      return <SearchPage query={route.query} />
  }
}

function useShortcuts() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey
      if (command && (event.key === 'k' || event.key === 'f')) {
        event.preventDefault()
        document.getElementById('search')?.focus()
        return
      }
      // Leave keys alone where they already mean something.
      if ((event.target as Element).closest('input, button, a, dialog')) return
      if (event.key === ' ') void toggle()
      else if (command && event.key === 'ArrowRight') void transport({ type: 'next' })
      else if (command && event.key === 'ArrowLeft') void transport({ type: 'previous' })
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [])
}
