import { expect, test } from 'vitest'
import { NOTHING_PLAYING, type Playback, type Track } from '@shared/types'
import { describe, jumped } from './mpris'

const song = (uri: string): Track => ({
  uri,
  name: 'Song',
  durationMs: 200_000,
  explicit: false,
  playable: true,
  artists: [
    { id: '1', name: 'One' },
    { id: '2', name: 'Two' },
  ],
  album: null,
  cover: null,
  isrc: null,
})
const playing = (state: Partial<Playback> = {}): Playback => ({
  ...NOTHING_PLAYING,
  source: 'local',
  playing: true,
  track: song('spotify:track:a'),
  ...state,
})

test('describes a song the way desktops expect', () => {
  const { PlaybackStatus, LoopStatus, Metadata } = describe(playing({ repeat: 'context' }))
  expect([PlaybackStatus, LoopStatus]).toEqual(['Playing', 'Playlist'])
  expect(Metadata).toMatchObject({
    'mpris:trackid': { signature: 'o', value: '/app/track/spotify_track_a' },
    'mpris:length': { signature: 'x', value: 200_000_000 },
    'xesam:artist': { signature: 'as', value: ['One', 'Two'] },
  })
  expect(describe(NOTHING_PLAYING)).toMatchObject({ PlaybackStatus: 'Stopped', CanGoNext: false, Metadata: {} })
})

test('playing on is not a jump, seeking is', () => {
  const before = playing({ positionMs: 10_000, at: 0 })
  expect(jumped(before, playing({ positionMs: 15_200, at: 5000 }), 5000)).toBe(false)
  expect(jumped(before, playing({ positionMs: 90_000, at: 5000 }), 5000)).toBe(true)
  // Desktops start a new song from zero by themselves.
  expect(jumped(before, playing({ track: song('spotify:track:b'), at: 5000 }), 5000)).toBe(false)
})
