import { generateMix } from '@shared/mix'
import type { Track } from '@shared/types'
import { useQuery } from '@tanstack/react-query'
import { Play, RefreshCw } from 'lucide-react'
import { useEffect } from 'react'
import { TrackList } from '../components/track-list'
import { Button, Failure, Note, PageHeader } from '../components/ui'
import { play } from '../lib/controls'
import { queries } from '../lib/queries'
import { createStore } from '../lib/store'

/** Kept outside the page, so leaving and coming back shows the same mix. */
const mix = createStore<{ sources: Track[][]; tracks: Track[] } | null>(null)

export function MixPage() {
  const { data: sources, error, refetch } = useQuery(queries.mixSources)
  const current = mix.use()
  const stale = sources !== undefined && current?.sources !== sources
  useEffect(() => {
    if (stale) mix.set({ sources, tracks: generateMix(sources) })
  }, [stale, sources])

  const tracks = (!stale && current?.tracks) || []
  const playFrom = (index: number) => play({ uris: tracks.slice(index).map((track) => track.uri), ordered: true })

  return (
    <>
      <PageHeader
        title="Mix my taste"
        detail="Your favorites from this month, this year and always, your liked songs and what you played lately. No artist takes over."
      >
        <Button primary disabled={!tracks.length} onClick={() => playFrom(0)}>
          <Play size={16} fill="currentColor" />
          Play
        </Button>
        <Button
          disabled={!sources}
          onClick={() => sources && mix.set({ sources, tracks: generateMix(sources) })}
        >
          <RefreshCw size={16} />
          New mix
        </Button>
      </PageHeader>
      {error ? (
        <Failure error={error} retry={refetch} />
      ) : !sources ? (
        <Note>Going through your library…</Note>
      ) : tracks.length ? (
        <TrackList tracks={tracks} onPlay={playFrom} />
      ) : (
        !stale && <Note>Nothing to mix yet. Like some songs, or listen for a while.</Note>
      )}
    </>
  )
}
