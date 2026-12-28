import { expect, test, vi } from 'vitest'
import type { Track } from '@shared/types'
import { advance, type Stage, still } from './song-change'

vi.mock('./bridge', () => ({}))
vi.mock('./state', () => ({}))

const song = (uri: string) => ({ uri }) as Track
const [a, b, c] = [song('a'), song('b'), song('c')]
const run = (stage: Stage, ...actions: Parameters<typeof advance>[1][]) => actions.reduce(advance, stage)

test('a skip centres the cover at once, then slides to the next song', () => {
  const centred = run(still(a), { type: 'skip', to: 'next', sure: true }, { type: 'centred' })
  expect(centred).toMatchObject({ phase: 'centred', shown: a })
  const sliding = run(centred, { type: 'slide', to: b })
  expect(sliding).toMatchObject({ phase: 'sliding', shown: b, leaving: a, back: false })
  expect(run(sliding, { type: 'slid', playing: 'b' })).toMatchObject({ phase: 'still', shown: b, leaving: null })
})

test('going back slides the other way, for every song skipped', () => {
  const press = { type: 'skip', to: 'previous', sure: true } as const
  const first = run(still(c), press, press, { type: 'centred' }, { type: 'slide', to: b })
  expect(first.back).toBe(true)
  const between = run(first, { type: 'slid', playing: 'a' })
  expect(between.phase).toBe('centred')
  expect(run(between, { type: 'slide', to: a })).toMatchObject({ back: true, leaving: b })
})

test('going back that may only restart the song leaves the lyrics open', () => {
  expect(run(still(a), { type: 'skip', to: 'previous', sure: false }).phase).toBe('still')
})

test('a song that ends by itself slides forward, whatever was pressed long before', () => {
  const stage = run(still(a), { type: 'skip', to: 'previous', sure: false }, { type: 'skip-expired' })
  expect(run(stage, { type: 'changed', playing: 'b' }, { type: 'centred' }, { type: 'slide', to: b }).back).toBe(false)
})

test('a skip that changes nothing opens the lyrics again', () => {
  const stage = run(still(a), { type: 'skip', to: 'next', sure: true }, { type: 'centred' }, { type: 'skip-expired' })
  expect(stage).toMatchObject({ phase: 'still', shown: a })
})

test('a skip during a slide waits in the middle for its song', () => {
  const sliding = run(still(a), { type: 'changed', playing: 'b' }, { type: 'centred' }, { type: 'slide', to: b })
  expect(run(sliding, { type: 'skip', to: 'next', sure: true }, { type: 'slid', playing: 'b' }).phase).toBe('centred')
})
