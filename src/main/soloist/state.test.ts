import { expect, test } from 'vitest'
import { NOTHING_PLAYING } from '@shared/types'
import { type Message, reduce } from './state'

const NOW = 1_800_000_000_000
const play: Message = {
  type: 'playback_state',
  is_active: true,
  status: 'playing',
  volume: 52,
  position: { position_ms: 2300, timestamp_ms: NOW - 500, speed: 1 },
  context: { uri: 'spotify:playlist:p', entity_type: 'playlist' },
  options: { shuffle: true, repeat: 'track' },
  item: {
    uri: 'spotify:track:t',
    entity_type: 'track',
    decorations: {
      identity: { name: 'Song' },
      playback: { duration_ms: 123_000 },
      creators: [{ entity: { uri: 'spotify:artist:a', decorations: { identity: { name: 'Artist' } } } }],
    },
  },
}
const apply = (messages: Message[], now = NOW) =>
  messages.reduce((state, message) => reduce(state, message, 'Here', now), NOTHING_PLAYING)

test('reads a full state', () => {
  expect(apply([play])).toMatchObject({
    source: 'local',
    deviceName: 'Here',
    playing: true,
    positionMs: 2300,
    at: NOW - 500,
    contextUri: 'spotify:playlist:p',
    volume: 52,
    shuffle: true,
    repeat: 'track',
    track: { uri: 'spotify:track:t', name: 'Song', artists: [{ id: 'a', name: 'Artist' }] },
  })
})

test('pausing freezes the clock where it was', () => {
  const paused = reduce(apply([play]), { type: 'playback_changed', status: 'paused' }, 'Here', NOW + 1000)
  expect(paused).toMatchObject({ playing: false, positionMs: 3800, at: NOW + 1000 })
})

test('a paused position does not age', () => {
  const state = apply([play, { type: 'position_sync', position: { position_ms: 9000, timestamp_ms: 5, speed: 0 } }])
  expect(state).toMatchObject({ positionMs: 9000, at: NOW })
})

test('playback moving to another device, and signing out, leave nothing local', () => {
  expect(apply([play, { type: 'device_changed', is_active: false }]).source).toBe('none')
  expect(apply([play, { type: 'auth_state', logged_in: false }])).toBe(NOTHING_PLAYING)
})

test('an unknown message changes nothing', () => {
  const state = apply([play])
  expect(reduce(state, { type: 'something_new' }, 'Here')).toBe(state)
})
