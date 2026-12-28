import type { LyricLine, Lyrics, Track } from '@shared/types'
import { env } from './env'
import { AppError } from './errors'

/** https://lrclib.net/docs. Spotify has no lyrics in its Web API. */
export interface RawLyrics {
  duration?: number | null
  instrumental?: boolean
  plainLyrics?: string | null
  syncedLyrics?: string | null
}

/** Recordings further apart than this are different ones, and their timing would be off. */
const SAME_RECORDING_S = 3

export async function lyrics(track: Track): Promise<Lyrics | null> {
  const artist = track.artists[0]?.name
  if (!track.uri.startsWith('spotify:track:') || !artist) return null
  const seconds = Math.round(track.durationMs / 1000)

  const exact = await request<RawLyrics>('/get', {
    track_name: track.name,
    artist_name: artist,
    album_name: track.album?.name ?? '',
    duration: String(seconds),
  })
  if (exact?.instrumental) return null
  if (exact?.syncedLyrics) return convert(exact)

  // The same recording is often filed under another album or a plainer title.
  const others = await request<RawLyrics[]>('/search', { track_name: plainTitle(track.name), artist_name: artist })
  return convert(best([...(exact ? [exact] : []), ...(others ?? [])], seconds))
}

export const plainTitle = (name: string) =>
  name.replace(/\s+[([](feat|ft|with)\b[^)\]]*[)\]]/i, '').replace(/\s+-\s+[^-]*\bremaster(ed)?\b.*$/i, '')

export function best(found: RawLyrics[], seconds: number): RawLyrics | null {
  const off = (raw: RawLyrics) => Math.abs((raw.duration ?? Infinity) - seconds)
  const same = found.filter((raw) => off(raw) <= SAME_RECORDING_S).toSorted((a, b) => off(a) - off(b))
  return same.find((raw) => raw.syncedLyrics) ?? same.find((raw) => raw.plainLyrics) ?? null
}

export function convert(raw: RawLyrics | null): Lyrics | null {
  const synced = parseLrc(raw?.syncedLyrics ?? '')
  if (synced.length) return { synced: true, lines: synced }
  const plain = raw?.plainLyrics?.trim()
  return plain ? { synced: false, lines: plain.split(/\r?\n/).map((text) => ({ atMs: 0, text: text.trim() })) } : null
}

/** `[01:23.45] words`, where a repeated line can carry several times. */
export function parseLrc(text: string): LyricLine[] {
  return text
    .split(/\r?\n/)
    .flatMap((line) => {
      const [times] = /^(\s*\[\d+:\d+(\.\d+)?\])*/.exec(line)!
      // Some files also time each word, as <01:23.45>.
      const words = line.slice(times.length).replace(/<\d+:\d+(\.\d+)?>/g, '').replace(/\s+/g, ' ').trim()
      return [...times.matchAll(/(\d+):(\d+(?:\.\d+)?)/g)].map(([, minutes, seconds]) => ({
        atMs: Math.round((Number(minutes) * 60 + Number(seconds)) * 1000),
        text: words,
      }))
    })
    .toSorted((a, b) => a.atMs - b.atMs)
}

async function request<T>(path: string, query: Record<string, string>): Promise<T | null> {
  let response: Response
  try {
    response = await fetch(`${env.lyrics}${path}?${new URLSearchParams(query)}`, { signal: AbortSignal.timeout(15_000) })
    if (response.ok) return (await response.json()) as T
  } catch {
    throw new AppError('Could not load the lyrics.')
  }
  if (response.status === 404) return null
  throw new AppError('Could not load the lyrics.', response.status)
}
