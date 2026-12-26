/** Tint the app with the dominant colour of a cover. */
export async function applyAccent(url: string) {
  const image = new Image()
  image.crossOrigin = 'anonymous'
  image.src = url
  try {
    await image.decode()
  } catch {
    return
  }
  const size = 32
  const canvas = new OffscreenCanvas(size, size)
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(image, 0, 0, size, size)
  const { hue, chroma } = dominant(context.getImageData(0, 0, size, size).data)
  document.documentElement.style.setProperty('--hue', hue.toFixed(1))
  document.documentElement.style.setProperty('--chroma', chroma.toFixed(3))
}

const BINS = 24

/** The hue most of the vivid pixels share, and how vivid they are, in OKLCH. */
export function dominant(rgba: Uint8ClampedArray): { hue: number; chroma: number } {
  const bins = Array.from({ length: BINS }, () => ({ a: 0, b: 0, weight: 0 }))
  let pixels = 0
  for (let i = 0; i < rgba.length; i += 4) {
    const [a, b] = oklab(rgba[i]!, rgba[i + 1]!, rgba[i + 2]!)
    const chroma = Math.hypot(a, b)
    const angle = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1
    const bin = bins[Math.floor(angle * BINS) % BINS]!
    // Squaring lets a small vivid area win over a large dull one.
    bin.a += a * chroma
    bin.b += b * chroma
    bin.weight += chroma
    pixels++
  }
  const best = bins.reduce((top, bin) => (Math.hypot(bin.a, bin.b) > Math.hypot(top.a, top.b) ? bin : top))
  const vivid = best.weight ? Math.hypot(best.a, best.b) / best.weight : 0
  // A black and white cover gives a neutral app, not a random tint.
  const present = best.weight / pixels
  return {
    hue: ((Math.atan2(best.b, best.a) * 180) / Math.PI + 360) % 360,
    chroma: present < 0.004 ? 0 : Math.min(Math.max(vivid, 0.06), 0.13),
  }
}

function oklab(red: number, green: number, blue: number): [a: number, b: number] {
  const linear = (value: number) => (value <= 10 ? value / 3294.6 : ((value / 255 + 0.055) / 1.055) ** 2.4)
  const r = linear(red)
  const g = linear(green)
  const b = linear(blue)
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b)
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b)
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b)
  return [
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ]
}
