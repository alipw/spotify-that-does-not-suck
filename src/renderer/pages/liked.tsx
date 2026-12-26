import { useInfiniteQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'
import { TrackList } from '../components/track-list'
import { Button, Failure, Note, PageHeader } from '../components/ui'
import { play } from '../lib/controls'
import { songs } from '../lib/format'
import { useTracks } from '../lib/pages'
import { queries } from '../lib/queries'

/** Spotify takes a list of songs here, not "liked songs", so send a fair stretch of it. */
const AT_ONCE = 100

export function LikedPage() {
  const query = useInfiniteQuery(queries.liked)
  const { tracks, total, loadMore } = useTracks(query)
  const playFrom = (index: number) =>
    play({
      uris: tracks
        .slice(index)
        .filter((track) => track.playable)
        .slice(0, AT_ONCE)
        .map((track) => track.uri),
    })

  return (
    <>
      <PageHeader title="Liked songs" detail={query.data ? songs(total) : ' '}>
        <Button primary disabled={!tracks.length} onClick={() => playFrom(0)}>
          <Play size={16} fill="currentColor" />
          Play
        </Button>
      </PageHeader>
      <TrackList tracks={tracks} onPlay={playFrom} onEnd={loadMore} />
      {query.error && <Failure error={query.error} retry={query.data ? query.fetchNextPage : query.refetch} />}
      {query.isSuccess && !total && <Note>Songs you like show up here.</Note>}
    </>
  )
}
