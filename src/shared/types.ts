/** The app's own shapes. Spotify's JSON is converted to these in main/spotify/convert.ts. */

export interface Cover {
  /** Smallest image that is still sharp in a list row. */
  small: string
  large: string
  /** The largest there is. */
  full: string
}

export interface Ref {
  id: string
  name: string
}

export interface Track {
  uri: string
  name: string
  durationMs: number
  explicit: boolean
  playable: boolean
  artists: Ref[]
  album: Ref | null
  cover: Cover | null
  /** Same recording on different releases shares this. */
  isrc: string | null
}

export interface LyricLine {
  /** When it is sung. Zero throughout when the lyrics are not synced. */
  atMs: number
  /** Empty where only music plays. */
  text: string
}

export interface Lyrics {
  synced: boolean
  lines: LyricLine[]
}

export interface Album {
  id: string
  uri: string
  name: string
  artists: Ref[]
  year: string | null
  cover: Cover | null
}

export interface Artist {
  id: string
  uri: string
  name: string
  cover: Cover | null
}

export interface Playlist {
  id: string
  uri: string
  name: string
  owner: string
  total: number | null
  cover: Cover | null
}

export interface Page<T> {
  items: T[]
  total: number
  /** Offset of the next page, or null at the end. */
  next: number | null
}

export interface SearchResults {
  tracks: Track[]
  albums: Album[]
  artists: Artist[]
  playlists: Playlist[]
}

export interface Device {
  id: string
  name: string
  active: boolean
  /** The player this app runs. */
  local: boolean
}

export type AuthStatus =
  | { state: 'signed-out'; clientId: string; error?: string }
  | { state: 'waiting' }
  | { state: 'signed-in' }

/** The Soloist process that makes this computer play music. */
export type PlayerStatus =
  | { state: 'unsupported' }
  | { state: 'needs-key' }
  | { state: 'downloading'; percent: number }
  | { state: 'starting' }
  | { state: 'pairing'; deviceName: string }
  | { state: 'ready'; deviceName: string }
  | { state: 'failed'; message: string }

export type Repeat = 'off' | 'context' | 'track'

export interface Playback {
  /** `local` is this computer, `remote` is another Spotify Connect device. */
  source: 'none' | 'local' | 'remote'
  deviceName: string
  playing: boolean
  track: Track | null
  contextUri: string | null
  /** Position at the wall-clock time `at`; add elapsed time while playing. */
  positionMs: number
  at: number
  volume: number
  shuffle: boolean
  repeat: Repeat
}

export const NOTHING_PLAYING: Playback = {
  source: 'none',
  deviceName: '',
  playing: false,
  track: null,
  contextUri: null,
  positionMs: 0,
  at: 0,
  volume: 50,
  shuffle: false,
  repeat: 'off',
}

/** Where the song is now. */
export const positionAt = (state: Playback, now = Date.now()) =>
  Math.min(state.positionMs + (state.playing ? now - state.at : 0), state.track?.durationMs ?? 0)

export type PlayRequest =
  /** A playlist, album or artist, optionally from one of its tracks. */
  | { contextUri: string; trackUri?: string }
  /** Loose tracks. `ordered` turns shuffle off first so they play as listed. */
  | { uris: string[]; ordered?: boolean }

export type Skip = 'next' | 'previous'

export type Transport =
  | { type: 'resume' }
  | { type: 'pause' }
  /** Goes this many songs ahead, or one. */
  | { type: 'next'; songs?: number }
  | { type: 'previous' }
  | { type: 'seek'; positionMs: number }
  | { type: 'volume'; volume: number }
  | { type: 'shuffle'; on: boolean }
  | { type: 'repeat'; mode: Repeat }
