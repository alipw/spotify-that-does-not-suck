import type { Track } from './types'

export const MIX_SIZE = 50

/**
 * "Mix my taste", from the Spotifast fork: familiar songs drawn in turn from
 * each source, always preferring the artist picked least so far and avoiding
 * the same artist twice in a row. A recording appears once, even when several
 * releases of it are in the sources.
 */
export function generateMix(sources: Track[][], size = MIX_SIZE, random: () => number = Math.random): Track[] {
  let pools = sources.map((source) =>
    shuffle(
      source.filter((track) => track.playable && track.uri.startsWith('spotify:track:')),
      random,
    ),
  )
  const picked = new Set<string>()
  const counts = new Map<string, number>()
  const mix: Track[] = []
  let turn = 0

  while (mix.length < size) {
    pools = pools.map((pool) => pool.filter((track) => !picked.has(track.uri) && !picked.has(track.isrc ?? '')))
    const previous = mix.length ? artistOf(mix.at(-1)!) : null
    // Lower is better. Repeating the last artist loses to any other choice.
    const score = (track: Track) => {
      const artist = artistOf(track)
      return (counts.get(artist) ?? 0) + (artist === previous ? size : 0)
    }

    let best: { track: Track; score: number; source: number } | null = null
    for (let step = 0; step < pools.length; step++) {
      const source = (turn + step) % pools.length
      for (const track of pools[source]!) {
        const value = score(track)
        if (!best || value < best.score) best = { track, score: value, source }
      }
    }
    if (!best) break

    const artist = artistOf(best.track)
    counts.set(artist, (counts.get(artist) ?? 0) + 1)
    picked.add(best.track.uri)
    if (best.track.isrc) picked.add(best.track.isrc)
    mix.push(best.track)
    turn = (best.source + 1) % pools.length
  }
  return mix
}

const artistOf = (track: Track) => {
  const artist = track.artists[0]
  return artist ? artist.id || artist.name.toLowerCase() : track.uri
}

function shuffle<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1))
    ;[items[i], items[j]] = [items[j]!, items[i]!]
  }
  return items
}
