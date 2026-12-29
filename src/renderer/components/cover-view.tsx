import { useQuery } from '@tanstack/react-query'
import { ListMusic, Shrink } from 'lucide-react'
import { type CSSProperties, type PointerEvent, type ReactNode, useEffect, useRef, useState } from 'react'
import type { Track } from '@shared/types'
import { queries } from '../lib/queries'
import { useSongChange } from '../lib/song-change'
import { Lyrics } from './lyrics'
import { Queue } from './queue'
import { Artists } from './track-list'
import { Cover, IconButton } from './ui'

const QUEUE_HIDDEN = 'queue-hidden'

/** The playing song over the whole window: its cover, its lyrics if there are any, and what comes next. */
export function CoverView({ track, onClose }: { track: Track; onClose: () => void }) {
  const covers = useRef<HTMLDivElement>(null)
  const [queueOpen, setQueueOpen] = useState(() => localStorage.getItem(QUEUE_HIDDEN) === null)
  const { phase, shown, leaving, back, turn } = useSongChange(track, covers)
  const changing = track.uri !== shown.uri
  const song = changing ? shown : track
  const { data: lyrics, error } = useQuery(queries.lyrics(song))
  // Have the next ones ready by the time their cover is.
  useQuery(queries.lyrics(track))
  // Most songs have lyrics, so the first cover keeps their place while they load. Later ones wait in the middle.
  const beside = phase === 'still' && !changing && !error && (lyrics === undefined ? turn === 0 : lyrics !== null)
  // Oldest first. A song keeps its key when it leaves, so its cover stays the same element.
  const songs = [...(leaving ? [{ song: leaving, key: turn - 1 }] : []), { song, key: turn }]
  const sliding = phase === 'sliding'

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape belongs to a menu or dialog first.
      if (event.key === 'Escape' && !document.querySelector(':popover-open, dialog[open]')) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const toggleQueue = () => {
    if (queueOpen) localStorage.setItem(QUEUE_HIDDEN, '')
    else localStorage.removeItem(QUEUE_HIDDEN)
    setQueueOpen(!queueOpen)
  }

  return (
    <section aria-label="Now playing" className="@container-size absolute inset-0 overflow-hidden bg-bg">
      {songs.map(({ song: { cover }, key }) => (
        <div
          key={key}
          className={`absolute inset-0 bg-bg ${sliding && key === turn ? 'animate-fade-in motion-reduce:animate-none' : ''}`}
        >
          {cover && <img src={cover.small} alt="" className="size-full scale-125 object-cover blur-3xl" />}
        </div>
      ))}
      <div className="absolute inset-0 bg-black/65" />

      <div
        className={`cover-stage absolute inset-0 motion-reduce:transition-none ${queueOpen ? '@min-[60rem]:[--queue:var(--queue-card)]' : ''}`}
      >
        <div className="grid h-full place-items-center">
          <div
            ref={covers}
            className="cover-place grid items-center motion-reduce:transition-none"
            style={{ '--beside': beside ? 1 : 0, '--from': back ? -1 : 1 } as CSSProperties}
          >
            {songs.map(({ song, key }) => (
              <div
                key={key}
                inert={key !== turn}
                className={`col-start-1 row-start-1 min-w-0 motion-reduce:animate-none ${sliding ? (key === turn ? 'animate-slide-in' : 'animate-slide-out') : ''}`}
              >
                <Song track={song} />
                {error && key === turn && <p className="mt-3 text-fg/60">{error.message}</p>}
              </div>
            ))}
          </div>
        </div>
        {lyrics && !sliding && (
          <div
            key={turn}
            inert={!beside}
            className={`lyrics-place absolute inset-y-0 transition duration-300 motion-reduce:transition-none starting:translate-x-10 starting:opacity-0 ${beside ? 'delay-100' : 'translate-x-10 opacity-0'}`}
          >
            <Lyrics uri={song.uri} lyrics={lyrics} />
          </div>
        )}
      </div>

      <h2
        aria-hidden={!beside || !lyrics}
        className={`absolute top-6 left-12 text-lg font-semibold tracking-tight transition-opacity duration-300 [@media(max-height:600px)]:hidden ${beside && lyrics ? '' : 'opacity-0'}`}
      >
        Lyrics
      </h2>
      {/* A narrower window has no room for it beside the lyrics. */}
      {queueOpen && (
        <div className="pointer-events-none absolute top-12 right-3.5 bottom-3.5 hidden w-(--queue-card) *:pointer-events-auto @min-[60rem]:block">
          <Queue />
        </div>
      )}
      <div className="no-drag absolute top-0.5 right-[calc(var(--window-buttons)+4px)] flex">
        <div className="hidden @min-[60rem]:block">
          <IconButton label={queueOpen ? 'Hide queue' : 'Show queue'} on={queueOpen} onClick={toggleQueue}>
            <ListMusic size={18} />
          </IconButton>
        </div>
        <IconButton label="Close" onClick={onClose}>
          <Shrink size={18} />
        </IconButton>
      </div>
    </section>
  )
}

function Song({ track }: { track: Track }) {
  return (
    <>
      <Tilt>
        <Cover
          key={track.cover?.full}
          cover={track.cover}
          size="full"
          className="aspect-square w-full rounded-xl shadow-2xl"
        />
      </Tilt>
      <p className="mt-5 truncate text-xl font-semibold tracking-tight">{track.name}</p>
      <p className="mt-0.5 truncate text-fg/75">
        <Artists artists={track.artists} />
      </p>
    </>
  )
}

/** How far the cover leans at its edges, in degrees. */
const LEAN = 6

/** Leans away from the pointer, as if pressed where it is. */
function Tilt({ children }: { children: ReactNode }) {
  const card = useRef<HTMLDivElement>(null)

  const lean = (event: PointerEvent<HTMLDivElement>) => {
    // Measure the outer box, which stays flat.
    const box = event.currentTarget.getBoundingClientRect()
    const x = ((event.clientX - box.left) / box.width) * 2 - 1
    const y = ((event.clientY - box.top) / box.height) * 2 - 1
    card.current!.style.transform = `perspective(1000px) rotateX(${-y * LEAN}deg) rotateY(${x * LEAN}deg)`
  }

  return (
    <div onPointerMove={lean} onPointerLeave={() => (card.current!.style.transform = '')}>
      <div ref={card} className="transition-transform duration-300 ease-out motion-reduce:transform-none!">
        {children}
      </div>
    </div>
  )
}
