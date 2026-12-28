import { expect, test } from 'vitest'
import { cover, page, playlist, track } from './convert'

test('picks the smallest covers that stay sharp', () => {
  const images = [640, 300, 64].map((width) => ({ url: String(width), width }))
  expect(cover(images)).toEqual({ small: '64', large: '300', full: '640' })
  expect(cover([{ url: 'only' }])).toEqual({ small: 'only', large: 'only', full: 'only' })
  expect(cover([])).toBeNull()
})

test('a page skips empty rows but still advances past them', () => {
  const raw = { items: [{ uri: 'spotify:track:1' }, null, {}], total: 9, offset: 3, next: 'more' }
  expect(page(raw, (row) => track(row))).toMatchObject({ items: [{ uri: 'spotify:track:1' }], total: 9, next: 6 })
})

test('reads playlist sizes under both the old and the new name', () => {
  expect(playlist({ id: 'p', items: { total: 3 } })?.total).toBe(3)
  expect(playlist({ id: 'p', tracks: { total: 4 } })?.total).toBe(4)
  expect(playlist({ id: 'p' })?.total).toBeNull()
})
