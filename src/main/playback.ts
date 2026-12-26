import { EventEmitter } from 'node:events'
import { type Device, NOTHING_PLAYING, type Playback, type PlayRequest, type Repeat, type Transport } from '@shared/types'
import { AppError } from './errors'
import type { Soloist } from './soloist'
import type { SpotifyClient } from './spotify/client'
import { type RawTrack, track } from './spotify/convert'

interface RawDevice {
  id?: string | null
  name?: string
  is_active?: boolean
  volume_percent?: number | null
}
interface RawPlayback {
  device?: RawDevice
  item?: RawTrack | null
  is_playing?: boolean
  progress_ms?: number | null
  context?: { uri?: string } | null
  shuffle_state?: boolean
  repeat_state?: Repeat
}

const POLL = 10_000
/** Spotify needs a moment before a command shows in its state. */
const SETTLE = 700

/**
 * One playback state and one set of controls over two very different players:
 * Soloist on this computer, which answers instantly over a local socket, and
 * any other Spotify Connect device, which is polled through the Web API.
 * Like every Spotify client, commands go to whichever device is active.
 */
export class PlaybackController extends EventEmitter<{ playback: [Playback] }> {
  #client: SpotifyClient
  #soloist: Soloist
  #remote: Playback = NOTHING_PLAYING
  #timer: NodeJS.Timeout | undefined
  /** Poll only while someone is looking and signed in. */
  #watching = false
  #polls = 0
  /** This computer's Connect id, once Spotify has listed it. */
  #localId: string | null = null

  constructor(client: SpotifyClient, soloist: Soloist) {
    super()
    this.#client = client
    this.#soloist = soloist
    soloist.on('playback', (playback) => {
      if (playback.source === 'local') this.#remote = NOTHING_PLAYING
      this.emit('playback', this.current)
      // The account may have moved to another device.
      if (playback.source === 'none' && this.#watching) this.#schedule(SETTLE)
    })
  }

  get current(): Playback {
    return this.#soloist.playback.source === 'local' ? this.#soloist.playback : this.#remote
  }

  watch(on: boolean) {
    if (on === this.#watching) return
    this.#watching = on
    if (on) void this.#poll()
    else clearTimeout(this.#timer)
  }

  reset() {
    this.watch(false)
    this.#polls++
    this.#setRemote(NOTHING_PLAYING)
  }

  async play(request: PlayRequest) {
    if ('uris' in request) {
      if (request.ordered && this.current.shuffle) await this.transport({ type: 'shuffle', on: false })
      await this.#start({ uris: request.uris })
    } else {
      const offset = request.trackUri ? { offset: { uri: request.trackUri } } : {}
      await this.#start({ context_uri: request.contextUri, ...offset })
    }
    this.#schedule(SETTLE)
  }

  async transport(command: Transport) {
    if (this.current.source === 'local') this.#local(command)
    else {
      await this.#web(command)
      this.#schedule(SETTLE)
    }
  }

  async devices(): Promise<Device[]> {
    const { devices } = await this.#client.get<{ devices?: RawDevice[] }>('/me/player/devices')
    const localId = await this.#soloist.deviceId()
    return (devices ?? [])
      .filter((device) => device.id)
      .map((device) => ({
        id: device.id!,
        name: device.name ?? 'Unnamed device',
        active: device.is_active ?? false,
        local: device.id === localId || device.name === this.#soloist.deviceName,
      }))
  }

  async transfer(deviceId: string) {
    await this.#client.put('/me/player', {}, { device_ids: [deviceId], play: this.current.playing })
    this.#schedule(SETTLE)
  }

  /**
   * Starts go through the Web API even for this computer: Soloist's own `play`
   * cannot start a playlist at a chosen song.
   */
  async #start(body?: unknown) {
    if (this.current.source === 'remote') return this.#client.put('/me/player/play', {}, body)
    const cached = this.#localId !== null
    try {
      await this.#client.put('/me/player/play', { device_id: await this.#localDevice() }, body)
    } catch (error) {
      if (!cached || !(error instanceof AppError) || error.status !== 404) throw error
      // Pairing again gives this computer a new id.
      this.#localId = null
      await this.#client.put('/me/player/play', { device_id: await this.#localDevice() }, body)
    }
  }

  async #localDevice(): Promise<string> {
    if (!this.#soloist.ready) throw new AppError('Set up playback on this computer, or start Spotify on another device.')
    if (this.#localId) return this.#localId
    const local = (await this.devices()).find((device) => device.local)
    if (!local) throw new AppError('Spotify does not list this computer yet. Try again in a few seconds.')
    return (this.#localId = local.id)
  }

  #local(command: Transport) {
    const send = this.#soloist.send.bind(this.#soloist)
    switch (command.type) {
      case 'resume':
        return send('play')
      case 'pause':
        return send('pause')
      case 'next':
        return send('skip_next')
      case 'previous':
        return send('skip_prev')
      case 'seek':
        return send('seek', { position_ms: Math.round(command.positionMs) })
      case 'volume':
        return send('set_volume', { volume: Math.round(command.volume) })
      case 'shuffle':
        return send('set_shuffle', { enabled: command.on })
      case 'repeat':
        // Turn the other mode off first: Soloist keeps them as two switches.
        if (command.mode === 'track') {
          send('set_repeat_context', { enabled: false })
          return send('set_repeat_track', { enabled: true })
        }
        send('set_repeat_track', { enabled: false })
        return send('set_repeat_context', { enabled: command.mode === 'context' })
    }
  }

  async #web(command: Transport) {
    const put = (path: string, query?: Record<string, string | number>) => this.#client.put(`/me/player${path}`, query)
    const post = (path: string) => this.#client.post(`/me/player${path}`)
    switch (command.type) {
      case 'resume':
        return this.#start()
      case 'pause':
        return put('/pause')
      case 'next':
        return post('/next')
      case 'previous':
        return post('/previous')
      case 'seek':
        return put('/seek', { position_ms: Math.round(command.positionMs) })
      case 'volume':
        return put('/volume', { volume_percent: Math.round(command.volume) })
      case 'shuffle':
        return put('/shuffle', { state: String(command.on) })
      case 'repeat':
        return put('/repeat', { state: command.mode })
    }
  }

  #schedule(ms: number) {
    clearTimeout(this.#timer)
    if (this.#watching) this.#timer = setTimeout(() => void this.#poll(), ms)
  }

  async #poll() {
    clearTimeout(this.#timer)
    const poll = ++this.#polls
    // Soloist pushes its own state; polling would only add a stale copy.
    if (this.#soloist.playback.source !== 'local') {
      try {
        const raw = await this.#client.get<RawPlayback | null>('/me/player', { additional_types: 'track,episode' })
        if (poll !== this.#polls) return
        this.#setRemote(toPlayback(raw))
      } catch {
        // Keep showing the last known state; the next poll tries again.
        if (poll !== this.#polls) return
      }
    }
    this.#schedule(untilNextPoll(this.#remote))
  }

  #setRemote(playback: Playback) {
    this.#remote = playback
    if (this.#soloist.playback.source !== 'local') this.emit('playback', this.current)
  }
}

/** Sooner than usual when the song is about to end. */
function untilNextPoll({ playing, track, positionMs }: Playback) {
  if (!playing || !track) return POLL
  return Math.max(SETTLE, Math.min(POLL, track.durationMs - positionMs + SETTLE))
}

export function toPlayback(raw: RawPlayback | null, now = Date.now()): Playback {
  if (!raw?.device) return NOTHING_PLAYING
  return {
    source: 'remote',
    deviceName: raw.device.name ?? '',
    playing: raw.is_playing ?? false,
    track: track(raw.item),
    contextUri: raw.context?.uri ?? null,
    positionMs: raw.progress_ms ?? 0,
    at: now,
    volume: raw.device.volume_percent ?? 50,
    shuffle: raw.shuffle_state ?? false,
    repeat: raw.repeat_state ?? 'off',
  }
}
