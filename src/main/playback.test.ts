import { EventEmitter } from 'node:events'
import { afterEach, expect, test, vi } from 'vitest'
import { NOTHING_PLAYING, type Playback, type PlayerStatus, type Track } from '@shared/types'
import { AppError } from './errors'
import { PlaybackController, toQueue } from './playback'
import type { Soloist } from './soloist'
import type { SpotifyClient } from './spotify/client'

afterEach(() => void vi.useRealTimers())

function setup({ state = 'ready', remote = null as unknown } = {}) {
  const soloist = Object.assign(new EventEmitter(), {
    deviceName: 'Here',
    status: { state, deviceName: 'Here' } as PlayerStatus,
    start: vi.fn(async () => {}),
    playback: NOTHING_PLAYING as Playback,
    deviceId: async () => 'local-id',
    send: vi.fn(),
  })
  const client = {
    get: vi.fn(async (path: string) =>
      path === '/me/player/devices' ? { devices: [{ id: 'phone' }, { id: 'local-id', name: 'Here' }] } : remote,
    ),
    put: vi.fn(async (..._args: unknown[]) => {}),
    post: vi.fn(async (..._args: unknown[]) => {}),
  }
  const playback = new PlaybackController(client as unknown as SpotifyClient, soloist as unknown as Soloist)
  const playHere = (state: Partial<Playback> = {}) => {
    soloist.playback = { ...NOTHING_PLAYING, source: 'local', playing: true, ...state }
    soloist.emit('playback', soloist.playback)
  }
  return { playback, client, soloist, playHere }
}
const NOT_FOUND = new AppError('Device not found', 404)
const PHONE = { device: { name: 'Phone', volume_percent: 30 }, is_playing: true, progress_ms: 5 }

test('with nothing active, music starts on this computer', async () => {
  const { playback, client } = setup()
  await playback.play({ contextUri: 'spotify:playlist:p', trackUri: 'spotify:track:t' })
  expect(client.put).toHaveBeenCalledWith(
    '/me/player/play',
    { device_id: 'local-id' },
    { context_uri: 'spotify:playlist:p', offset: { uri: 'spotify:track:t' } },
  )
})

test('looks this computer up again when Spotify has forgotten its id', async () => {
  const { playback, client } = setup()
  await playback.play({ uris: ['a'] })
  client.put.mockRejectedValueOnce(NOT_FOUND)
  await playback.play({ uris: ['b'] })
  expect(client.put).toHaveBeenLastCalledWith('/me/player/play', { device_id: 'local-id' }, { uris: ['b'] })
  expect(client.get).toHaveBeenCalledTimes(2)
})

test('says what to do when no player is set up', async () => {
  const { playback } = setup({ state: 'needs-key' })
  await expect(playback.play({ uris: ['a'] })).rejects.toThrow(/Set up playback/)
})

test('while a phone plays, it is shown and controlled, not this computer', async () => {
  const { playback, client, soloist } = setup({ remote: PHONE })
  playback.watch(true)
  await vi.waitFor(() => expect(playback.current).toMatchObject({ source: 'remote', deviceName: 'Phone', volume: 30 }))
  await playback.transport({ type: 'pause' })
  await playback.play({ uris: ['a'] })
  playback.watch(false)
  expect(client.put).toHaveBeenNthCalledWith(1, '/me/player/pause', undefined)
  expect(client.put).toHaveBeenNthCalledWith(2, '/me/player/play', {}, { uris: ['a'] })
  expect(soloist.send).not.toHaveBeenCalled()
})

test('while this computer plays, controls skip the Web API', async () => {
  const { playback, client, soloist, playHere } = setup()
  playHere({ shuffle: true })
  await playback.transport({ type: 'repeat', mode: 'track' })
  expect(soloist.send.mock.calls).toEqual([
    ['set_repeat_context', { enabled: false }],
    ['set_repeat_track', { enabled: true }],
  ])
  expect(client.put).not.toHaveBeenCalled()
  // An ordered list turns shuffle off before it starts.
  await playback.play({ uris: ['a', 'b'], ordered: true })
  expect(soloist.send).toHaveBeenLastCalledWith('set_shuffle', { enabled: false })
})

test('keeps trying until Spotify notices this computer', async () => {
  vi.useFakeTimers()
  const { playback, client, soloist } = setup()
  client.get.mockResolvedValueOnce({ devices: [] }).mockResolvedValueOnce({ devices: [] })
  client.put.mockRejectedValueOnce(NOT_FOUND).mockRejectedValueOnce(NOT_FOUND)
  const played = playback.play({ uris: ['a'] })
  await vi.runAllTimersAsync()
  await played
  expect(soloist.send).toHaveBeenCalledWith('activate')
  expect(client.put).toHaveBeenCalledTimes(3)
  expect(client.put).toHaveBeenLastCalledWith('/me/player/play', { device_id: 'local-id' }, { uris: ['a'] })
})

test('plays without the Web API when Spotify never notices this computer', async () => {
  vi.useFakeTimers()
  const { playback, client, soloist, playHere } = setup()
  client.get.mockResolvedValue({ devices: [] })
  client.put.mockRejectedValue(NOT_FOUND)
  soloist.send.mockImplementation((command) => command === 'play' && playHere())
  const played = playback.play({ uris: ['a', 'b'] })
  await vi.runAllTimersAsync()
  await played
  expect(soloist.send.mock.calls.slice(-2)).toEqual([
    ['play', { uri: 'a' }],
    ['add_to_queue', { uri: 'b' }],
  ])
})

test('waits for the player to start, and restarts one that stopped', async () => {
  vi.useFakeTimers()
  const { playback, client, soloist } = setup({ state: 'failed' })
  soloist.start.mockImplementation(async () => {
    soloist.status = { state: 'starting' }
    setTimeout(() => (soloist.status = { state: 'ready', deviceName: 'Here' }), 3000)
  })
  const played = playback.play({ uris: ['a'] })
  await vi.advanceTimersByTimeAsync(2000)
  expect(client.put).not.toHaveBeenCalled()
  await vi.runAllTimersAsync()
  await played
  expect(client.put).toHaveBeenCalledOnce()
})

test('a newer choice replaces one that is still being retried, and pause drops it', async () => {
  vi.useFakeTimers()
  const { playback, client } = setup()
  client.put.mockRejectedValue(NOT_FOUND)
  const first = playback.play({ uris: ['a'] })
  await vi.advanceTimersByTimeAsync(100)
  const second = playback.play({ uris: ['b'] })
  await vi.advanceTimersByTimeAsync(100)
  // Pressing play meanwhile does not replace the choice.
  const resumed = playback.transport({ type: 'resume' })
  await vi.advanceTimersByTimeAsync(1000)
  expect(client.put.mock.calls.filter(([, , body]) => (body as { uris: string[] }).uris[0] === 'a')).toHaveLength(1)
  await playback.transport({ type: 'pause' })
  const calls = client.put.mock.calls.length
  await vi.runAllTimersAsync()
  await Promise.all([first, second, resumed])
  expect(client.put).toHaveBeenCalledTimes(calls)
})

test('starts here when the phone that was playing has gone', async () => {
  const { playback, client } = setup({ remote: PHONE })
  playback.watch(true)
  await vi.waitFor(() => expect(playback.current.source).toBe('remote'))
  client.put.mockRejectedValueOnce(NOT_FOUND)
  await playback.play({ uris: ['a'] })
  playback.watch(false)
  expect(client.put).toHaveBeenLastCalledWith('/me/player/play', { device_id: 'local-id' }, { uris: ['a'] })
})

test('a refusal is reported at once, not retried', async () => {
  const { playback, client } = setup()
  client.put.mockRejectedValueOnce(new AppError('Premium required', 403))
  await expect(playback.play({ uris: ['a'] })).rejects.toThrow('Premium required')
  expect(client.put).toHaveBeenCalledOnce()
})

test('the play/pause key asks what is playing first when nobody was watching', async () => {
  vi.useFakeTimers()
  const { playback, client } = setup({ remote: PHONE })
  await playback.toggle()
  expect(client.put).toHaveBeenLastCalledWith('/me/player/pause', undefined)
  expect(playback.current.playing).toBe(false)
})

test('the play/pause key on this computer needs no Web API', async () => {
  const { playback, client, soloist, playHere } = setup()
  playHere()
  await playback.toggle()
  playHere({ playing: false })
  await playback.toggle()
  expect(soloist.send.mock.calls).toEqual([['pause'], ['play']])
  expect(client.get).not.toHaveBeenCalled()
})

test('going ahead several songs is one skip, and shows only the last', async () => {
  vi.useFakeTimers()
  const { playback, soloist, playHere } = setup()
  const song = (n: number) => ({ track: { uri: `song${n}`, durationMs: 1000 } as Track })
  playHere(song(0))
  let at = 0
  soloist.send.mockImplementation(() => void setTimeout(() => playHere(song(++at)), 50))
  const shown: (string | undefined)[] = []
  const skipped = vi.fn()
  playback.on('playback', ({ track }) => shown.push(track?.uri))
  playback.on('skip', skipped)
  const jumped = playback.transport({ type: 'next', songs: 3 })
  await vi.runAllTimersAsync()
  await jumped
  expect(soloist.send.mock.calls).toEqual([['skip_next'], ['skip_next'], ['skip_next']])
  expect(shown).toEqual(['song3'])
  expect(skipped).toHaveBeenCalledOnce()
})

test('another device is asked for its queue, and the window hears when that may have changed', async () => {
  const { playback, client } = setup({ remote: { ...PHONE, item: { uri: 'a' } } })
  const changed = vi.fn()
  playback.on('queue', changed)
  playback.watch(true)
  await vi.waitFor(() => expect(playback.current.source).toBe('remote'))
  playback.watch(false)
  expect(changed).toHaveBeenCalledOnce()
  client.get.mockResolvedValueOnce({ currently_playing: { uri: 'a' }, queue: [{ uri: 'b' }, { uri: 'a' }] })
  expect((await playback.queue()).map(({ uri }) => uri)).toEqual(['b', 'a'])
  expect(client.get).toHaveBeenLastCalledWith('/me/player/queue')
})

test('a queue that only repeats the current song is empty', () => {
  expect(toQueue({ currently_playing: { uri: 'a' }, queue: [{ uri: 'a' }, { uri: 'a' }] })).toEqual([])
  expect(toQueue(null)).toEqual([])
})
