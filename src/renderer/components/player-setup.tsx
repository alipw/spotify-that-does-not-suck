import { useEffect, useRef, useState } from 'react'
import { call } from '../lib/bridge'
import { player, showError } from '../lib/state'
import { Button } from './ui'

/** One line on the state of this computer's player. */
export function usePlayerSummary(): string {
  const status = player.use()
  switch (status?.state) {
    case 'needs-key':
      return 'Needs a one-time setup'
    case 'downloading':
      return `Downloading the player, ${status.percent}%`
    case 'starting':
      return 'Starting…'
    case 'pairing':
      return 'Waiting to be chosen in Spotify'
    case 'failed':
      return status.message
    case 'unsupported':
      return 'Spotify has no player for this kind of computer'
    default:
      return ''
  }
}

export function PlayerSetup({ onClose }: { onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useEffect(() => dialog.current?.showModal(), [])
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      className="m-auto w-[27rem] rounded-2xl border border-line bg-panel p-7 text-fg shadow-2xl backdrop:bg-black/50"
    >
      <h2 className="text-xl font-semibold tracking-tight">Play on this computer</h2>
      <Step close={() => dialog.current?.close()} />
    </dialog>
  )
}

function Step({ close }: { close: () => void }) {
  const status = player.use()
  const summary = usePlayerSummary()
  const [key, setKey] = useState('')

  switch (status?.state) {
    case 'ready':
      return (
        <>
          <p className="mt-3 text-muted">Ready. Pick something to play.</p>
          <Actions>
            <Button primary onClick={close}>
              Done
            </Button>
          </Actions>
        </>
      )
    case 'pairing':
      return (
        <>
          <p className="mt-3 text-muted">
            Open Spotify on your phone or computer, on the same network. In its list of devices, choose:
          </p>
          <p className="mt-4 rounded-lg bg-raised px-4 py-3 font-medium select-text">{status.deviceName}</p>
          <p className="mt-4 text-muted">You only do this once. This window updates by itself.</p>
          <Actions>
            <Button onClick={close}>Close</Button>
          </Actions>
        </>
      )
    case 'needs-key':
      return (
        <form
          onSubmit={(event) => {
            event.preventDefault()
            call('player.setKey', key).catch(showError)
          }}
        >
          <p className="mt-3 text-muted">
            Music plays through Soloist, Spotify’s own small player. It needs a free key from your Spotify developer
            account.
          </p>
          <label className="mt-5 block font-medium" htmlFor="soloist-key">
            Soloist key
          </label>
          <input
            id="soloist-key"
            type="password"
            autoComplete="off"
            value={key}
            onChange={(event) => setKey(event.target.value)}
            className="mt-2 h-10 w-full rounded-md bg-raised px-3"
          />
          <Actions>
            <Button onClick={() => call('app.openExternal', 'soloistKey')}>Get a key</Button>
            <Button primary type="submit" disabled={!key.trim()}>
              Set up
            </Button>
          </Actions>
        </form>
      )
    default:
      return (
        <>
          <p className="mt-3 text-muted">{summary}</p>
          <Actions>
            <Button onClick={close}>Close</Button>
            {status?.state === 'failed' && (
              <Button primary onClick={() => call('player.retry').catch(showError)}>
                Try again
              </Button>
            )}
          </Actions>
        </>
      )
  }
}

const Actions = ({ children }: { children: React.ReactNode }) => (
  <div className="mt-6 flex justify-end gap-2">{children}</div>
)
