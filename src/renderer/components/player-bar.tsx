import { useMutation, useQuery } from '@tanstack/react-query'
import {
  Heart,
  MonitorSpeaker,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { type Playback, positionAt, type Repeat as RepeatMode } from '@shared/types'
import { call } from '../lib/bridge'
import { starting, toggle, transport } from '../lib/controls'
import { duration } from '../lib/format'
import { queries, queryClient } from '../lib/queries'
import { href } from '../lib/router'
import { playback, showError } from '../lib/state'
import { DeviceMenu } from './device-menu'
import { Artists } from './track-list'
import { Cover, IconButton } from './ui'

const NEXT_REPEAT: Record<RepeatMode, RepeatMode> = { off: 'context', context: 'track', track: 'off' }
const REPEAT_LABEL: Record<RepeatMode, string> = { off: 'Repeat', context: 'Repeat: all', track: 'Repeat: this song' }

export function PlayerBar({ coverOpen, onToggleCover }: { coverOpen: boolean; onToggleCover: () => void }) {
  const state = playback.use()
  const waiting = starting.use() > 0
  const { track } = state
  const idle = !track
  const RepeatIcon = state.repeat === 'track' ? Repeat1 : Repeat

  return (
    <footer className="relative shrink-0 bg-panel">
      <Seek state={state} />
      <div className="grid h-20 grid-cols-[1fr_auto_1fr] items-center gap-6 px-4">
        <div className="flex min-w-0 items-center gap-3">
          {track && (
            <>
              <button
                type="button"
                aria-label="Cover and lyrics"
                title={coverOpen ? 'Close' : 'Show cover and lyrics'}
                aria-expanded={coverOpen}
                onClick={onToggleCover}
                className="shrink-0 rounded-md hover:brightness-90"
              >
                <Cover cover={track.cover} className="size-12 rounded-md" />
              </button>
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {track.album ? (
                    <a href={href({ page: 'album', id: track.album.id })} className="hover:underline">
                      {track.name}
                    </a>
                  ) : (
                    track.name
                  )}
                </p>
                <p className="truncate text-[13px] text-muted">
                  <Artists artists={track.artists} />
                </p>
              </div>
              <Save key={track.uri} uri={track.uri} />
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          <IconButton
            label="Shuffle"
            on={state.shuffle}
            disabled={idle}
            onClick={() => transport({ type: 'shuffle', on: !state.shuffle })}
          >
            <Shuffle size={16} />
          </IconButton>
          <IconButton label="Previous" disabled={idle} onClick={() => transport({ type: 'previous' })}>
            <SkipBack size={18} fill="currentColor" />
          </IconButton>
          <button
            type="button"
            aria-label={state.playing ? 'Pause' : 'Play'}
            aria-busy={waiting}
            onClick={toggle}
            className="mx-1.5 grid size-11 place-items-center rounded-full bg-accent text-on-accent hover:brightness-110 aria-busy:animate-pulse"
          >
            {state.playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}
          </button>
          <IconButton label="Next" disabled={idle} onClick={() => transport({ type: 'next' })}>
            <SkipForward size={18} fill="currentColor" />
          </IconButton>
          <IconButton
            label={REPEAT_LABEL[state.repeat]}
            on={state.repeat !== 'off'}
            disabled={idle}
            onClick={() => transport({ type: 'repeat', mode: NEXT_REPEAT[state.repeat] })}
          >
            <RepeatIcon size={16} />
          </IconButton>
        </div>

        <div className="flex min-w-0 items-center justify-end gap-2">
          <Time state={state} />
          <DeviceMenu>
            <MonitorSpeaker size={16} />
            {state.source === 'remote' && <span className="max-w-32 truncate">{state.deviceName}</span>}
          </DeviceMenu>
          <Volume volume={state.volume} disabled={state.source === 'none'} />
        </div>
      </div>
    </footer>
  )
}

/** Re-renders the caller as the song moves along. */
function usePosition(state: Playback) {
  const [, tick] = useState(0)
  useEffect(() => {
    if (!state.playing) return
    const timer = setInterval(() => tick((n) => n + 1), 500)
    return () => clearInterval(timer)
  }, [state.playing])
  return positionAt(state)
}

function Seek({ state }: { state: Playback }) {
  const position = usePosition(state)
  const [dragged, setDragged] = useState<number | null>(null)
  const length = state.track?.durationMs || 1
  const shown = dragged ?? position

  const commit = () => {
    if (dragged === null) return
    void transport({ type: 'seek', positionMs: dragged })
    setDragged(null)
  }

  return (
    <input
      type="range"
      aria-label="Seek"
      aria-valuetext={duration(shown)}
      min={0}
      max={length}
      step={1000}
      value={shown}
      disabled={!state.track}
      onChange={(event) => setDragged(event.target.valueAsNumber)}
      onPointerUp={commit}
      onKeyUp={commit}
      onBlur={commit}
      style={{ '--fill': shown / length } as CSSProperties}
      className="slider absolute inset-x-0 -top-2 w-full"
    />
  )
}

function Time({ state }: { state: Playback }) {
  const position = usePosition(state)
  if (!state.track) return null
  return (
    <span className="mr-1 text-[13px] whitespace-nowrap text-muted tabular-nums">
      {duration(position)} / {duration(state.track.durationMs)}
    </span>
  )
}

function Volume({ volume, disabled }: { volume: number; disabled: boolean }) {
  const [dragged, setDragged] = useState<number | null>(null)
  const beforeMute = useRef(50)
  const sending = useRef<ReturnType<typeof setTimeout>>(undefined)
  const shown = dragged ?? volume

  const change = (value: number) => {
    setDragged(value)
    // Heard while dragging, without a request per pixel.
    clearTimeout(sending.current)
    sending.current = setTimeout(() => {
      void transport({ type: 'volume', volume: value })
      setDragged(null)
    }, 80)
  }

  return (
    <div className="flex items-center">
      <IconButton
        label={shown === 0 ? 'Unmute' : 'Mute'}
        disabled={disabled}
        onClick={() => {
          if (shown > 0) beforeMute.current = shown
          change(shown > 0 ? 0 : beforeMute.current)
        }}
      >
        {shown === 0 ? <VolumeX size={16} /> : <Volume2 size={16} />}
      </IconButton>
      <input
        type="range"
        aria-label="Volume"
        max={100}
        value={shown}
        disabled={disabled}
        onChange={(event) => change(event.target.valueAsNumber)}
        style={{ '--fill': shown / 100, '--slider-color': 'var(--color-muted)' } as CSSProperties}
        className="slider w-20 disabled:opacity-40"
      />
    </div>
  )
}

function Save({ uri }: { uri: string }) {
  const { queryKey } = queries.saved(uri)
  const { data: saved } = useQuery(queries.saved(uri))
  const change = useMutation({
    mutationFn: (next: boolean) => call('library.save', uri, next),
    onMutate: (next) => queryClient.setQueryData(queryKey, next),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queries.liked.queryKey }),
    onError: (error, next) => {
      queryClient.setQueryData(queryKey, !next)
      showError(error)
    },
  })
  return (
    <IconButton
      label={saved ? 'Remove from liked songs' : 'Add to liked songs'}
      on={saved}
      disabled={saved === undefined}
      onClick={() => change.mutate(!saved)}
    >
      <Heart size={16} fill={saved ? 'currentColor' : 'none'} />
    </IconButton>
  )
}
