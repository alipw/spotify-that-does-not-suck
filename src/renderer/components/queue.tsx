import { useQuery } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'
import type { Track } from '@shared/types'
import { on } from '../lib/bridge'
import { transport } from '../lib/controls'
import { queries, queryClient } from '../lib/queries'
import { Cover } from './ui'

/** What plays next, on a card that floats over the cover view. Choosing a song goes ahead to it. */
export function Queue() {
  const { data: tracks, error } = useQuery(queries.queue)
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => on('queue', () => void queryClient.invalidateQueries({ queryKey: queries.queue.queryKey })), [])

  if (!tracks && !error) return null
  return (
    <aside
      aria-label="Queue"
      className="flex max-h-full flex-col overflow-hidden rounded-2xl border border-fg/12 bg-fg/7 shadow-xl backdrop-blur-xl transition duration-300 motion-reduce:transition-none starting:translate-x-4 starting:opacity-0"
    >
      <h2 className="px-4 pt-3.5 pb-2 font-semibold tracking-tight">Next up</h2>
      {tracks?.length ? (
        <div ref={list} role="list" className="min-h-0 overflow-y-auto px-1.5 pb-1.5 [scrollbar-width:none]">
          {tracks.map((track, i) => (
            <div key={i} role="listitem">
              <Row
                track={track}
                onPlay={() => {
                  list.current?.scrollTo(0, 0)
                  void transport({ type: 'next', songs: i + 1 })
                }}
              />
            </div>
          ))}
        </div>
      ) : (
        <p className="px-4 pb-4 text-[13px] text-fg/60">{error ? error.message : 'Nothing after this song.'}</p>
      )}
    </aside>
  )
}

function Row({ track, onPlay }: { track: Track; onPlay: () => void }) {
  return (
    <button
      type="button"
      title={`Play ${track.name}`}
      onClick={onPlay}
      className="flex w-full items-center gap-3 rounded-lg p-2 text-left -outline-offset-2 hover:bg-fg/10"
    >
      <Cover cover={track.cover} className="size-9 rounded" />
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium">{track.name}</span>
        <span className="block truncate text-[13px] text-fg/60">{track.artists.map(({ name }) => name).join(', ')}</span>
      </span>
    </button>
  )
}
