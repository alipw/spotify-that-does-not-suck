import type { Auth } from '../auth'
import { env } from '../env'
import { AppError } from '../errors'

type Query = Record<string, string | number | undefined>

const MAX_AT_ONCE = 4
/** Wait out a rate limit up to this long; past it, tell the person instead. */
const LONGEST_WAIT = 10_000

/** Authorized requests to Spotify's Web API, with its rate limits respected. */
export class SpotifyClient {
  #auth: Auth
  #running = 0
  #waiting: (() => void)[] = []
  #pausedUntil = 0

  constructor(auth: Auth) {
    this.#auth = auth
  }

  get<T>(path: string, query?: Query) {
    return this.#send<T>('GET', path, query)
  }
  put(path: string, query?: Query, body?: unknown) {
    return this.#send<unknown>('PUT', path, query, body)
  }
  post(path: string, query?: Query, body?: unknown) {
    return this.#send<unknown>('POST', path, query, body)
  }
  delete(path: string, query?: Query) {
    return this.#send<unknown>('DELETE', path, query)
  }

  async #send<T>(method: string, path: string, query: Query = {}, body?: unknown): Promise<T> {
    if (this.#running >= MAX_AT_ONCE) await new Promise<void>((go) => this.#waiting.push(go))
    else this.#running++
    try {
      return await this.#attempt<T>(method, path, query, body)
    } finally {
      // Hand the slot straight to the next request, or free it.
      const next = this.#waiting.shift()
      if (next) next()
      else this.#running--
    }
  }

  async #attempt<T>(method: string, path: string, query: Query, body: unknown): Promise<T> {
    const url = new URL(env.api + path)
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value))
    }

    for (let attempt = 1; ; attempt++) {
      const pause = this.#pausedUntil - Date.now()
      if (pause > LONGEST_WAIT) throw rateLimited(pause)
      if (pause > 0) await sleep(pause)

      const token = await this.#auth.token()
      let response: Response
      try {
        response = await fetch(url, {
          method,
          headers: {
            authorization: `Bearer ${token}`,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.timeout(20_000),
        })
      } catch {
        throw new AppError('Could not reach Spotify. Check your connection.')
      }

      if (response.status === 401 && attempt === 1) {
        this.#auth.invalidate(token)
        continue
      }
      if (response.status === 429) {
        const wait = (Number(response.headers.get('retry-after')) || 1) * 1000
        this.#pausedUntil = Math.max(this.#pausedUntil, Date.now() + wait)
        if (attempt >= 3) throw rateLimited(wait)
        continue
      }
      if (response.status >= 500 && method === 'GET' && attempt === 1) {
        await sleep(800)
        continue
      }

      const text = await response.text()
      if (response.ok) {
        // Player commands answer with an empty or non-JSON body on success.
        if (method !== 'GET') return undefined as T
        return (text ? JSON.parse(text) : null) as T
      }
      throw new AppError(errorMessage(text) || `Spotify answered ${response.status}.`, response.status)
    }
  }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))

const rateLimited = (ms: number) => {
  const wait = ms > 90_000 ? `${Math.ceil(ms / 60_000)} minutes` : `${Math.ceil(ms / 1000)} seconds`
  return new AppError(`Spotify asked us to slow down. Try again in ${wait}.`, 429)
}

function errorMessage(text: string): string {
  try {
    return (JSON.parse(text) as { error?: { message?: string } }).error?.message ?? ''
  } catch {
    return ''
  }
}
