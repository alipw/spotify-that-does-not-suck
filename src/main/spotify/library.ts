import type { TimeRange } from '@shared/ipc'
import type { Album, Artist, Page, Playlist, SearchResults, Track } from '@shared/types'
import { AppError } from '../errors'
import type { SpotifyClient } from './client'
import * as convert from './convert'
import type { RawAlbum, RawArtist, RawPage, RawPlaylist, RawTrack } from './convert'

/** Personal apps get at most ten results here; asking for more is an error. */
const DEV_MODE_LIMIT = 10

/** Reads and edits of the account's library and Spotify's catalogue. */
export class Library {
  #client: SpotifyClient
  constructor(client: SpotifyClient) {
    this.#client = client
  }

  async playlists(): Promise<Playlist[]> {
    const all: Playlist[] = []
    let offset: number | null = 0
    while (offset !== null) {
      const raw: RawPage<RawPlaylist> = await this.#client.get('/me/playlists', { limit: 50, offset })
      const page: Page<Playlist> = convert.page(raw, convert.playlist)
      all.push(...page.items)
      offset = page.next
    }
    return all
  }

  async liked(offset: number): Promise<Page<Track>> {
    const raw = await this.#client.get<RawPage<{ track?: RawTrack }>>('/me/tracks', { limit: 50, offset })
    return convert.page(raw, (row) => convert.track(row?.track))
  }

  async contains(uri: string): Promise<boolean> {
    return (await this.#client.get<boolean[]>('/me/library/contains', { uris: uri }))[0] ?? false
  }

  async save(uri: string, saved: boolean) {
    await (saved ? this.#client.put('/me/library', { uris: uri }) : this.#client.delete('/me/library', { uris: uri }))
  }

  async recent(): Promise<Track[]> {
    const raw = await this.#client.get<RawPage<{ track?: RawTrack }>>('/me/player/recently-played', { limit: 50 })
    const seen = new Set<string>()
    return convert
      .list(raw.items, (row) => convert.track(row?.track))
      .filter((track) => !seen.has(track.uri) && seen.add(track.uri))
  }

  async topTracks(range: TimeRange): Promise<Track[]> {
    const raw = await this.#client.get<RawPage<RawTrack>>('/me/top/tracks', { limit: 50, time_range: range })
    return convert.list(raw.items, (row) => convert.track(row))
  }

  async playlist(id: string): Promise<Playlist> {
    return found(convert.playlist(await this.#client.get<RawPlaylist>(`/playlists/${encodeURIComponent(id)}`)))
  }

  async playlistTracks(id: string, offset: number): Promise<Page<Track>> {
    const raw = await this.#client.get<RawPage<{ item?: RawTrack; track?: RawTrack }>>(
      `/playlists/${encodeURIComponent(id)}/items`,
      { limit: 50, offset, additional_types: 'track,episode' },
    )
    return convert.page(raw, (row) => convert.track(row?.item ?? row?.track))
  }

  async album(id: string): Promise<{ album: Album; tracks: Track[] }> {
    const path = `/albums/${encodeURIComponent(id)}`
    const raw = await this.#client.get<RawAlbum & { tracks?: RawPage<RawTrack> }>(path)
    const album = found(convert.album(raw))
    let page = convert.page(raw.tracks ?? {}, (row) => convert.track(row, album))
    const tracks = page.items
    while (page.next !== null) {
      const more = await this.#client.get<RawPage<RawTrack>>(`${path}/tracks`, { limit: 50, offset: page.next })
      page = convert.page(more, (row) => convert.track(row, album))
      tracks.push(...page.items)
    }
    return { album, tracks }
  }

  async artist(id: string): Promise<{ artist: Artist; albums: Album[] }> {
    const path = `/artists/${encodeURIComponent(id)}`
    const [artist, albums] = await Promise.all([
      this.#client.get<RawArtist>(path),
      this.#client.get<RawPage<RawAlbum>>(`${path}/albums`, { include_groups: 'album,single', limit: DEV_MODE_LIMIT }),
    ])
    return { artist: found(convert.artist(artist)), albums: convert.list(albums.items, convert.album) }
  }

  async search(query: string): Promise<SearchResults> {
    const raw = await this.#client.get<{
      tracks?: RawPage<RawTrack>
      albums?: RawPage<RawAlbum>
      artists?: RawPage<RawArtist>
      playlists?: RawPage<RawPlaylist>
    }>('/search', { q: query, type: 'track,album,artist,playlist', limit: DEV_MODE_LIMIT })
    return {
      tracks: convert.list(raw.tracks?.items, (row) => convert.track(row)),
      albums: convert.list(raw.albums?.items, convert.album),
      artists: convert.list(raw.artists?.items, convert.artist),
      playlists: convert.list(raw.playlists?.items, convert.playlist),
    }
  }
}

function found<T>(value: T | null): T {
  if (value === null) throw new AppError('Spotify has nothing at this address.', 404)
  return value
}
