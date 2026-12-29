import { EventEmitter } from 'node:events'
import {
  type Device,
  NOTHING_PLAYING,
  type Playback,
  type PlayRequest,
  positionAt,
  type Repeat,
  type Skip,
  type Track,
  type Transport,
} from '@shared/types'
import { AppError } from './errors'
import type { Soloist } from './soloist'
import type { SpotifyClient } from './spotify/client'
import { list, type RawTrack, track } from './spotify/convert'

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
interface RawQueue {
  currently_playing?: RawTrack | null
  queue?: (RawTrack | null)[] | null
}

const POLL = 10_000
/** Spotify needs a moment before a command shows in its state. */
const SETTLE = 700
/** Spotify can take a while to notice this computer, so starts are retried after each of these. */
const RETRIES = [300, 700, 1000, 1500, 2000, 2500, 3000, 4000]
/** A paired player may report itself logged out for a moment while it starts. */
const PAIRING_GRACE = 4000
/** Longer than Soloist takes to get to the next song. */
const SKIP_TIMEOUT = 1000

/** What `/me/player/play` should start. Nothing means resume. */
interface Start {
  uris?: string[]
  context_uri?: string
  offset?: { uri: string }
}

/**
 * One playback state and one set of controls over two very different players:
 * Soloist on this computer, which answers instantly over a local socket, and
 * any other Spotify Connect device, which is polled through the Web API.
 * Like every Spotify client, commands go to whichever device is active.
 */
export class PlaybackController extends EventEmitter<{ playback: [Playback]; queue: []; skip: [Skip] }> {
  #client: SpotifyClient
  #soloist: Soloist
  #remote: Playback = NOTHING_PLAYING
  #timer: NodeJS.Timeout | undefined
  /** Poll only while someone is looking and signed in. */
  #watching = false
  #polls = 0
  /** This computer's Connect id, once Spotify has listed it. */
  #localId: string | null = null
  /** Bumped by every start and cancel; an older start that is still retrying gives up. */
  #starts = 0
  #starting: Promise<void> | null = null
  /** Going several songs ahead. The songs on the way are not shown. */
  #jumping = false
  /** What the queue followed from when it was last announced. */
  #queueOf = ''

  constructor(client: SpotifyClient, soloist: Soloist) {
    super()
    this.#client = client
    this.#soloist = soloist
    soloist.on('playback', (playback) => {
      if (playback.source === 'local') this.#remote = NOTHING_PLAYING
      this.#announce()
      // The account may have moved to another device.
      if (playback.source === 'none' && this.#watching) this.#schedule(SETTLE)
    })
    soloist.on('queue', () => {
      if (this.current.source === 'local' && !this.#jumping) this.emit('queue')
    })
  }

  get current(): Playback {
    return this.#soloist.playback.source === 'local' ? this.#soloist.playback : this.#remote
  }

  /** What plays after this song, the next one first. */
  async queue(): Promise<Track[]> {
    if (this.current.source === 'local') return this.#soloist.queue
    if (this.current.source === 'none') return []
    return toQueue(await this.#client.get<RawQueue | null>('/me/player/queue'))
  }

  watch(on: boolean) {
    if (on === this.#watching) return
    this.#watching = on
    if (on) void this.#poll()
    else clearTimeout(this.#timer)
  }

  reset() {
    this.watch(false)
    clearTimeout(this.#timer)
    this.#cancelStart()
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
    if (command.type === 'next' && this.#jumping) return
    if (command.type === 'next' || command.type === 'previous') this.emit('skip', command.type)
    if (this.#starting) {
      // Music is already on its way.
      if (command.type === 'resume') return this.#starting
      if (command.type === 'pause') {
        this.#cancelStart()
        if (this.current.source === 'none') return
      }
    }
    if (command.type === 'next' && command.songs && command.songs > 1) await this.#jump(command.songs)
    else if (this.current.source === 'local') this.#local(command)
    else {
      await this.#web(command)
      if ((command.type === 'resume' || command.type === 'pause') && this.#remote.source === 'remote') {
        const now = Date.now()
        const positionMs = positionAt(this.#remote, now)
        this.#setRemote({ ...this.#remote, playing: command.type === 'resume', positionMs, at: now })
      }
      // Media keys work while the window is hidden, and the desktop shows what they did.
      this.#schedule(SETTLE, true)
    }
  }

  /** The play/pause key. */
  async toggle() {
    // Nobody was watching, so another device may have been started or stopped since.
    if (!this.#watching && !this.#starting && this.current.source !== 'local') await this.#poll()
    await this.transport({ type: this.#starting || this.current.playing ? 'pause' : 'resume' })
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
    this.#cancelStart()
    await this.#client.put('/me/player', {}, { device_ids: [deviceId], play: this.current.playing })
    this.#schedule(SETTLE)
  }

  /** Neither player can go straight to a song in its queue without losing the rest of it, so this skips there. */
  async #jump(songs: number) {
    const { source } = this.current
    this.#jumping = true
    try {
      for (let i = 0; i < songs && this.current.source === source; i++) {
        if (source !== 'local') await this.#web({ type: 'next' })
        else {
          const from = this.current.track?.uri
          this.#local({ type: 'next' })
          // The same song twice in a row looks like no change, so this does not wait for ever.
          for (let waited = 0; waited < SKIP_TIMEOUT && this.current.track?.uri === from; waited += 20) await sleep(20)
        }
      }
    } finally {
      this.#jumping = false
      this.#announce()
      if (source === 'local') this.emit('queue')
      else this.#schedule(SETTLE, true)
    }
  }

  #start(body?: Start): Promise<void> {
    const starting = this.#keepStarting(++this.#starts, body).finally(() => {
      if (this.#starting === starting) this.#starting = null
    })
    return (this.#starting = starting)
  }

  #cancelStart() {
    this.#starts++
    this.#starting = null
  }

  /**
   * Starts go through the Web API even for this computer: Soloist's own `play`
   * cannot start a playlist at a chosen song. Spotify often does not know this
   * computer yet, or has forgotten it, so that is never treated as a failure:
   * wake the device, try again, and in the end have Soloist play by itself.
   */
  async #keepStarting(start: number, body?: Start): Promise<void> {
    const cancelled = () => start !== this.#starts
    for (const delay of [...RETRIES, null]) {
      const remote = this.current.source === 'remote'
      if (!remote) await this.#untilReady(cancelled)
      if (cancelled()) return
      try {
        const query = remote ? {} : { device_id: await this.#localDevice() }
        if (cancelled()) return
        await this.#client.put('/me/player/play', query, body)
        return
      } catch (error) {
        if (cancelled()) return
        const status = error instanceof AppError ? error.status : 0
        if (status !== 404 && (remote || status < 500)) throw error
        // The other device has gone, so the music starts here instead.
        if (remote) this.#setRemote(NOTHING_PLAYING)
        else if (status === 404) {
          this.#localId = null
          this.#wake()
        }
      }
      if (delay !== null) await sleep(delay)
      if (cancelled()) return
    }
    await this.#startDirectly(cancelled, body)
  }

  /** Waits for the player on this computer while it starts. Throws if only the person can get it going. */
  async #untilReady(cancelled: () => boolean) {
    if (this.#soloist.status.state === 'failed') await this.#soloist.start()
    for (let pairing = 0; !cancelled(); await sleep(200)) {
      const { status } = this.#soloist
      if (status.state === 'ready') return
      if (status.state === 'failed') throw new AppError(status.message)
      // Soloist limits how long these take.
      if (status.state === 'starting' || status.state === 'downloading') continue
      if (status.state === 'pairing' && (pairing += 200) <= PAIRING_GRACE) continue
      throw new AppError('Set up playback on this computer, or start Spotify on another device.')
    }
  }

  /** This computer's id: as Spotify lists it, or else the one Soloist keeps, which may work already. */
  async #localDevice(): Promise<string> {
    if (this.#localId) return this.#localId
    const listed = (await this.devices()).find((device) => device.local)
    if (listed) return (this.#localId = listed.id)
    const id = await this.#soloist.deviceId()
    if (!id) throw new AppError('This computer has no device id yet.', 404)
    return id
  }

  /** Has Soloist announce this computer to Spotify as the active device. */
  #wake() {
    try {
      this.#soloist.send('activate')
    } catch {
      // Its socket is reconnecting; the next try wakes it.
    }
  }

  /** Without the Web API: the chosen song plays, but not the rest of its playlist. */
  async #startDirectly(cancelled: () => boolean, body: Start = {}) {
    const [first, ...rest] = body.uris ?? [body.offset?.uri ?? body.context_uri]
    this.#soloist.send('play', first ? { uri: first } : {})
    for (const uri of rest) this.#soloist.send('add_to_queue', { uri })
    for (let waited = 0; waited < 5000; waited += 200) {
      if (cancelled() || (this.current.source === 'local' && this.current.playing)) return
      await sleep(200)
    }
    if (!cancelled()) throw new AppError('Spotify is not responding, so the music could not start.')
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

  /** `anyway` polls even when nobody is watching. */
  #schedule(ms: number, anyway = false) {
    clearTimeout(this.#timer)
    if (this.#watching || anyway) this.#timer = setTimeout(() => void this.#poll(), ms)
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
    if (this.#soloist.playback.source !== 'local') this.#announce()
  }

  #announce() {
    if (this.#jumping) return
    this.emit('playback', this.current)
    // Soloist says when its queue changes. For other devices, these are the signs of it.
    const { source, deviceName, track, contextUri, shuffle, repeat } = this.current
    const queueOf = [source, deviceName, track?.uri, contextUri, shuffle, repeat].join()
    if (queueOf !== this.#queueOf) this.emit('queue')
    this.#queueOf = queueOf
  }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

/** Sooner than usual when the song is about to end. */
function untilNextPoll({ playing, track, positionMs }: Playback) {
  if (!playing || !track) return POLL
  return Math.max(SETTLE, Math.min(POLL, track.durationMs - positionMs + SETTLE))
}

export function toQueue(raw: RawQueue | null): Track[] {
  const tracks = list(raw?.queue, (item) => track(item))
  // With nothing left to play, Spotify repeats the current song to fill the list.
  return tracks.every(({ uri }) => uri === raw?.currently_playing?.uri) ? [] : tracks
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
