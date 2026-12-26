import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { TrackList } from '../components/track-list'
import { Failure, Note, PageHeader, PlayContext } from '../components/ui'
import { play } from '../lib/controls'
import { songs } from '../lib/format'
import { useTracks } from '../lib/pages'
import { queries, statusOf } from '../lib/queries'

export function PlaylistPage({ id }: { id: string }) {
  const { data: playlist } = useQuery(queries.playlist(id))
  const query = useInfiniteQuery(queries.playlistTracks(id))
  const { tracks, total, loadMore } = useTracks(query)
  const uri = playlist?.uri ?? `spotify:playlist:${id}`
  const count = query.data ? total : playlist?.total
  const forbidden = [403, 404].includes(statusOf(query.error))

  return (
    <>
      <PageHeader
        title={playlist?.name ?? ' '}
        detail={[playlist?.owner, count != null && songs(count)].filter(Boolean).join(' · ') || ' '}
        cover={playlist?.cover}
        showCover
      >
        <PlayContext uri={uri} />
      </PageHeader>
      <TrackList
        tracks={tracks}
        onPlay={(index) => play({ contextUri: uri, trackUri: tracks[index]!.uri })}
        onEnd={loadMore}
      />
      {forbidden ? (
        <Note>
          Spotify won’t show the songs here. Personal developer apps can only read playlists you own or collaborate on.
        </Note>
      ) : (
        query.error && <Failure error={query.error} retry={query.data ? query.fetchNextPage : query.refetch} />
      )}
      {query.isSuccess && !total && <Note>This playlist is empty.</Note>}
    </>
  )
}
