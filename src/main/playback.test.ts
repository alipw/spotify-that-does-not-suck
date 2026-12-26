import { EventEmitter } from 'node:events'
import { expect, test, vi } from 'vitest'
import { NOTHING_PLAYING, type Playback } from '@shared/types'
import { AppError } from './errors'
import { PlaybackController } from './playback'
import type { Soloist } from './soloist'
import type { SpotifyClient } from './spotify/client'

function setup({ ready = true, remote = null as unknown } = {}) {
  const soloist = Object.assign(new EventEmitter(), {
    deviceName: 'Here',
    ready,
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
  client.put.mockRejectedValueOnce(new AppError('Device not found', 404))
  await playback.play({ uris: ['b'] })
  expect(client.put).toHaveBeenLastCalledWith('/me/player/play', { device_id: 'local-id' }, { uris: ['b'] })
  expect(client.get).toHaveBeenCalledTimes(2)
})

test('says what to do when no player is set up', async () => {
  const { playback } = setup({ ready: false })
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
