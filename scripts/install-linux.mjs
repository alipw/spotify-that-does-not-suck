/**
 * `pnpm install-app`: build the app and put it in this user's start menu.
 * Run it again to update. Nothing outside ~/.local is touched.
 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, cpSync, existsSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'

if (process.platform !== 'linux') throw new Error('This installs on Linux only.')

const ID = 'spotify-that-does-not-suck'
const NAME = 'Spotify that does not suck (foundation version)'
const root = join(import.meta.dirname, '..')
const share = process.env.XDG_DATA_HOME || join(homedir(), '.local/share')
const app = join(share, ID)
const desktop = join(share, 'applications', `${ID}.desktop`)
const run = (command, ...args) => execFileSync(command, args, { cwd: root, stdio: 'inherit' })

// `pnpm add` drops Electron's own download. This is instant when it is still there.
run('pnpm', 'exec', 'install-electron')
run('pnpm', 'build')
run('pnpm', 'exec', 'electron-builder', '--linux', 'dir', '--config', 'electron-builder.config.mjs')

// Copy beside the old version, then swap, so a failed copy never leaves half an app.
const built = join(root, 'dist/linux-unpacked')
rmSync(`${app}.new`, { recursive: true, force: true })
cpSync(built, `${app}.new`, { recursive: true, verbatimSymlinks: true })
rmSync(app, { recursive: true, force: true })
renameSync(`${app}.new`, app)
rmSync(join(root, 'dist'), { recursive: true, force: true })

// Spotify's logo is theirs, so it is taken from an installed Spotify, not kept in this repository.
const logo = '/usr/share/icons/hicolor/512x512/apps/spotify.png'
const icons = join(share, 'icons/hicolor')
const [from, to] = existsSync(logo)
  ? [logo, join(icons, '512x512/apps', `${ID}.png`)]
  : [join(root, 'assets/icon.svg'), join(icons, 'scalable/apps', `${ID}.svg`)]
mkdirSync(dirname(to), { recursive: true })
copyFileSync(from, to)

mkdirSync(dirname(desktop), { recursive: true })
writeFileSync(
  desktop,
  `[Desktop Entry]
Type=Application
Name=${NAME}
GenericName=Music Player
Exec="${join(app, ID)}"
Icon=${ID}
Terminal=false
Categories=AudioVideo;Audio;Player;Music;
Keywords=spotify;music;player;streaming;
StartupNotify=true
StartupWMClass=${ID}
`,
)
for (const refresh of ['kbuildsycoca6', 'update-desktop-database']) {
  try {
    execFileSync(refresh, refresh === 'update-desktop-database' ? [dirname(desktop)] : [], { stdio: 'ignore' })
  } catch {
    // Not on every desktop. The menu then notices the file by itself.
  }
}
console.log(`\nInstalled "${NAME}". Find it in your start menu.`)
