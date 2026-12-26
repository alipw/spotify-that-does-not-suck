import { expect, test } from 'vitest'
import { dominant } from './accent'

const pixels = (...colours: [number, number, number, number][]) =>
  new Uint8ClampedArray(colours.flatMap(([r, g, b, count]) => Array.from({ length: count }, () => [r, g, b, 255]).flat()))

test('a vivid patch wins over a dull background', () => {
  const { hue, chroma } = dominant(pixels([40, 38, 36, 900], [220, 30, 40, 100]))
  expect(hue).toBeGreaterThan(10)
  expect(hue).toBeLessThan(40)
  expect(chroma).toBeCloseTo(0.13)
})

test('a black and white cover is neutral', () => {
  expect(dominant(pixels([0, 0, 0, 500], [255, 255, 255, 500])).chroma).toBe(0)
})
