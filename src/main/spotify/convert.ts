import type { Album, Artist, Cover, Page, Playlist, Ref, Track } from '@shared/types'

/**
 * Spotify's JSON to ours. Spotify drops, nulls and renames fields without
 * notice, so everything here is optional and a missing one becomes a blank.
 */
type Maybe<T> = T | null | undefined

export interface RawImage {
  url: string
  width?: Maybe<number>
}
interface RawRef {
  id?: Maybe<string>
  name?: Maybe<string>
}
export interface RawAlbum extends RawRef {
  uri?: string
  images?: Maybe<RawImage[]>
  artists?: Maybe<RawRef[]>
  release_date?: Maybe<string>
}
export interface RawArtist extends RawRef {
  uri?: string
  images?: Maybe<RawImage[]>
}
export interface RawTrack extends RawRef {
  type?: string
  uri?: string
  duration_ms?: number
  explicit?: boolean
  is_playable?: boolean
  is_local?: boolean
  artists?: Maybe<RawRef[]>
  album?: Maybe<RawAlbum>
  external_ids?: Maybe<{ isrc?: string }>
  /** Episodes carry these instead of artists and album. */
  images?: Maybe<RawImage[]>
  show?: Maybe<RawRef>
}
export interface RawPlaylist extends RawRef {
  uri?: string
  images?: Maybe<RawImage[]>
  owner?: Maybe<{ display_name?: Maybe<string>; id?: string }>
  /** Renamed from `tracks` to `items` in 2026. */
  tracks?: Maybe<{ total?: number }>
  items?: Maybe<{ total?: number }>
}
export interface RawPage<T> {
  items?: Maybe<Maybe<T>[]>
  total?: number
  offset?: number
  limit?: number
  next?: Maybe<string>
}

export function cover(images: Maybe<RawImage[]>): Cover | null {
  if (!images?.length) return null
  const sized = images.toSorted((a, b) => (a.width ?? 640) - (b.width ?? 640))
  const pick = (width: number) => (sized.find((image) => (image.width ?? 640) >= width) ?? sized.at(-1)!).url
  return { small: pick(64), large: pick(300), full: sized.at(-1)!.url }
}

const refs = (list: Maybe<RawRef[]>): Ref[] => (list ?? []).map((r) => ({ id: r.id ?? '', name: r.name ?? '' }))

export function track(raw: Maybe<RawTrack>, album?: Album): Track | null {
  if (!raw?.uri) return null
  const of = raw.album
  return {
    uri: raw.uri,
    name: raw.name ?? '',
    durationMs: raw.duration_ms ?? 0,
    explicit: raw.explicit ?? false,
    playable: raw.is_playable !== false && !raw.is_local,
    artists: raw.artists ? refs(raw.artists) : raw.show ? [{ id: '', name: raw.show.name ?? '' }] : [],
    album: album ? { id: album.id, name: album.name } : of ? { id: of.id ?? '', name: of.name ?? '' } : null,
    cover: album?.cover ?? cover(of?.images ?? raw.images),
    isrc: raw.external_ids?.isrc ?? null,
  }
}

export function album(raw: Maybe<RawAlbum>): Album | null {
  if (!raw?.id) return null
  return {
    id: raw.id,
    uri: raw.uri ?? `spotify:album:${raw.id}`,
    name: raw.name ?? '',
    artists: refs(raw.artists),
    year: raw.release_date?.slice(0, 4) || null,
    cover: cover(raw.images),
  }
}

export function artist(raw: Maybe<RawArtist>): Artist | null {
  if (!raw?.id) return null
  return { id: raw.id, uri: raw.uri ?? `spotify:artist:${raw.id}`, name: raw.name ?? '', cover: cover(raw.images) }
}

export function playlist(raw: Maybe<RawPlaylist>): Playlist | null {
  if (!raw?.id) return null
  return {
    id: raw.id,
    uri: raw.uri ?? `spotify:playlist:${raw.id}`,
    name: raw.name ?? '',
    owner: raw.owner?.display_name ?? raw.owner?.id ?? '',
    total: raw.items?.total ?? raw.tracks?.total ?? null,
    cover: cover(raw.images),
  }
}

export function list<R, T>(items: Maybe<Maybe<R>[]>, convert: (raw: Maybe<R>) => T | null): T[] {
  return (items ?? []).map((raw) => convert(raw)).filter((item) => item !== null)
}

export function page<R, T>(raw: RawPage<R>, convert: (raw: Maybe<R>) => T | null): Page<T> {
  // Advance by what Spotify sent, not by what survived conversion.
  const received = raw.items?.length ?? 0
  return {
    items: list(raw.items, convert),
    total: raw.total ?? received,
    next: raw.next && received > 0 ? (raw.offset ?? 0) + received : null,
  }
}
