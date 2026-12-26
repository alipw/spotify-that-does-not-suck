import type { Playback, PlayRequest, Transport } from '@shared/types'
import { call } from './bridge'
import { playback, showError } from './state'

export const positionAt = (state: Playback, now = Date.now()) =>
  Math.min(state.positionMs + (state.playing ? now - state.at : 0), state.track?.durationMs ?? 0)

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

export const play = (request: PlayRequest) => call('playback.play', request).catch(showError)
