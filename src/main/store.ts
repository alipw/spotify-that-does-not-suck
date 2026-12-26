import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { app, safeStorage } from 'electron'
import { AppError } from './errors'

const pathOf = (name: string) => join(app.getPath('userData'), name)

/** Write beside the file, then swap, so a crash never leaves half a file. */
function writePrivate(path: string, data: string | Buffer) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(`${path}.tmp`, data, { mode: 0o600 })
  renameSync(`${path}.tmp`, path)
}

interface Settings {
  clientId?: string
}

export function readSettings(): Settings {
  try {
    return JSON.parse(readFileSync(pathOf('settings.json'), 'utf8')) as Settings
  } catch {
    return {}
  }
}

export function updateSettings(patch: Settings) {
  writePrivate(pathOf('settings.json'), JSON.stringify({ ...readSettings(), ...patch }, null, 2))
}

/** One secret, encrypted with the desktop's keyring (KWallet, Keychain, DPAPI). */
export const refreshToken = {
  exists: () => existsSync(pathOf('session.bin')),
  async read(): Promise<string | null> {
    if (!refreshToken.exists()) return null
    try {
      return (await safeStorage.decryptStringAsync(readFileSync(pathOf('session.bin')))).result
    } catch {
      throw new AppError('Your saved sign-in is locked. Unlock your keyring, or sign out and in again.')
    }
  },
  /** Encrypting takes a moment; `stillWanted` is asked again before anything is written. */
  async write(token: string, stillWanted: () => boolean) {
    let sealed: Buffer
    try {
      sealed = await safeStorage.encryptStringAsync(token)
    } catch {
      throw new AppError('Your keyring is not available, so the sign-in cannot be saved safely.')
    }
    if (stillWanted()) writePrivate(pathOf('session.bin'), sealed)
  },
  clear() {
    rmSync(pathOf('session.bin'), { force: true })
  },
}
