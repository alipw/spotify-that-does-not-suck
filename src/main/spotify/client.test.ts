import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { Auth } from '../auth'
import { SpotifyClient } from './client'

vi.mock('../env', () => ({ env: { api: 'https://api.test' } }))

const answers = vi.fn<(url: URL, init: RequestInit) => Response>()
const invalidate = vi.fn()
const client = () => new SpotifyClient({ token: async () => 'token', invalidate } as unknown as Auth)
const json = (status: number, body: unknown, headers = {}) => new Response(JSON.stringify(body), { status, headers })

beforeEach(() => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', async (url: URL, init: RequestInit) => answers(url, init))
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  vi.resetAllMocks()
})

test('gets a new token once when Spotify refuses the old one', async () => {
  answers.mockReturnValueOnce(json(401, {})).mockReturnValueOnce(json(200, { id: 1 }))
  await expect(client().get('/me')).resolves.toEqual({ id: 1 })
  expect(invalidate).toHaveBeenCalledWith('token')
})

test('waits out a short rate limit, for every request', async () => {
  answers.mockReturnValueOnce(json(429, {}, { 'retry-after': '3' })).mockImplementation(() => json(200, 'done'))
  const spotify = client()
  const first = spotify.get('/a')
  await vi.advanceTimersByTimeAsync(100)
  const second = spotify.get('/b')
  await vi.advanceTimersByTimeAsync(2000)
  expect(answers).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(1000)
  await expect(Promise.all([first, second])).resolves.toEqual(['done', 'done'])
})

test('reports a long rate limit instead of hanging, and sends nothing until it ends', async () => {
  answers.mockReturnValue(json(429, {}, { 'retry-after': '600' }))
  const spotify = client()
  await expect(spotify.get('/a')).rejects.toThrow('Try again in 10 minutes')
  await expect(spotify.get('/b')).rejects.toMatchObject({ status: 429 })
  expect(answers).toHaveBeenCalledTimes(1)
})

test('passes on Spotify’s message, and accepts a command with no JSON in its answer', async () => {
  answers.mockReturnValueOnce(json(403, { error: { message: 'Premium required' } }))
  await expect(client().put('/me/player/play')).rejects.toMatchObject({ status: 403, message: 'Premium required' })
  answers.mockReturnValueOnce(new Response('OK then', { status: 200 }))
  await expect(client().put('/me/player/play')).resolves.toBeUndefined()
})

test('sends at most four requests at a time', async () => {
  let running = 0
  let most = 0
  vi.stubGlobal('fetch', async () => {
    most = Math.max(most, ++running)
    await new Promise((done) => setTimeout(done, 10))
    running--
    return json(200, null)
  })
  const spotify = client()
  const all = Promise.all(Array.from({ length: 11 }, () => spotify.get('/x')))
  await vi.advanceTimersByTimeAsync(100)
  await all
  expect(most).toBe(4)
})
