import type { AuthStatus } from '@shared/types'
import { useState } from 'react'
import { call } from '../lib/bridge'
import { Button } from './ui'

type Props = { status: Exclude<AuthStatus, { state: 'signed-in' }> }

export function SignIn({ status }: Props) {
  return (
    <main className="grid h-full place-items-center overflow-y-auto p-8">
      <div className="w-full max-w-md">
        {status.state === 'waiting' ? (
          <>
            <h1 className="text-3xl font-semibold tracking-tight">Finish in your browser</h1>
            <p className="mt-3 text-muted">
              Approve access on the Spotify page that just opened. If it says the redirect URI is invalid, add the one from
              the previous step to your Spotify app.
            </p>
            <Button className="mt-6" onClick={() => call('auth.cancel')}>
              Cancel
            </Button>
          </>
        ) : (
          <ClientIdForm saved={status.clientId} error={status.error} />
        )}
      </div>
    </main>
  )
}

function ClientIdForm({ saved, error }: { saved: string; error?: string }) {
  const [clientId, setClientId] = useState(saved)
  const [problem, setProblem] = useState(error)

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault()
        setProblem(undefined)
        call('auth.signIn', clientId).catch((failure: Error) => setProblem(failure.message))
      }}
    >
      <h1 className="text-3xl font-semibold tracking-tight">Connect Spotify</h1>
      <p className="mt-3 text-muted">
        Spotify wants everyone to bring their own developer app. It’s free, needs Premium, and takes a minute.
      </p>

      <details open={!saved} className="mt-6 rounded-xl bg-panel px-5 py-4">
        <summary className="cursor-pointer font-medium">How to make one</summary>
        <ol className="mt-3 list-decimal space-y-2.5 pl-5 text-muted marker:text-fg">
          <li>
            <button type="button" className="text-accent underline" onClick={() => call('app.openExternal', 'dashboard')}>
              Open the Spotify dashboard
            </button>{' '}
            and create an app.
          </li>
          <li>
            Set the redirect URI to
            <code className="mt-1 block text-fg select-text">http://127.0.0.1:8989/login</code>
          </li>
          <li>Tick Web API, save, and copy the Client ID.</li>
        </ol>
      </details>

      <label className="mt-6 block font-medium" htmlFor="client-id">
        Client ID
      </label>
      <input
        id="client-id"
        value={clientId}
        onChange={(event) => setClientId(event.target.value)}
        spellCheck={false}
        autoComplete="off"
        className="mt-2 h-10 w-full rounded-md bg-panel px-3 font-mono select-text"
      />
      {problem && (
        <p role="alert" className="mt-3">
          {problem}
        </p>
      )}
      <Button primary type="submit" className="mt-6" disabled={!clientId.trim()}>
        Sign in with Spotify
      </Button>
    </form>
  )
}
