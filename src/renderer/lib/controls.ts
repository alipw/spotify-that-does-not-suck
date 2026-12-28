import { type Playback, type PlayRequest, positionAt, type Transport } from '@shared/types'
import { call } from './bridge'
import { playback, showError } from './state'
import { createStore } from './store'

/** What the state will be once the command lands. Shown at once, so controls never lag. */
function predict(state: Playback, command: Transport): Playback {
  const now = Date.now()
  switch (command.type) {
    case 'resume':
    case 'pause':
      return { ...state, playing: command.type === 'resume', positionMs: positionAt(state, now), at: now }
    case 'seek':
      return { ...state, positionMs: command.positionMs, at: now }
    case 'volume':
      return { ...state, volume: command.volume }
    case 'shuffle':
      return { ...state, shuffle: command.on }
    case 'repeat':
      return { ...state, repeat: command.mode }
    default:
      return state
  }
}

export async function transport(command: Transport) {
  const before = playback.get()
  const predicted = predict(before, command)
  playback.set(predicted)
  try {
    await call('playback.transport', command)
  } catch (error) {
    if (playback.get() === predicted) playback.set(before)
    showError(error)
  }
}

export const toggle = () => transport({ type: playback.get().playing ? 'pause' : 'resume' })

/** How many starts have not landed yet. It can take seconds just after this app opens. */
export const starting = createStore(0)

export async function play(request: PlayRequest) {
  starting.set(starting.get() + 1)
  try {
    await call('playback.play', request)
  } catch (error) {
    showError(error)
  } finally {
    starting.set(starting.get() - 1)
  }
}
