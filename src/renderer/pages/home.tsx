import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { PlayerSetup, usePlayerSummary } from '../components/player-setup'
import { TrackList } from '../components/track-list'
import { Button, Failure, PageHeader, SectionTitle } from '../components/ui'
import { play } from '../lib/controls'
import { queries } from '../lib/queries'
import { player } from '../lib/state'

export function HomePage() {
  const recent = useQuery(queries.recent)
  const top = useQuery(queries.top)
  const sections = [
    { title: 'Played recently', query: recent, count: 8 },
    { title: 'On repeat this month', query: top, count: 20 },
  ]

  return (
    <>
      <PageHeader title="Home" />
      <SetupNotice />
      {sections.map(({ title, query, count }) => {
        const tracks = query.data?.slice(0, count) ?? []
        if (query.isSuccess && !tracks.length) return null
        return (
          <section key={title} className="mb-10">
            <SectionTitle>{title}</SectionTitle>
            {query.error && !query.data ? (
              <Failure error={query.error} retry={query.refetch} />
            ) : (
              <TrackList tracks={tracks} onPlay={(index) => play({ uris: tracks.slice(index).map((t) => t.uri) })} />
            )}
          </section>
        )
      })}
    </>
  )
}

function SetupNotice() {
  const status = player.use()?.state
  const summary = usePlayerSummary()
  const [open, setOpen] = useState(false)
  const needsPerson = status === 'needs-key' || status === 'pairing' || status === 'failed'
  // Once open, stay until the person closes it, so they see it finish.
  if (!needsPerson && !open) return null
  return (
    <div className="mb-8 flex items-center justify-between gap-4 rounded-xl bg-panel px-5 py-4">
      <p>
        This computer isn’t playing music yet.
        <span className="block text-muted">{summary}</span>
      </p>
      <Button primary onClick={() => setOpen(true)}>
        Set up
      </Button>
      {open && <PlayerSetup onClose={() => setOpen(false)} />}
    </div>
  )
}
