import { expect, test } from 'vitest'
import { generateMix } from './mix'
import type { Track } from './types'

const song = (id: string, artist: string, extra: Partial<Track> = {}): Track => ({
  uri: `spotify:track:${id}`,
  name: id,
  durationMs: 1000,
  explicit: false,
  playable: true,
  artists: [{ id: artist, name: artist }],
  album: null,
  cover: null,
  isrc: null,
  ...extra,
})
const songs = (artist: string, count: number) => Array.from({ length: count }, (_, i) => song(`${artist}${i}`, artist))
const artists = (mix: Track[]) => mix.map((track) => track.artists[0]!.id)

test('a dominant artist gets an equal share and no back-to-back songs', () => {
  const mix = generateMix([[...songs('a', 100), ...['b', 'c', 'd', 'e'].flatMap((artist) => songs(artist, 20))]])
  const names = artists(mix)
  expect(mix).toHaveLength(50)
  for (const artist of ['a', 'b', 'c', 'd', 'e']) expect(names.filter((name) => name === artist)).toHaveLength(10)
  expect(names.every((name, i) => name !== names[i - 1])).toBe(true)
})

test('draws from every source, without repeats or songs that cannot play', () => {
  const old = song('old', 'old', { isrc: 'same' })
  const mix = generateMix([
    [song('recent', 'recent')],
    [old],
    [old, song('reissue', 'old', { isrc: 'same' }), song('gone', 'a', { playable: false }), song('liked', 'liked')],
  ])
  expect(artists(mix).toSorted()).toEqual(['liked', 'old', 'recent'])
})

test('copes with nothing, and with one artist', () => {
  expect(generateMix([])).toEqual([])
  expect(generateMix([songs('a', 60)])).toHaveLength(50)
})
