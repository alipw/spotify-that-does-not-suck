import { keepPreviousData, useQuery } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { Cards } from '../components/cards'
import { TrackList } from '../components/track-list'
import { Failure, Note, SectionTitle } from '../components/ui'
import { play } from '../lib/controls'
import { queries } from '../lib/queries'

export function SearchPage({ query }: { query: string }) {
  const { data, error, refetch } = useQuery({ ...queries.search(query), placeholderData: keepPreviousData })
  if (error) return <Failure error={error} retry={refetch} />
  if (!data) return null
  const { tracks, artists, albums, playlists } = data
  if (!tracks.length && !artists.length && !albums.length && !playlists.length) {
    return <Note>Nothing on Spotify matches “{query}”.</Note>
  }
  return (
    <>
      <Section title="Songs" show={tracks.length}>
        <TrackList tracks={tracks} onPlay={(index) => play({ uris: tracks.slice(index).map((track) => track.uri) })} />
      </Section>
      <Section title="Artists" show={artists.length}>
        <Cards
          cards={artists.map((artist) => ({
            route: { page: 'artist', id: artist.id },
            title: artist.name,
            cover: artist.cover,
            round: true,
          }))}
        />
      </Section>
      <Section title="Albums" show={albums.length}>
        <Cards
          cards={albums.map((album) => ({
            route: { page: 'album', id: album.id },
            title: album.name,
            detail: album.artists.map((artist) => artist.name).join(', '),
            cover: album.cover,
          }))}
        />
      </Section>
      <Section title="Playlists" show={playlists.length}>
        <Cards
          cards={playlists.map((playlist) => ({
            route: { page: 'playlist', id: playlist.id },
            title: playlist.name,
            detail: playlist.owner,
            cover: playlist.cover,
          }))}
        />
      </Section>
    </>
  )
}

const Section = ({ title, show, children }: { title: string; show: number; children: ReactNode }) =>
  show > 0 && (
    <section className="mb-10">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </section>
  )
