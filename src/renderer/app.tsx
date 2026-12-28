import { useCallback, useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { CoverView } from './components/cover-view'
import { PlayerBar } from './components/player-bar'
import { ScrollContext } from './components/scroll'
import { Sidebar } from './components/sidebar'
import { SignIn } from './components/sign-in'
import { call } from './lib/bridge'
import { toggle, transport } from './lib/controls'
import { forgetQueries } from './lib/queries'
import { type Route, useRoute } from './lib/router'
import { auth, playback, toast } from './lib/state'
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

  return (
    <>
      {/* The top edge moves the window. Controls that reach into it need `no-drag`. */}
      <div className="drag pointer-events-none fixed inset-x-0 top-0 h-(--title-bar)" />
      {status && (status.state === 'signed-in' ? <Shell /> : <SignIn status={status} />)}
    </>
  )
}

function Shell() {
  const route = useRoute()
  // State, not a ref: pages measure against this element, so they wait for it.
  const [scroll, setScroll] = useState<HTMLElement | null>(null)
  const message = toast.use()
  const { track } = playback.use()
  const [coverWanted, setCoverWanted] = useState(false)
  const closeCover = useCallback(() => setCoverWanted(false), [])
  const coverOpen = coverWanted && track !== null
  const page = 'id' in route ? `${route.page}/${route.id}` : route.page

  useShortcuts(closeCover)
  useEffect(() => {
    scroll?.scrollTo(0, 0)
  }, [page, scroll])
  useEffect(closeCover, [route, closeCover])
  useEffect(() => {
    if (!coverOpen) return
    void call('app.coverOpen', true)
    return () => void call('app.coverOpen', false)
  }, [coverOpen])

  return (
    <div
      // The cover view is dark in either theme, and the player bar follows it.
      className={`flex h-full flex-col text-fg ${coverOpen ? 'scheme-dark' : ''}`}
      onClick={(event) => {
        // A link to the page already underneath changes no route, but should still show it.
        if ((event.target as Element).closest('a')) closeCover()
      }}
    >
      <div className="relative min-h-0 flex-1">
        <div inert={coverOpen} className="flex h-full">
          <Sidebar route={route} />
          {/* Pages scroll below the window buttons, not under them. */}
          <main ref={setScroll} className="mt-(--title-bar) min-w-0 flex-1 overflow-y-auto px-8 pt-2 pb-10">
            {scroll && (
              <ScrollContext value={scroll}>
                <CurrentPage key={page} route={route} />
              </ScrollContext>
            )}
          </main>
        </div>
        {coverOpen && <CoverView track={track} onClose={closeCover} />}
      </div>
      <PlayerBar coverOpen={coverOpen} onToggleCover={() => setCoverWanted(!coverOpen)} />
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

function useShortcuts(closeCover: () => void) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const command = event.ctrlKey || event.metaKey
      if (command && (event.key === 'k' || event.key === 'f')) {
        event.preventDefault()
        // Search is under the cover view, and cannot take focus until that is gone.
        flushSync(closeCover)
        document.getElementById('search')?.focus()
        return
      }
      // Leave keys alone while typing and in dialogs. Not on buttons, links or
      // sliders: they keep focus after a click, and Space should still play or
      // pause then. Enter presses a focused button.
      if ((event.target as Element).closest('input:not([type=range]), dialog')) return
      if (event.key === ' ') {
        // Holding the key down is one press.
        if (!event.repeat) void toggle()
      } else if (command && event.key === 'ArrowRight') void transport({ type: 'next' })
      else if (command && event.key === 'ArrowLeft') void transport({ type: 'previous' })
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [closeCover])
}
