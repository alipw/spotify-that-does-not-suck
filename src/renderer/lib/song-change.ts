import { type RefObject, useEffect, useReducer } from 'react'
import { type Cover, positionAt, type Skip, type Track } from '@shared/types'
import { on } from './bridge'
import { playback } from './state'

/**
 * How the cover view gets from one song to the next: the lyrics close and the
 * cover moves to the middle, the covers slide, and then the lyrics open again.
 * The song shown therefore lags a little behind the one playing. Skipping
 * several songs at once slides straight to the last.
 */
export interface Stage {
  phase: 'still' | 'centring' | 'centred' | 'sliding'
  shown: Track
  /** What `shown` slides away from. */
  leaving: Track | null
  back: boolean
  /** How many slides there have been. */
  turn: number
  /** The last skip, for as long as a change of song may be due to it. */
  skip: { to: Skip } | null
  /** Moved to the middle because of a skip, before the next song is known. */
  waiting: boolean
}

type Action =
  /** `sure` is false when it may only restart the song. */
  | { type: 'skip'; to: Skip; sure: boolean }
  | { type: 'skip-expired' }
  | { type: 'changed'; playing: string }
  | { type: 'centred' }
  /** The song that was left is playing again after all. */
  | { type: 'returned' }
  | { type: 'slide'; to: Track }
  | { type: 'slid'; playing: string }

export const still = (shown: Track): Stage => ({
  phase: 'still',
  shown,
  leaving: null,
  back: false,
  turn: 0,
  skip: null,
  waiting: false,
})

export function advance(stage: Stage, action: Action): Stage {
  switch (action.type) {
    case 'skip': {
      const skip = { to: action.to }
      if (!action.sure) return { ...stage, skip }
      return { ...stage, skip, waiting: true, phase: stage.phase === 'still' ? 'centring' : stage.phase }
    }
    case 'skip-expired':
      // Nothing came of it: the list has ended, or the command failed.
      return { ...stage, skip: null, waiting: false, phase: stage.waiting && stage.phase !== 'sliding' ? 'still' : stage.phase }
    case 'changed':
      return {
        ...stage,
        waiting: false,
        phase: stage.phase === 'still' && action.playing !== stage.shown.uri ? 'centring' : stage.phase,
      }
    case 'centred':
      return stage.phase === 'centring' ? { ...stage, phase: 'centred' } : stage
    case 'returned':
      return { ...stage, phase: 'still' }
    case 'slide':
      return {
        ...stage,
        phase: 'sliding',
        shown: action.to,
        leaving: stage.shown,
        back: stage.skip?.to === 'previous',
        turn: stage.turn + 1,
        waiting: false,
      }
    case 'slid': {
      const more = stage.waiting || action.playing !== stage.shown.uri
      return { ...stage, phase: more ? 'centred' : 'still', leaving: null }
    }
  }
}

/** Longer than another device takes to report its new song. */
const SKIP_EXPIRES = 3000
/** Going back later than this into a song usually restarts it. */
const RESTARTS_AFTER = 3000
/** A cover that takes longer to load slides in blurred. */
const COVER_WAIT = 500

/** `moving` holds everything that animates; each phase lasts as long as its animations do. */
export function useSongChange(track: Track, moving: RefObject<HTMLElement | null>): Stage {
  const [stage, dispatch] = useReducer(advance, track, still)
  const { phase, skip, waiting } = stage
  const changed = track.uri !== stage.shown.uri

  useEffect(
    () =>
      on('skip', (to) =>
        dispatch({ type: 'skip', to, sure: to === 'next' || positionAt(playback.get()) < RESTARTS_AFTER }),
      ),
    [],
  )
  useEffect(() => {
    if (!skip) return
    const timer = setTimeout(() => dispatch({ type: 'skip-expired' }), SKIP_EXPIRES)
    return () => clearTimeout(timer)
  }, [skip])

  useEffect(() => dispatch({ type: 'changed', playing: track.uri }), [track.uri])
  // Load the cover while the old one is still on its way to the middle.
  useEffect(() => void loaded(track.cover), [track.cover?.full])

  useEffect(() => {
    let stale = false
    const after = (done: Promise<unknown>, action: Action) => void done.then(() => stale || dispatch(action))
    if (phase === 'centring') after(settled(moving.current!), { type: 'centred' })
    if (phase === 'centred' && changed) after(loaded(track.cover), { type: 'slide', to: track })
    if (phase === 'centred' && !changed && !waiting) dispatch({ type: 'returned' })
    if (phase === 'sliding') after(settled(moving.current!), { type: 'slid', playing: track.uri })
    return () => {
      stale = true
    }
  }, [phase, changed, waiting, track, moving])

  return stage
}

const settled = (element: HTMLElement) =>
  Promise.allSettled(element.getAnimations({ subtree: true }).map((animation) => animation.finished))

function loaded(cover: Cover | null): Promise<unknown> {
  if (!cover) return Promise.resolve()
  const image = new Image()
  image.src = cover.full
  return Promise.race([image.decode().catch(() => {}), new Promise((done) => setTimeout(done, COVER_WAIT))])
}
