import { app, shell } from 'electron'

/**
 * Development overrides, used by `pnpm demo` to run against a fake Spotify.
 * A packaged build ignores them: they decide where tokens are sent.
 */
const override = (name: string) => (app.isPackaged ? undefined : process.env[name])

export const env = {
  api: override('STDNS_API_URL') ?? 'https://api.spotify.com/v1',
  accounts: override('STDNS_ACCOUNTS_URL') ?? 'https://accounts.spotify.com',
  lyrics: override('STDNS_LYRICS_URL') ?? 'https://lrclib.net/api',
  /** Run this program instead of downloading Soloist. */
  soloist: override('STDNS_SOLOIST'),
  userData: override('STDNS_USER_DATA'),
  /** The fake Spotify approves at once, without a browser. */
  openSignIn: (url: string) => (override('STDNS_ACCOUNTS_URL') ? fetch(url) : shell.openExternal(url)),
}
