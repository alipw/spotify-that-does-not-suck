import { useQuery } from '@tanstack/react-query'
import { Cards } from '../components/cards'
import { Failure, PageHeader, PlayContext, SectionTitle } from '../components/ui'
import { queries } from '../lib/queries'

export function ArtistPage({ id }: { id: string }) {
  const { data, error, refetch } = useQuery(queries.artist(id))
  if (error) return <Failure error={error} retry={refetch} />
  if (!data) return null
  return (
    <>
      <PageHeader title={data.artist.name} cover={data.artist.cover} showCover>
        <PlayContext uri={data.artist.uri} />
      </PageHeader>
      <SectionTitle>Albums and singles</SectionTitle>
      <Cards
        cards={data.albums.map((album) => ({
          route: { page: 'album', id: album.id },
          title: album.name,
          detail: album.year ?? undefined,
          cover: album.cover,
        }))}
      />
    </>
  )
}
