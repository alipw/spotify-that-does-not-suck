<img src="assets/icon.svg" width="64" height="64" alt="">

# spotify-that-does-not-suck

A small Spotify player for the desktop: Electron, React and TypeScript. Music
plays through [Soloist](https://developer.spotify.com/documentation/soloist),
Spotify's own prebuilt player, so there is nothing native to compile.

Spotify Premium is required.

## Run it

```bash
pnpm install
pnpm dev
```

1. **Sign in.** You need the Client ID of your own Spotify developer app, with
   the redirect URI `http://127.0.0.1:8989/login`. If Spotifast is set up on
   this computer (Linux), its Client ID is filled in and works as is.
2. **Set up playback.** Choose **Set up** on Home and paste a
   [Soloist key](https://developer.spotify.com/dashboard/soloist). The app
   downloads Soloist, then asks you to pick this computer once in the device
   list of the official Spotify app.

Without step 2 the app still browses, and controls music on your other devices.

| Command | |
|---|---|
| `pnpm dev` | The app, with hot reload. F12 opens the developer tools. |
| `pnpm demo` | The same against a fake Spotify and a silent fake Soloist: no account, no rate limits. |
| `pnpm start` | The production build. |
| `pnpm install-app` | Builds the app and adds it to your start menu (Linux). Run again to update. |
| `pnpm check` | Types, lint and tests. |

## How it fits together

```
src/shared     types, the list of commands (ipc.ts), the mix algorithm
src/main       tokens, Web API, Soloist, deciding which player gets a command
src/preload    the bridge between the two
src/renderer   the window; it never sees a token
```

- **Adding a feature** usually means one line in `shared/ipc.ts`, a handler in
  `main/index.ts`, and a query in `renderer/lib/queries.ts`. TypeScript points
  at whichever is missing.
- **Playback** (`main/playback.ts`) follows the account's active device. When
  that is this computer, controls go straight to Soloist over a local socket and
  state is pushed back. Any other device goes through the Web API and is polled.
- **Starting music** always goes through the Web API, because Soloist's own
  `play` cannot start a playlist at a chosen song. Spotify is often slow to
  notice this computer, so a start is retried quietly for some seconds before
  Soloist is told to play the song by itself.
- **Media keys** and the desktop's media controls work on Linux through MPRIS
  (`main/mpris.ts`). Chromium only offers that for sound it plays itself.
- **The queue** in the cover view comes from Soloist, which says when it changes,
  or for other devices from the Web API, asked again when the song changes.
  Choosing a song further on skips up to it, since neither can go there directly.
- **Colour** comes from the playing cover: `renderer/lib/accent.ts` sets one hue
  and one chroma, and every colour in `styles.css` is built from them.
- **Lyrics** come from [LRCLIB](https://lrclib.net), since Spotify's API has
  none (`main/lyrics.ts`). It is asked only while the cover view is open, and is
  sent the song's title, artist, album and length.

## Limits set by Spotify

- A personal developer app can only read playlists you own or collaborate on.
  Others, including Discover Weekly and Daily Mix, open without their songs.
- Search returns ten results of each kind, and an artist page ten releases.
- Soloist builds expire after 90 days. The app fetches a new one on start once
  the installed one is 60 days old.
