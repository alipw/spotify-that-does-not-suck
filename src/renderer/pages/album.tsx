import { useQuery } from '@tanstack/react-query'
import { Artists, TrackList } from '../components/track-list'
import { Failure, PageHeader, PlayContext } from '../components/ui'
import { play } from '../lib/controls'
import { songs } from '../lib/format'
import { queries } from '../lib/queries'

export function AlbumPage({ id }: { id: string }) {
  const { data, error, refetch } = useQuery(queries.album(id))
  if (error) return <Failure error={error} retry={refetch} />
  if (!data) return null
  const { album, tracks } = data
  return (
    <>
      <PageHeader
        title={album.name}
        cover={album.cover}
        showCover
        detail={
          <>
            <Artists artists={album.artists} />
            {album.year && ` · ${album.year}`} · {songs(tracks.length)}
          </>
        }
      >
        <PlayContext uri={album.uri} />
      </PageHeader>
      <TrackList
        tracks={tracks}
        hideAlbum
        onPlay={(index) => play({ contextUri: album.uri, trackUri: tracks[index]!.uri })}
      />
    </>
  )
}
