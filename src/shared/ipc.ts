import type {
  Album,
  Artist,
  AuthStatus,
  Device,
  Lyrics,
  Page,
  Playback,
  PlayerStatus,
  Playlist,
  PlayRequest,
  SearchResults,
  Skip,
  Track,
  Transport,
} from './types'

/**
 * Everything the window can ask the main process to do. Add a line here and
 * TypeScript asks for the handler in main/index.ts.
 */
export interface Commands {
  'auth.status': () => AuthStatus
  'auth.signIn': (clientId: string) => void
  'auth.cancel': () => void
  'auth.signOut': () => void

  'player.status': () => PlayerStatus
  'player.setKey': (key: string) => void
  'player.retry': () => void

  'playback.get': () => Playback
  'playback.play': (request: PlayRequest) => void
  'playback.transport': (command: Transport) => void
  /** What plays after this song, the next one first. */
  'playback.queue': () => Track[]
  'playback.devices': () => Device[]
  'playback.transfer': (deviceId: string) => void

  'library.playlists': () => Playlist[]
  'library.liked': (offset: number) => Page<Track>
  'library.contains': (uri: string) => boolean
  'library.save': (uri: string, saved: boolean) => void
  'library.recent': () => Track[]
  'library.topTracks': (range: TimeRange) => Track[]

  'catalog.playlist': (id: string) => Playlist
  'catalog.playlistTracks': (id: string, offset: number) => Page<Track>
  'catalog.album': (id: string) => { album: Album; tracks: Track[] }
  'catalog.artist': (id: string) => { artist: Artist; albums: Album[] }
  'catalog.search': (query: string) => SearchResults

  /** Null when nobody has written them down. */
  'lyrics.get': (track: Track) => Lyrics | null

  'app.openExternal': (link: ExternalLink) => void
  /** The cover view is dark in either theme, and so are the window buttons over it. */
  'app.coverOpen': (open: boolean) => void
}

export type TimeRange = 'short_term' | 'medium_term' | 'long_term'

/** The window names a link instead of sending a URL, so it cannot open arbitrary ones. */
export const EXTERNAL_LINKS = {
  dashboard: 'https://developer.spotify.com/dashboard',
  soloistKey: 'https://developer.spotify.com/dashboard/soloist',
} as const
export type ExternalLink = keyof typeof EXTERNAL_LINKS

/** What the main process pushes to the window. */
export interface Events {
  auth: AuthStatus
  player: PlayerStatus
  playback: Playback
  /** Another song may be next. The window asks for the queue only while it shows it. */
  queue: null
  /** Sent when it is asked for, by a button or a media key, before the song has changed. */
  skip: Skip
}

/** Electron flattens thrown errors to a string, so failures travel as values. */
export type Reply<T> = { ok: true; value: T } | { ok: false; status: number; message: string }

export interface Bridge {
  invoke(command: string, ...args: unknown[]): Promise<Reply<unknown>>
  on(event: string, listener: (payload: unknown) => void): () => void
}
