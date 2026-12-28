import { interface as service, sessionBus, Variant } from '@jellybrick/dbus-next'
import { type Playback, positionAt, type Repeat, type Transport } from '@shared/types'
import { AppError } from './errors'

const PATH = '/org/mpris/MediaPlayer2'
const LOOP: Record<Repeat, string> = { off: 'None', context: 'Playlist', track: 'Track' }
/** A difference in position this large is a jump, not a clock that runs a little off. */
const JUMP = 1000

export interface Controls {
  current(): Playback
  transport(command: Transport): Promise<void>
  toggle(): Promise<void>
  raise(): void
  quit(): void
}

/** MPRIS counts in microseconds. */
const micros = (ms: number) => Math.round(ms) * 1000

/** MPRIS wants an object path, which allows only these characters. */
const trackPath = (uri: string) => `/app/track/${uri.replace(/\W/g, '_')}`

/** Everything about the player that desktops are told when it changes. */
export function describe({ source, playing, track, volume, shuffle, repeat }: Playback) {
  const active = source !== 'none'
  return {
    PlaybackStatus: !track ? 'Stopped' : playing ? 'Playing' : 'Paused',
    LoopStatus: LOOP[repeat],
    Shuffle: shuffle,
    Volume: volume / 100,
    CanGoNext: active,
    CanGoPrevious: active,
    CanSeek: active && !!track,
    Metadata: track
      ? {
          'mpris:trackid': new Variant('o', trackPath(track.uri)),
          'mpris:length': new Variant('x', micros(track.durationMs)),
          'xesam:title': new Variant('s', track.name),
          'xesam:artist': new Variant('as', track.artists.map((artist) => artist.name)),
          ...(track.album && { 'xesam:album': new Variant('s', track.album.name) }),
          ...(track.cover && { 'mpris:artUrl': new Variant('s', track.cover.large) }),
        }
      : {},
  }
}

/** Whether the position moved other than by playing on. Desktops run their own clock and must be told. */
export function jumped(before: Playback, after: Playback, now = Date.now()) {
  const expected = before.track?.uri === after.track?.uri ? positionAt(before, now) : 0
  return Math.abs(positionAt(after, now) - expected) > JUMP
}

class Exported extends service.Interface {
  constructor(name: string) {
    super(name)
    // As of 0.11.4 the library sets these to undefined here, hiding what configureMembers put on the prototype.
    delete this.$properties
    delete this.$methods
    delete this.$signals
  }
}

class Root extends Exported {
  readonly CanQuit = true
  readonly CanRaise = true
  readonly HasTrackList = false
  readonly Identity = 'Spotify that does not suck'
  readonly DesktopEntry = 'spotify-that-does-not-suck'
  readonly SupportedUriSchemes: string[] = []
  readonly SupportedMimeTypes: string[] = []
  #controls: Controls

  constructor(controls: Controls) {
    super('org.mpris.MediaPlayer2')
    this.#controls = controls
  }
  Raise() {
    this.#controls.raise()
  }
  Quit() {
    this.#controls.quit()
  }
}
Root.configureMembers({
  properties: {
    CanQuit: { signature: 'b', access: 'read' },
    CanRaise: { signature: 'b', access: 'read' },
    HasTrackList: { signature: 'b', access: 'read' },
    Identity: { signature: 's', access: 'read' },
    DesktopEntry: { signature: 's', access: 'read' },
    SupportedUriSchemes: { signature: 'as', access: 'read' },
    SupportedMimeTypes: { signature: 'as', access: 'read' },
  },
  methods: { Raise: {}, Quit: {} },
})

class Player extends Exported {
  readonly Rate = 1
  readonly MinimumRate = 1
  readonly MaximumRate = 1
  readonly CanPlay = true
  readonly CanPause = true
  readonly CanControl = true
  #controls: Controls
  #told: Playback

  constructor(controls: Controls) {
    super('org.mpris.MediaPlayer2.Player')
    this.#controls = controls
    this.#told = controls.current()
  }

  update(playback: Playback) {
    const before = this.#told
    this.#told = playback
    const old: Record<string, unknown> = describe(before)
    const changed = Object.entries(describe(playback)).filter(
      ([name, value]) => JSON.stringify(value) !== JSON.stringify(old[name]),
    )
    if (changed.length) service.Interface.emitPropertiesChanged(this, Object.fromEntries(changed))
    if (jumped(before, playback)) this.Seeked()
  }

  get PlaybackStatus() {
    return describe(this.#told).PlaybackStatus
  }
  get Metadata() {
    return describe(this.#told).Metadata
  }
  get CanGoNext() {
    return describe(this.#told).CanGoNext
  }
  get CanGoPrevious() {
    return describe(this.#told).CanGoPrevious
  }
  get CanSeek() {
    return describe(this.#told).CanSeek
  }
  get Position() {
    return micros(positionAt(this.#told))
  }
  get LoopStatus() {
    return describe(this.#told).LoopStatus
  }
  set LoopStatus(status: string) {
    const mode = (Object.keys(LOOP) as Repeat[]).find((key) => LOOP[key] === status)
    if (mode) this.#run({ type: 'repeat', mode })
  }
  get Shuffle() {
    return this.#told.shuffle
  }
  set Shuffle(on: boolean) {
    this.#run({ type: 'shuffle', on })
  }
  get Volume() {
    return describe(this.#told).Volume
  }
  set Volume(volume: number) {
    this.#run({ type: 'volume', volume: Math.min(Math.max(volume, 0), 1) * 100 })
  }

  PlayPause() {
    void this.#controls.toggle().catch(report)
  }
  Play() {
    this.#run({ type: 'resume' })
  }
  Pause() {
    this.#run({ type: 'pause' })
  }
  Stop() {
    this.#run({ type: 'pause' })
  }
  Next() {
    this.#run({ type: 'next' })
  }
  Previous() {
    this.#run({ type: 'previous' })
  }
  Seek(offset: bigint) {
    const { track } = this.#told
    if (!track) return
    const positionMs = Math.max(positionAt(this.#told) + Number(offset) / 1000, 0)
    this.#run(positionMs > track.durationMs ? { type: 'next' } : { type: 'seek', positionMs })
  }
  SetPosition(path: string, position: bigint) {
    const { track } = this.#told
    const positionMs = Number(position) / 1000
    // The song may have changed since the desktop looked.
    if (!track || path !== trackPath(track.uri) || positionMs < 0 || positionMs > track.durationMs) return
    this.#run({ type: 'seek', positionMs })
  }
  /** A signal: calling it announces the position. */
  Seeked() {
    return this.Position
  }

  #run(command: Transport) {
    void this.#controls.transport(command).catch(report)
  }
}
Player.configureMembers({
  properties: {
    PlaybackStatus: { signature: 's', access: 'read' },
    LoopStatus: { signature: 's' },
    Rate: { signature: 'd', access: 'read' },
    MinimumRate: { signature: 'd', access: 'read' },
    MaximumRate: { signature: 'd', access: 'read' },
    Shuffle: { signature: 'b' },
    Volume: { signature: 'd' },
    Metadata: { signature: 'a{sv}', access: 'read' },
    Position: { signature: 'x', access: 'read' },
    CanGoNext: { signature: 'b', access: 'read' },
    CanGoPrevious: { signature: 'b', access: 'read' },
    CanPlay: { signature: 'b', access: 'read' },
    CanPause: { signature: 'b', access: 'read' },
    CanSeek: { signature: 'b', access: 'read' },
    CanControl: { signature: 'b', access: 'read' },
  },
  methods: {
    PlayPause: {},
    Play: {},
    Pause: {},
    Stop: {},
    Next: {},
    Previous: {},
    Seek: { inSignature: 'x' },
    SetPosition: { inSignature: 'ox' },
  },
  signals: { Seeked: { signature: 'x' } },
})

/** Nobody is looking at the window, so there is nowhere to show it. */
const report = (error: unknown) => {
  if (!(error instanceof AppError)) console.error('mpris', error)
}

/**
 * Puts the player on the Linux desktop's media controls: media keys, the panel
 * and the lock screen. Chromium only does this for sound it plays itself, and
 * here the sound comes from Soloist. Returns what to call when playback changes.
 */
export function mpris(controls: Controls): (playback: Playback) => void {
  try {
    const bus = sessionBus()
    // A desktop without a session bus has no media controls either.
    bus.on('error' as 'connect', (...error: unknown[]) => console.error('mpris', ...error))
    const player = new Player(controls)
    bus.export(PATH, new Root(controls))
    bus.export(PATH, player)
    // The number lets `pnpm demo` run beside the installed app.
    bus.requestName(`org.mpris.MediaPlayer2.spotify_that_does_not_suck.instance${process.pid}`).catch(report)
    return (playback) => {
      try {
        player.update(playback)
      } catch (error) {
        // Never worth stopping the music for.
        report(error)
      }
    }
  } catch (error) {
    report(error)
    return () => {}
  }
}
