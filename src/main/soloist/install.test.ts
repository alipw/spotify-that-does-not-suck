import { expect, test } from 'vitest'
import { parseVersion } from './install'

const DAY = 86_400_000
const BUILT = 1_798_221_707_000
const text = 'soloist 2.1.1.16 build 1798221707 (20261225) (gf827bc67b2) (linux/x86_64)'

test('reads the version and build date', () => {
  expect(parseVersion(text, BUILT + DAY)).toEqual({ version: '2.1.1.16', built: BUILT })
})

test('refuses an expired or unrecognised build', () => {
  expect(() => parseVersion(text, BUILT + 90 * DAY)).toThrow(/expired/)
  expect(() => parseVersion('something else')).toThrow()
})
