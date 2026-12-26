import { createHash, randomBytes } from 'node:crypto'
import { EventEmitter } from 'node:events'
import { readFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import { homedir } from 'node:os'
import { join } from 'node:path'
import type { AuthStatus } from '@shared/types'
import { env } from './env'
import { AppError, messageOf } from './errors'
import { readSettings, refreshToken, updateSettings } from './store'

/** Same redirect as Spotifast, so one Spotify developer app serves both. */
const PORT = 8989
const REDIRECT = `http://127.0.0.1:${PORT}/login`
const SIGN_IN_TIMEOUT = 10 * 60_000

const SCOPES = [
  'playlist-modify-private',
  'playlist-modify-public',
  'playlist-read-collaborative',
  'playlist-read-private',
  'user-follow-read',
  'user-library-modify',
  'user-library-read',
  'user-modify-playback-state',
  'user-read-playback-state',
  'user-read-private',
  'user-read-recently-played',
  'user-top-read',
]

interface TokenResponse {
  access_token: string
  refresh_token?: string
  expires_in: number
}

/** Sign-in with Authorization Code + PKCE, and a fresh access token on demand. */
export class Auth extends EventEmitter<{ status: [AuthStatus] }> {
  #status: AuthStatus = refreshToken.exists()
    ? { state: 'signed-in' }
    : { state: 'signed-out', clientId: knownClientId() }
  #access: { token: string; expires: number } | null = null
  #refreshing: Promise<string> | null = null
  #server: Server | null = null
  /** Bumped by sign-in, cancel and sign-out so late answers are dropped. */
  #session = 0

  get status() {
    return this.#status
  }

  #set(status: AuthStatus) {
    this.#status = status
    this.emit('status', status)
  }

  #signedOut(error?: string) {
    this.#set({ state: 'signed-out', clientId: knownClientId(), error })
  }

  async signIn(rawId: string) {
    const clientId = rawId.trim()
    if (!/^[0-9a-f]{32}$/i.test(clientId)) {
      throw new AppError('A Client ID is 32 letters and digits. Copy it from your app in the Spotify dashboard.')
    }
    this.#server?.close()
    updateSettings({ clientId })
    const session = ++this.#session
    const verifier = randomBytes(48).toString('base64url')
    const state = randomBytes(18).toString('base64url')

    try {
      // Take the port before opening the browser, or the redirect has nowhere to land.
      const code = this.#waitForCode(state)
      await code.listening
      this.#set({ state: 'waiting' })
      const url = new URL(`${env.accounts}/authorize`)
      url.search = new URLSearchParams({
        client_id: clientId,
        response_type: 'code',
        redirect_uri: REDIRECT,
        code_challenge_method: 'S256',
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        state,
        scope: SCOPES.join(' '),
      }).toString()
      await env.openSignIn(url.toString())

      const token = await this.#request({
        client_id: clientId,
        grant_type: 'authorization_code',
        code: await code.received,
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      })
      if (session !== this.#session) return
      await this.#accept(token)
      if (session === this.#session) this.#set({ state: 'signed-in' })
    } catch (error) {
      if (session === this.#session) this.#signedOut(messageOf(error))
    }
  }

  cancel() {
    this.#session++
    this.#server?.close()
    this.#signedOut()
  }

  signOut(error?: string) {
    this.#session++
    this.#access = null
    this.#refreshing = null
    refreshToken.clear()
    this.#signedOut(error)
  }

  /** A token that is good for at least another minute. */
  async token(): Promise<string> {
    if (this.#access && this.#access.expires - Date.now() > 60_000) return this.#access.token
    // Spotify replaces the refresh token on use, so only one refresh may run.
    this.#refreshing ??= this.#refresh().finally(() => (this.#refreshing = null))
    return this.#refreshing
  }

  /** Spotify refused this token. */
  invalidate(token: string) {
    if (this.#access?.token === token) this.#access = null
  }

  async #refresh(): Promise<string> {
    const session = this.#session
    const saved = await refreshToken.read()
    const { clientId } = readSettings()
    if (!saved || !clientId) throw new AppError('Sign in to Spotify first.', 401)
    try {
      const token = await this.#request({
        client_id: clientId,
        grant_type: 'refresh_token',
        refresh_token: saved,
      })
      if (session !== this.#session) throw new AppError('Signed out.', 401)
      await this.#accept(token)
      return token.access_token
    } catch (error) {
      // Only a refused grant ends the session. Being offline must not.
      if (session === this.#session && error instanceof AppError && error.status === 400) {
        this.signOut('Your Spotify session ended. Sign in again.')
      }
      throw error
    }
  }

  async #accept(token: TokenResponse) {
    const session = this.#session
    this.#access = { token: token.access_token, expires: Date.now() + token.expires_in * 1000 }
    if (token.refresh_token) await refreshToken.write(token.refresh_token, () => session === this.#session)
  }

  async #request(form: Record<string, string>): Promise<TokenResponse> {
    let response: Response
    try {
      response = await fetch(`${env.accounts}/api/token`, {
        method: 'POST',
        body: new URLSearchParams(form),
        signal: AbortSignal.timeout(15_000),
      })
    } catch {
      throw new AppError('Could not reach Spotify. Check your connection.')
    }
    if (!response.ok) {
      const body = (await response.json().catch(() => ({}))) as { error?: string; error_description?: string }
      const message =
        body.error === 'invalid_client'
          ? 'Spotify does not know this Client ID.'
          : (body.error_description ?? 'Spotify refused the sign-in.')
      throw new AppError(message, response.status)
    }
    return (await response.json()) as TokenResponse
  }

  #waitForCode(expectedState: string) {
    const listening = Promise.withResolvers<void>()
    const received = Promise.withResolvers<string>()
    // Either may reject before anyone awaits it.
    received.promise.catch(() => {})

    const server = createServer((request, response) => {
      const url = new URL(request.url ?? '/', REDIRECT)
      const reply = (status: number, text: string) =>
        response
          .writeHead(status, { 'content-type': 'text/html; charset=utf-8', connection: 'close' })
          .end(`<!doctype html><title>Spotify sign-in</title><body style="font:16px system-ui;padding:3rem">${text}`)

      if (url.pathname !== '/login' || url.searchParams.get('state') !== expectedState) {
        reply(404, 'Nothing here.')
        return
      }
      const code = url.searchParams.get('code')
      if (code) {
        reply(200, 'Signed in. You can close this tab.')
        received.resolve(code)
      } else {
        reply(400, 'Spotify did not approve the sign-in. Go back to the app and try again.')
        received.reject(new AppError('Spotify did not approve the sign-in.'))
      }
      server.close()
    })

    const timer = setTimeout(() => server.close(), SIGN_IN_TIMEOUT)
    server.on('close', () => {
      clearTimeout(timer)
      received.reject(new AppError('Sign-in timed out. Try again.'))
    })
    server.on('error', () =>
      listening.reject(new AppError(`Port ${PORT} is in use. Close the app that uses it, then try again.`)),
    )
    server.listen(PORT, '127.0.0.1', () => listening.resolve())
    this.#server = server
    return { listening: listening.promise, received: received.promise }
  }
}

/** The saved Client ID, or the one Spotifast already uses on this computer. */
function knownClientId(): string {
  const saved = readSettings().clientId
  if (saved) return saved
  if (process.platform !== 'linux') return ''
  try {
    const config = process.env.XDG_CONFIG_HOME ?? join(homedir(), '.config')
    const spotifast = JSON.parse(readFileSync(join(config, 'spotifast/settings.json'), 'utf8')) as {
      web_client_id?: string
    }
    return spotifast.web_client_id ?? ''
  } catch {
    return ''
  }
}
