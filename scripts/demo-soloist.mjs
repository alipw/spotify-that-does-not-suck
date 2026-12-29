#!/usr/bin/env node
/**
 * A silent stand-in for Spotify's Soloist, for `pnpm demo`. It follows
 * https://developer.spotify.com/documentation/soloist/reference/websocket-api
 * plus a `demo` message that says what to play.
 */
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { WebSocketServer } from 'ws'

const arg = (name) => process.argv[process.argv.indexOf(name) + 1]
const data = arg('--data-dir')
const write = (name, text) => {
  mkdirSync(join(data, name, '..'), { recursive: true })
  writeFileSync(join(data, name), text)
}

if (process.argv[2] === 'setup-api-key') {
  write('credentials/api_key', 'demo')
  process.exit(0)
}

let list = []
let index = 0
let context = null
let status = 'idle'
let volume = 40
let position = 0
let since = Date.now()
let loggedIn = false
const options = { shuffle: false, repeat: 'off' }

const now = () => position + (status === 'playing' ? Date.now() - since : 0)
const seek = (ms) => {
  position = ms
  since = Date.now()
}
const named = (item) => ({ uri: item.uri, decorations: { identity: { name: item.name } } })
const entity = (track) =>
  track && {
    uri: track.uri,
    entity_type: 'track',
    decorations: {
      identity: { name: track.name },
      visual_identity: { cover: [{ url: track.album.images[0].url, size: 'default' }] },
      parent: { entity: named(track.album) },
      creators: track.artists.map((artist) => ({ entity: named(artist) })),
      playback: { duration_ms: track.duration_ms, content_ratings: track.explicit ? ['explicit'] : [] },
    },
  }
const authState = () => ({ type: 'auth_state', logged_in: loggedIn, is_active: status !== 'idle', device_name: arg('--device-name') })
const playbackState = () => ({
  type: 'playback_state',
  status,
  item: entity(list[index]) ?? null,
  context: context && { uri: context },
  position: { position_ms: now(), timestamp_ms: Date.now(), speed: status === 'playing' ? 1 : 0 },
  volume,
  is_active: status !== 'idle',
  options,
})

/** Announcements carry ten songs. */
const queue = (limit = 10) => ({
  type: 'queue_changed',
  previous: [],
  upcoming: list.slice(index + 1).slice(0, limit || undefined).map((track) => ({ uid: track.uri, source: 'context', item: entity(track) })),
})

const server = new WebSocketServer({ host: '127.0.0.1', port: 0 })
const tell = (message) => server.clients.forEach((client) => client.send(JSON.stringify(message)))
const go = (to) => {
  index = (to + list.length) % list.length
  seek(0)
  status = 'playing'
  tell(playbackState())
  tell(queue())
}

const commands = {
  get_auth_state: () => tell(authState()),
  get_state: () => tell(playbackState()),
  get_queue: ({ limit = 0 }) => tell(queue(limit)),
  play: () => {
    seek(now())
    status = 'playing'
    tell({ type: 'playback_changed', status })
  },
  pause: () => {
    seek(now())
    status = 'paused'
    tell({ type: 'playback_changed', status })
  },
  skip_next: () => go(index + 1),
  skip_prev: () => (now() > 3000 ? go(index) : go(index - 1)),
  seek: ({ position_ms }) => {
    seek(position_ms)
    tell({ type: 'position_sync', position: playbackState().position })
  },
  set_volume: (message) => tell({ type: 'volume_changed', volume: (volume = message.volume) }),
  set_shuffle: ({ enabled }) => tell({ type: 'options_changed', options: Object.assign(options, { shuffle: enabled }) }),
  set_repeat_context: ({ enabled }) =>
    tell({ type: 'options_changed', options: Object.assign(options, { repeat: enabled ? 'context' : 'off' }) }),
  set_repeat_track: ({ enabled }) =>
    tell({ type: 'options_changed', options: Object.assign(options, { repeat: enabled ? 'track' : 'off' }) }),
}

server.on('connection', (socket) => {
  socket.send(JSON.stringify(authState()))
  if (loggedIn) socket.send(JSON.stringify(playbackState()))
  socket.on('message', (text) => {
    const message = JSON.parse(text)
    if (message.type === 'demo') {
      list = message.tracks
      context = message.context
      go(message.index)
    } else if (!loggedIn) socket.send(JSON.stringify({ type: 'error', message: 'command requires authentication' }))
    else commands[message.command]?.(message)
  })
})
server.on('listening', () => {
  write('.device_id', 'demo-device')
  write('ws.addr', '127.0.0.1')
  write('ws.port', String(server.address().port))
})

// Someone picks this device in Spotify a few seconds from now.
setTimeout(() => {
  loggedIn = true
  tell(authState())
  tell(playbackState())
}, 4000)
setInterval(() => status === 'playing' && now() >= list[index].duration_ms && go(index + 1), 500)
process.on('SIGTERM', () => {
  rmSync(join(data, 'ws.port'), { force: true })
  process.exit(0)
})
