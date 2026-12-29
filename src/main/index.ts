import { join } from 'node:path'
import { app, BrowserWindow, ipcMain, Menu, nativeTheme, session, shell } from 'electron'
import { type Commands, EXTERNAL_LINKS, type Events, type Reply } from '@shared/ipc'
import { Auth } from './auth'
import { env } from './env'
import { AppError, messageOf } from './errors'
import { lyrics } from './lyrics'
import { mpris } from './mpris'
import { PlaybackController } from './playback'
import { Soloist } from './soloist'
import { SpotifyClient } from './spotify/client'
import { Library } from './spotify/library'

if (env.userData) app.setPath('userData', env.userData)
if (!app.requestSingleInstanceLock()) app.quit()
else void app.whenReady().then(main)

function main() {
  const auth = new Auth()
  const client = new SpotifyClient(auth)
  const library = new Library(client)
  const soloist = new Soloist(join(app.getPath('userData'), 'soloist'))
  const playback = new PlaybackController(client, soloist)
  let window: BrowserWindow | null = null
  let coverOpen = false
  const paintButtons = () => {
    if (ownTitleBar) window?.setTitleBarOverlay(windowButtons(coverOpen || nativeTheme.shouldUseDarkColors))
  }

  type Handlers = { [K in keyof Commands]: (...args: Parameters<Commands[K]>) => Awaitable<ReturnType<Commands[K]>> }
  const handlers: Handlers = {
    'auth.status': () => auth.status,
    'auth.signIn': (clientId) => auth.signIn(clientId),
    'auth.cancel': () => auth.cancel(),
    'auth.signOut': () => {
      auth.signOut()
      return soloist.forget()
    },

    'player.status': () => soloist.status,
    'player.setKey': (key) => soloist.setKey(key),
    'player.retry': () => soloist.start(),

    'playback.get': () => playback.current,
    'playback.play': (request) => playback.play(request),
    'playback.transport': (command) => playback.transport(command),
    'playback.queue': () => playback.queue(),
    'playback.devices': () => playback.devices(),
    'playback.transfer': (deviceId) => playback.transfer(deviceId),

    'library.playlists': () => library.playlists(),
    'library.liked': (offset) => library.liked(offset),
    'library.contains': (uri) => library.contains(uri),
    'library.save': (uri, saved) => library.save(uri, saved),
    'library.recent': () => library.recent(),
    'library.topTracks': (range) => library.topTracks(range),

    'catalog.playlist': (id) => library.playlist(id),
    'catalog.playlistTracks': (id, offset) => library.playlistTracks(id, offset),
    'catalog.album': (id) => library.album(id),
    'catalog.artist': (id) => library.artist(id),
    'catalog.search': (query) => library.search(query),

    'lyrics.get': (track) => lyrics(track),

    'app.openExternal': (link) => {
      if (Object.hasOwn(EXTERNAL_LINKS, link)) void shell.openExternal(EXTERNAL_LINKS[link])
    },
    'app.coverOpen': (open) => {
      coverOpen = open
      paintButtons()
    },
  }

  ipcMain.handle('command', async (event, name: string, args: unknown[]): Promise<Reply<unknown>> => {
    if (event.senderFrame !== window?.webContents.mainFrame || !Object.hasOwn(handlers, name)) {
      return { ok: false, status: 0, message: 'Not allowed.' }
    }
    try {
      const handler = handlers[name as keyof Commands] as (...args: unknown[]) => unknown
      return { ok: true, value: await handler(...args) }
    } catch (error) {
      if (!(error instanceof AppError)) console.error(name, error)
      return { ok: false, status: error instanceof AppError ? error.status : 0, message: messageOf(error) }
    }
  })

  const push = <E extends keyof Events>(event: E, payload: Events[E]) => window?.webContents.send(event, payload)
  const watch = () =>
    playback.watch(auth.status.state === 'signed-in' && !!window && window.isVisible() && !window.isMinimized())

  auth.on('status', (status) => {
    push('auth', status)
    if (status.state === 'signed-in') void soloist.start()
    if (status.state === 'signed-out') {
      // Keeps the pairing: this also happens when a session expires.
      soloist.stop()
      playback.reset()
    }
    watch()
  })
  soloist.on('status', (status) => push('player', status))
  playback.on('playback', (state) => push('playback', state))
  playback.on('queue', () => push('queue', null))
  playback.on('skip', (to) => push('skip', to))

  const raise = () => {
    if (window?.isMinimized()) window.restore()
    window?.focus()
  }
  if (process.platform === 'linux') {
    const update = mpris({
      current: () => playback.current,
      transport: (command) => playback.transport(command),
      toggle: () => playback.toggle(),
      raise,
      quit: () => app.quit(),
    })
    playback.on('playback', update)
  }

  Menu.setApplicationMenu(null)
  session.defaultSession.setPermissionRequestHandler((_contents, _permission, decide) => decide(false))
  window = createWindow()
  for (const event of ['show', 'hide', 'minimize', 'restore'] as const) window.on(event as 'show', watch)
  window.on('closed', () => (window = null))
  nativeTheme.on('updated', paintButtons)

  app.on('second-instance', raise)
  app.on('window-all-closed', () => app.quit())
  app.on('will-quit', () => soloist.stop())

  if (auth.status.state === 'signed-in') void soloist.start()
}

type Awaitable<T> = T | Promise<T>

/** macOS keeps its own title bar. Elsewhere the page reaches the top edge, with the window buttons drawn over it. */
const ownTitleBar = process.platform !== 'darwin'

const windowButtons = (dark: boolean) => ({
  color: '#00000000',
  symbolColor: dark ? '#f2f2f2' : '#262626',
  height: 40,
})

function createWindow() {
  const window = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 760,
    minHeight: 480,
    show: false,
    title: 'Spotify that does not suck (foundation version)',
    backgroundColor: nativeTheme.shouldUseDarkColors ? '#141414' : '#f7f7f7',
    ...(ownTitleBar && {
      titleBarStyle: 'hidden',
      titleBarOverlay: windowButtons(nativeTheme.shouldUseDarkColors),
    }),
    webPreferences: { preload: join(import.meta.dirname, '../preload/index.cjs') },
  })
  window.once('ready-to-show', () => window.show())
  // The window only ever shows the app itself.
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
  window.webContents.on('will-navigate', (event) => event.preventDefault())
  if (!app.isPackaged) {
    window.webContents.on('before-input-event', (_event, input) => {
      if (input.type === 'keyDown' && input.key === 'F12') window.webContents.toggleDevTools()
    })
  }

  const devServer = process.env.ELECTRON_RENDERER_URL
  if (!app.isPackaged && devServer) void window.loadURL(devServer)
  else void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  return window
}
