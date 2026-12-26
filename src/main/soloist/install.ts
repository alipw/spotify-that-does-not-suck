import { execFile } from 'node:child_process'
import { chmod, lstat, mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { AppError } from '../errors'

const run = promisify(execFile)

const CDN = 'https://soloist-builds.spotifycdn.com'
const ARCHIVES: Record<string, string> = {
  'linux-x64': 'soloist_release_x86_64.tar.gz',
  'linux-arm64': 'soloist_release_arm64.tar.gz',
  'darwin-arm64': 'soloist_release_osx_arm64.tar.gz',
  'win32-x64': 'soloist_release_windows_x86_64.zip',
}
const PROGRAM = process.platform === 'win32' ? 'soloist.exe' : 'soloist'
const SIZE_LIMIT = 80 * 1024 * 1024

const DAY = 86_400_000
/** Spotify's builds stop working 90 days after they are made. */
const LIFETIME = 90 * DAY
const RENEW_AFTER = 60 * DAY

export const supported = () => `${process.platform}-${process.arch}` in ARCHIVES

interface Build {
  version: string
  /** Build date, ms since the epoch. */
  built: number
}

/**
 * Path of a Soloist that runs today, downloading one when there is none or
 * the installed one is getting old. `force` replaces it regardless.
 */
export async function ensureInstalled(root: string, onProgress: (percent: number) => void, force = false) {
  const program = join(root, 'current', PROGRAM)
  const age = Date.now() - ((await readBuild(root))?.built ?? 0)
  if (!force && age < RENEW_AFTER) return program
  try {
    await download(root, onProgress)
  } catch (error) {
    // A failed renewal is no reason to stop a player that still works.
    if (force || age >= LIFETIME) throw error
  }
  return program
}

async function readBuild(root: string): Promise<Build | null> {
  try {
    await lstat(join(root, 'current', PROGRAM))
    return JSON.parse(await readFile(join(root, 'current', 'build.json'), 'utf8')) as Build
  } catch {
    return null
  }
}

async function download(root: string, onProgress: (percent: number) => void) {
  const archive = ARCHIVES[`${process.platform}-${process.arch}`]
  if (!archive) throw new AppError('Spotify has no Soloist build for this computer.')

  const stage = join(root, 'staging')
  await rm(stage, { recursive: true, force: true })
  await mkdir(stage, { recursive: true, mode: 0o700 })
  try {
    onProgress(0)
    const file = join(root, archive)
    await writeFile(file, await fetchArchive(`${CDN}/${archive}`, onProgress))
    // Present on every supported system; Windows' tar also reads zip files.
    await run('tar', ['-xf', file, '-C', stage])
    await rm(file, { force: true })

    const program = join(stage, PROGRAM)
    if (!(await lstat(program)).isFile()) throw new AppError('Spotify sent an unexpected Soloist archive.')
    await chmod(program, 0o700)
    const { stdout } = await run(program, ['--version'], { timeout: 10_000 })
    await writeFile(join(stage, 'build.json'), JSON.stringify(parseVersion(stdout)))

    const current = join(root, 'current')
    await rm(current, { recursive: true, force: true })
    await rename(stage, current)
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('Soloist could not be downloaded. Check your connection and try again.')
  } finally {
    await rm(stage, { recursive: true, force: true })
  }
}

async function fetchArchive(url: string, onProgress: (percent: number) => void): Promise<Buffer> {
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000), redirect: 'error' })
  if (!response.ok || !response.body) throw new AppError(`Spotify's download server answered ${response.status}.`)
  const total = Number(response.headers.get('content-length')) || 0
  const chunks: Uint8Array[] = []
  let received = 0
  let shown = 0
  for await (const chunk of response.body) {
    received += chunk.length
    if (received > SIZE_LIMIT) throw new AppError('Spotify sent an unexpected Soloist archive.')
    chunks.push(chunk)
    const percent = total ? Math.floor((received / total) * 100) : 0
    if (percent > shown) onProgress((shown = percent))
  }
  return Buffer.concat(chunks)
}

/** `soloist 2.1.1.16 build 1798221707 (20261225) …` */
export function parseVersion(text: string, now = Date.now()): Build {
  const match = /^soloist (\S+) build (\d+)/.exec(text)
  if (!match) throw new AppError('Spotify sent an unexpected Soloist build.')
  const built = Number(match[2]) * 1000
  if (now - built >= LIFETIME) {
    throw new AppError("Spotify's current Soloist build has expired. Check this computer's date, or try again later.")
  }
  return { version: match[1]!, built }
}
