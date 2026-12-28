import { afterEach, expect, test, vi } from 'vitest'
import type { Track } from '@shared/types'
import { best, convert, lyrics, parseLrc, plainTitle } from './lyrics'

vi.mock('./env', () => ({ env: { lyrics: 'https://lyrics.test' } }))
afterEach(() => vi.unstubAllGlobals())

const track = {
  uri: 'spotify:track:1',
  name: 'Song - Remastered 2011',
  durationMs: 200_400,
  artists: [{ id: 'a', name: 'Band' }],
  album: { id: 'b', name: 'Album' },
} as Track

test('reads timed lines in order, with repeats, pauses and word times', () => {
  const text = '[ar:Band]\n[00:10.50] One\r\n[01:02.00][00:20] Again\n[00:15.25]\n[00:30.00]<00:30.00> By <00:30.50> word'
  expect(parseLrc(text)).toEqual([
    { atMs: 10_500, text: 'One' },
    { atMs: 15_250, text: '' },
    { atMs: 20_000, text: 'Again' },
    { atMs: 30_000, text: 'By word' },
    { atMs: 62_000, text: 'Again' },
  ])
})

test('falls back to untimed lyrics, or none', () => {
  expect(convert({ plainLyrics: 'One\n\nTwo\n' })).toEqual({
    synced: false,
    lines: [{ atMs: 0, text: 'One' }, { atMs: 0, text: '' }, { atMs: 0, text: 'Two' }],
  })
  expect(convert({ plainLyrics: null })).toBeNull()
  expect(convert(null)).toBeNull()
})

test('never picks a recording of another length, and prefers timed lyrics', () => {
  const plain = { duration: 200, plainLyrics: 'x' }
  const timed = { duration: 202, syncedLyrics: '[00:01.00]x' }
  expect(best([{ duration: 240, syncedLyrics: '[00:01.00]slowed' }, plain, timed], 200)).toBe(timed)
  expect(best([{ duration: 240, syncedLyrics: '[00:01.00]slowed' }], 200)).toBeNull()
})

test('drops what other releases leave out of a title', () => {
  expect(plainTitle('Song - Remastered 2011')).toBe('Song')
  expect(plainTitle('Song - 2011 Remaster')).toBe('Song')
  expect(plainTitle('Song (feat. Someone)')).toBe('Song')
  expect(plainTitle('Song - Slowed')).toBe('Song - Slowed')
})

test('searches when there is no exact match', async () => {
  const asked: URL[] = []
  vi.stubGlobal('fetch', async (url: string) => {
    asked.push(new URL(url))
    return asked.length === 1
      ? new Response('{}', { status: 404 })
      : new Response(JSON.stringify([{ duration: 201, syncedLyrics: '[00:01.00]Hi' }]))
  })
  await expect(lyrics(track)).resolves.toEqual({ synced: true, lines: [{ atMs: 1000, text: 'Hi' }] })
  expect(asked.map((url) => url.pathname)).toEqual(['/get', '/search'])
  expect(asked[1]!.searchParams.get('track_name')).toBe('Song')
})

test('asks nothing about a podcast, and reports a failure', async () => {
  const fetch = vi.fn(async () => new Response('', { status: 500 }))
  vi.stubGlobal('fetch', fetch)
  await expect(lyrics({ ...track, uri: 'spotify:episode:1' })).resolves.toBeNull()
  expect(fetch).not.toHaveBeenCalled()
  await expect(lyrics(track)).rejects.toThrow('Could not load the lyrics.')
})
