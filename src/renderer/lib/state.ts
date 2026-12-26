import { type AuthStatus, NOTHING_PLAYING, type Playback, type PlayerStatus } from '@shared/types'
import { applyAccent } from './accent'
import { call, on } from './bridge'
import { createStore } from './store'

/** Live state the main process owns and pushes here. */
export const auth = createStore<AuthStatus | null>(null)
export const player = createStore<PlayerStatus | null>(null)
export const playback = createStore<Playback>(NOTHING_PLAYING)

function showPlayback(next: Playback) {
  const previous = playback.get().track?.cover?.small
  playback.set(next)
  const cover = next.track?.cover?.small
  if (cover && cover !== previous) void applyAccent(cover)
}

export async function connect() {
  on('auth', auth.set)
  on('player', player.set)
  on('playback', showPlayback)
  player.set(await call('player.status'))
  showPlayback(await call('playback.get'))
  auth.set(await call('auth.status'))
}

export const toast = createStore<string | null>(null)
let hide: ReturnType<typeof setTimeout>

/** Say briefly that something the person asked for did not work. */
export function showError(error: unknown) {
  toast.set(error instanceof Error ? error.message : String(error))
  clearTimeout(hide)
  hide = setTimeout(() => toast.set(null), 6000)
}
