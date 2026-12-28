import { useQuery } from '@tanstack/react-query'
import { Shrink } from 'lucide-react'
import { useEffect, useRef, type PointerEvent, type ReactNode } from 'react'
import type { Track } from '@shared/types'
import { queries } from '../lib/queries'
import { Lyrics } from './lyrics'
import { Artists } from './track-list'
import { Cover, IconButton } from './ui'

/** The playing song over the whole window: its cover, and its lyrics if there are any. */
export function CoverView({ track, onClose }: { track: Track; onClose: () => void }) {
  const { data: lyrics, error } = useQuery(queries.lyrics(track))
  // Most songs have lyrics, so keep their place while they load.
  const beside = lyrics !== null && !error

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Escape belongs to a menu or dialog first.
      if (event.key === 'Escape' && !document.querySelector(':popover-open, dialog[open]')) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <section aria-label="Now playing" className="@container-size absolute inset-0 overflow-hidden bg-bg">
      {track.cover && (
        <img src={track.cover.small} alt="" className="absolute inset-0 size-full scale-125 object-cover blur-3xl" />
      )}
      <div className="absolute inset-0 bg-black/65" />

      <div className="relative flex h-full items-center justify-center gap-[clamp(32px,4cqw,72px)] px-12">
        <div className={`shrink-0 ${beside ? 'w-[min(34cqw,56cqh,640px)]' : 'w-[min(60cqw,64cqh,640px)]'}`}>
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
          {error && <p className="mt-3 text-fg/60">{error.message}</p>}
        </div>
        {beside && (lyrics ? <Lyrics key={track.uri} lyrics={lyrics} /> : <div className="max-w-[40rem] flex-1" />)}
      </div>

      {lyrics && <h2 className="absolute top-6 left-12 text-lg font-semibold tracking-tight [@media(max-height:600px)]:hidden">Lyrics</h2>}
      <IconButton label="Close" onClick={onClose} className="no-drag absolute top-0.5 right-[calc(var(--window-buttons)+4px)]">
        <Shrink size={18} />
      </IconButton>
    </section>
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
