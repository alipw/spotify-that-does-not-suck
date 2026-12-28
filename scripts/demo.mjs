/**
 * `pnpm demo`: the real app against a fake Spotify and a fake Soloist, with no
 * account, network or rate limit. Sign in with the Client ID it suggests; any
 * Soloist key works. Extra arguments go to electron-vite.
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { WebSocket } from 'ws'
import { coverSvg, library, lyrics } from './demo-data.mjs'

const PORT = 4790
const BASE = `http://127.0.0.1:${PORT}`
const userData = process.env.STDNS_USER_DATA ?? join(tmpdir(), 'does-not-suck-demo')
const soloistData = join(userData, 'soloist', 'data')

const { artists, albums, tracks, playlists } = library(BASE)
const liked = new Set(tracks.filter((_, i) => i % 2 === 0).map((track) => track.uri))
const byUri = (uri) => tracks.find((track) => track.uri === uri)
const playlistTracks = (id) => {
  const i = playlists.findIndex((playlist) => playlist.id === id)
  return Array.from({ length: playlists[i]?.items?.total ?? 0 }, (_, n) => tracks[(n * (i + 3) + i) % tracks.length])
}
const albumTracks = (id) => tracks.filter((track) => track.album.id === id)

const page = (items, query, path) => {
  const offset = Number(query.get('offset') ?? 0)
  const limit = Number(query.get('limit') ?? 20)
  const next = offset + limit < items.length ? `${BASE}${path}?offset=${offset + limit}` : null
  return { items: items.slice(offset, offset + limit), total: items.length, offset, limit, next }
}

/** The fake Soloist is the only device, so starting playback means telling it what to play. */
function startOnSoloist(body) {
  const id = body.context_uri?.split(':')[2]
  const list = body.uris
    ? body.uris.map(byUri)
    : body.context_uri?.includes(':playlist:')
      ? playlistTracks(id)
      : body.context_uri?.includes(':album:')
        ? albumTracks(id)
        : tracks.filter((track) => track.artists.some((artist) => artist.id === id))
  const index = body.offset ? list.findIndex((track) => track.uri === body.offset.uri) : 0
  const socket = new WebSocket(`ws://127.0.0.1:${readFileSync(join(soloistData, 'ws.port'), 'utf8')}`)
  socket.on('open', () => {
    socket.send(JSON.stringify({ type: 'demo', tracks: list, index, context: body.context_uri }))
    socket.close()
  })
}

function api(method, path, query, body) {
  const [, kind, id, rest] = path.split('/')
  if (method !== 'GET') {
    if (path === '/me/player/play') startOnSoloist(body)
    if (path === '/me/library') liked[method === 'PUT' ? 'add' : 'delete'](query.get('uris'))
    return null
  }
  switch (path) {
    case '/me/playlists':
      return page(playlists, query, path)
    case '/me/tracks':
      return page([...liked].map((uri) => ({ track: byUri(uri) })), query, path)
    case '/me/library/contains':
      return [liked.has(query.get('uris'))]
    case '/me/player/recently-played':
      return { items: tracks.slice(12, 40).map((track) => ({ track })) }
    case '/me/top/tracks':
      return page(tracks.slice({ short_term: 50, medium_term: 100, long_term: 150 }[query.get('time_range')]), query, path)
    case '/me/player':
      return null
    case '/me/player/devices':
      try {
        return { devices: [{ id: readFileSync(join(soloistData, '.device_id'), 'utf8'), name: 'Demo' }] }
      } catch {
        return { devices: [] }
      }
    case '/search': {
      const match = (items) => ({
        items: items.filter((item) => item.name.toLowerCase().includes(query.get('q').toLowerCase())).slice(0, 10),
      })
      return { tracks: match(tracks), albums: match(albums), artists: match(artists), playlists: match(playlists) }
    }
  }
  if (kind === 'playlists') {
    const playlist = playlists.find((item) => item.id === id)
    if (rest !== 'items') return playlist
    return playlist.items ? page(playlistTracks(id).map((item) => ({ item })), query, path) : undefined
  }
  if (kind === 'albums') return { ...albums.find((album) => album.id === id), tracks: { items: albumTracks(id) } }
  if (kind === 'artists' && !rest) return artists.find((artist) => artist.id === id)
  if (kind === 'artists') return page(albums.filter((album) => album.artists[0].id === id), query, path)
}

createServer(async (request, response) => {
  const url = new URL(request.url, BASE)
  const { pathname: path, searchParams: query } = url
  const json = (status, value) =>
    response.writeHead(status, { 'content-type': 'application/json' }).end(value === null ? '' : JSON.stringify(value))

  if (path.startsWith('/cover/')) {
    response.writeHead(200, { 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' })
    response.end(coverSvg(parseInt(path.slice(7), 10)))
  } else if (path === '/lyrics/get') {
    const name = query.get('track_name')
    const duration = Number(query.get('duration'))
    const found = lyrics(
      tracks.findIndex((track) => track.name === name && Math.round(track.duration_ms / 1000) === duration),
    )
    json(found ? 200 : 404, found ? { duration, ...found } : {})
  } else if (path === '/lyrics/search') {
    json(200, [])
  } else if (path === '/authorize') {
    const back = `${query.get('redirect_uri')}?code=demo&state=${query.get('state')}`
    response.writeHead(302, { location: back }).end()
  } else if (path === '/api/token') {
    json(200, { access_token: 'demo', refresh_token: 'demo', expires_in: 3600 })
  } else {
    let text = ''
    for await (const chunk of request) text += chunk
    const result = api(request.method, path, query, text ? JSON.parse(text) : {})
    if (result === undefined) json(403, { error: { status: 403, message: 'Forbidden' } })
    else json(200, result)
  }
}).listen(PORT, '127.0.0.1', () => {
  mkdirSync(userData, { recursive: true })
  writeFileSync(join(userData, 'settings.json'), JSON.stringify({ clientId: 'd'.repeat(32) }))
  const child = spawn('pnpm', ['exec', 'electron-vite', 'dev', ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: {
      ...process.env,
      STDNS_API_URL: BASE,
      STDNS_ACCOUNTS_URL: BASE,
      STDNS_LYRICS_URL: `${BASE}/lyrics`,
      STDNS_USER_DATA: userData,
      STDNS_SOLOIST: join(import.meta.dirname, 'demo-soloist.mjs'),
    },
  })
  child.on('exit', (code) => process.exit(code ?? 0))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => child.kill(signal))
})
