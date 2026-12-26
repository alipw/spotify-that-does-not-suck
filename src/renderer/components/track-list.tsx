import type { Ref, Track } from '@shared/types'
import { useVirtualizer } from '@tanstack/react-virtual'
import { AudioLines, Play } from 'lucide-react'
import { Fragment, memo, use, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { duration } from '../lib/format'
import { href } from '../lib/router'
import { playback } from '../lib/state'
import { ScrollContext } from './scroll'
import { Cover } from './ui'

const ROW = 52

interface Props {
  tracks: Track[]
  onPlay: (index: number) => void
  /** On an album page, where every row would say the same. */
  hideAlbum?: boolean
  /** Called when the end of the list comes near. */
  onEnd?: () => void
}

export function TrackList({ tracks, onPlay, hideAlbum, onEnd }: Props) {
  const scroll = use(ScrollContext)
  const list = useRef<HTMLDivElement>(null)
  const [top, setTop] = useState(0)
  const playingUri = playback.use().track?.uri

  // Headers and other lists share the scrolling element and can grow above
  // this one, so measure after every render. Setting the same value is free.
  useLayoutEffect(() => {
    const box = list.current!.getBoundingClientRect()
    setTop(Math.round(box.top - scroll.getBoundingClientRect().top + scroll.scrollTop))
  })

  const rows = useVirtualizer({
    count: tracks.length,
    getScrollElement: () => scroll,
    estimateSize: () => ROW,
    scrollMargin: top,
    overscan: 8,
  })
  const items = rows.getVirtualItems()
  const nearEnd = (items.at(-1)?.index ?? -1) >= tracks.length - 15
  useEffect(() => {
    if (nearEnd) onEnd?.()
  }, [nearEnd, onEnd, tracks.length])

  // One stable handler keeps rows from rendering again on every parent update.
  const latest = useRef(onPlay)
  latest.current = onPlay
  const [playRow] = useState(() => (index: number) => latest.current(index))

  return (
    <div ref={list} role="list" className="relative -mx-3" style={{ height: rows.getTotalSize() }}>
      {items.map(({ key, index, start }) => (
        <Row
          key={key}
          index={index}
          y={start - top}
          track={tracks[index]!}
          current={tracks[index]!.uri === playingUri}
          hideAlbum={hideAlbum}
          onPlay={playRow}
        />
      ))}
    </div>
  )
}

const Row = memo(function Row(props: {
  index: number
  y: number
  track: Track
  current: boolean
  hideAlbum?: boolean
  onPlay: (index: number) => void
}) {
  const { track, index, current } = props
  return (
    <div
      role="listitem"
      className={`group absolute inset-x-0 flex items-center gap-3 rounded-md px-3 hover:bg-panel ${track.playable ? '' : 'opacity-45'}`}
      style={{ height: ROW, transform: `translateY(${props.y}px)` }}
      onDoubleClick={() => track.playable && props.onPlay(index)}
    >
      <button
        type="button"
        disabled={!track.playable}
        aria-label={`Play ${track.name}`}
        onClick={() => props.onPlay(index)}
        className="grid h-9 w-8 shrink-0 place-items-center text-muted tabular-nums"
      >
        <span className="group-hover:hidden group-has-focus-visible:hidden">
          {current ? <AudioLines size={16} className="text-accent" /> : index + 1}
        </span>
        <Play size={14} fill="currentColor" className="hidden text-fg group-hover:block group-has-focus-visible:block" />
      </button>
      {!props.hideAlbum && <Cover cover={track.cover} className="size-9 rounded" />}
      <div className="min-w-0 flex-[3]">
        <p className={`truncate font-medium ${current ? 'text-accent' : ''}`}>{track.name}</p>
        <p className="truncate text-[13px] text-muted">
          {track.explicit && (
            <span title="Explicit" className="mr-1.5 rounded-sm bg-raised px-1 text-[10px] font-semibold">
              E
            </span>
          )}
          <Artists artists={track.artists} />
        </p>
      </div>
      {!props.hideAlbum && track.album && (
        <p className="hidden min-w-0 flex-[2] truncate text-muted lg:block">
          <a href={href({ page: 'album', id: track.album.id })} className="hover:text-fg hover:underline">
            {track.album.name}
          </a>
        </p>
      )}
      <span className="w-14 shrink-0 text-right text-muted tabular-nums">{duration(track.durationMs)}</span>
    </div>
  )
})

export function Artists({ artists }: { artists: Ref[] }) {
  return artists.map((artist, i) => (
    <Fragment key={artist.id || artist.name}>
      {i > 0 && ', '}
      {artist.id ? (
        <a href={href({ page: 'artist', id: artist.id })} className="hover:text-fg hover:underline">
          {artist.name}
        </a>
      ) : (
        artist.name
      )}
    </Fragment>
  ))
}
