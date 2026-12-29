import { NOTHING_PLAYING, type Playback, type Ref, type Repeat, type Track } from '@shared/types'
import { cover } from '../spotify/convert'

/** https://developer.spotify.com/documentation/soloist/reference/websocket-api */
export interface Entity {
  uri?: string
  entity_type?: string
  decorations?: {
    identity?: { name?: string }
    visual_identity?: { cover?: { url: string; size?: string }[] }
    parent?: { entity?: Entity }
    creators?: { entity?: Entity }[]
    playback?: { duration_ms?: number; content_ratings?: string[] }
  }
}
interface Position {
  position_ms?: number
  timestamp_ms?: number
  speed?: number
}
export interface Message {
  type: string
  status?: string
  is_active?: boolean
  logged_in?: boolean
  volume?: number
  item?: Entity | null
  context?: Entity | null
  position?: Position
  options?: { shuffle?: boolean; repeat?: Repeat }
  message?: string
  upcoming?: { item?: Entity }[]
}

const WIDTHS: Record<string, number> = { small: 64, default: 300, large: 640 }

const ref = (entity?: Entity): Ref => ({
  id: entity?.uri?.split(':').at(-1) ?? '',
  name: entity?.decorations?.identity?.name ?? '',
})

export function entityToTrack(entity?: Entity | null): Track | null {
  if (!entity?.uri || (entity.entity_type !== 'track' && entity.entity_type !== 'episode')) return null
  const { decorations = {} } = entity
  const parent = decorations.parent?.entity
  const isTrack = entity.entity_type === 'track'
  return {
    uri: entity.uri,
    name: decorations.identity?.name ?? '',
    durationMs: decorations.playback?.duration_ms ?? 0,
    explicit: decorations.playback?.content_ratings?.includes('explicit') ?? false,
    playable: true,
    artists: isTrack
      ? (decorations.creators ?? []).map((creator) => ref(creator.entity))
      : [{ id: '', name: ref(parent).name }],
    album: isTrack && parent ? ref(parent) : null,
    cover: cover(
      decorations.visual_identity?.cover?.map(({ url, size }) => ({ url, width: WIDTHS[size ?? ''] ?? 1280 })),
    ),
    isrc: null,
  }
}

/**
 * Folds one Soloist message into the playback state. Returns the same object
 * when nothing changed. `source` is `local` only while this computer is the
 * account's active device.
 */
export function reduce(state: Playback, message: Message, deviceName: string, now = Date.now()): Playback {
  switch (message.type) {
    case 'auth_state':
      return message.logged_in ? withActive(state, message, deviceName) : NOTHING_PLAYING
    case 'device_changed':
      return withActive(state, message, deviceName)
    case 'playback_state':
      return withActive(
        {
          ...state,
          playing: isPlaying(message.status),
          track: entityToTrack(message.item),
          contextUri: message.context?.uri || null,
          volume: message.volume ?? state.volume,
          shuffle: message.options?.shuffle ?? false,
          repeat: message.options?.repeat ?? 'off',
          ...anchor(message.position, now),
        },
        message,
        deviceName,
      )
    case 'track_changed':
      return { ...state, track: entityToTrack(message.item), positionMs: 0, at: now }
    case 'playback_changed': {
      const playing = isPlaying(message.status)
      // Freeze or restart the clock here; position_sync corrects it when it comes.
      const positionMs = state.playing ? state.positionMs + (now - state.at) : state.positionMs
      return playing === state.playing ? state : { ...state, playing, positionMs, at: now }
    }
    case 'position_sync':
      return { ...state, ...anchor(message.position, now) }
    case 'volume_changed':
      return { ...state, volume: message.volume ?? state.volume }
    case 'context_changed':
      return { ...state, contextUri: message.context?.uri || null }
    case 'options_changed':
      return {
        ...state,
        shuffle: message.options?.shuffle ?? state.shuffle,
        repeat: message.options?.repeat ?? state.repeat,
      }
    default:
      return state
  }
}

const isPlaying = (status?: string) => status === 'playing' || status === 'buffering'

const withActive = (state: Playback, message: Message, deviceName: string): Playback =>
  message.is_active === undefined
    ? state
    : { ...state, source: message.is_active ? 'local' : 'none', deviceName: message.is_active ? deviceName : '' }

const anchor = (position: Position | undefined, now: number) => ({
  positionMs: position?.position_ms ?? 0,
  // A stopped position does not age, however old its timestamp is.
  at: position?.speed && position.timestamp_ms ? position.timestamp_ms : now,
})
