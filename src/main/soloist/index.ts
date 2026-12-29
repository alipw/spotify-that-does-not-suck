import { type ChildProcess, execFile, spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync } from 'node:fs'
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { hostname } from 'node:os'
import { join } from 'node:path'
import { promisify } from 'node:util'
import { NOTHING_PLAYING, type Playback, type PlayerStatus, type Track } from '@shared/types'
import { env } from '../env'
import { AppError, messageOf } from '../errors'
import { ensureInstalled, supported } from './install'
import { entityToTrack, type Message, reduce } from './state'

const BUILD_EXPIRED = 10
const START_TIMEOUT = 20_000
/** Soloist announces this many upcoming songs. More have to be asked for. */
const ANNOUNCED = 10
const QUEUE_LENGTH = 50

/**
 * Runs Spotify's Soloist player as a child process, so this computer shows up
 * as a Spotify Connect device, and talks to it over its loopback WebSocket.
 */
export class Soloist extends EventEmitter<{ status: [PlayerStatus]; playback: [Playback]; queue: [Track[]] }> {
  readonly deviceName = `Does Not Suck (${hostname().slice(0, 32)})`
  #root: string
  #data: string
  #status: PlayerStatus = supported() || env.soloist ? { state: 'needs-key' } : { state: 'unsupported' }
  #playback: Playback = NOTHING_PLAYING
  #queue: Track[] = []
  /** Whether the next queue to arrive should be the full one. */
  #queueAsked = false
  #child: ChildProcess | null = null
  #socket: WebSocket | null = null
  /** Bumped by every start and stop; work from an older run gives up. */
  #run = 0

  constructor(root: string) {
    super()
    this.#root = root
    this.#data = join(root, 'data')
  }

  get status() {
    return this.#status
  }
  get playback() {
    return this.#playback
  }
  /** What plays after this song. */
  get queue() {
    return this.#queue
  }

  /** Spotify's id for this device, which Soloist makes once and keeps. */
  deviceId() {
    return readFile(join(this.#data, '.device_id'), 'utf8').then(
      (id) => id.trim(),
      () => null,
    )
  }

  /** Saves the key with Soloist itself, through stdin so it never shows in a process list. */
  async setKey(raw: string) {
    const key = raw.trim()
    if (!/^[!-~]{1,4096}$/.test(key)) throw new AppError('That does not look like a Soloist key.')
    const run = await this.#reset()
    try {
      const program = await this.#install(run)
      await mkdir(this.#data, { recursive: true, mode: 0o700 })
      await new Promise<void>((resolve, reject) => {
        const child = spawn(program, ['setup-api-key', '--data-dir', this.#data], {
          stdio: ['pipe', 'ignore', 'ignore'],
        })
        child.on('error', reject)
        child.on('exit', (code) => (code === 0 ? resolve() : reject(new AppError('Soloist did not accept this key.'))))
        child.stdin.on('error', () => {})
        child.stdin.end(key)
      })
    } catch (error) {
      if (run === this.#run) this.#set({ state: 'failed', message: messageOf(error) })
      return
    }
    if (run === this.#run) await this.start()
  }

  async start(renew = false): Promise<void> {
    if (this.#status.state === 'unsupported') return
    if (!existsSync(join(this.#data, 'credentials', 'api_key'))) {
      this.#set({ state: 'needs-key' })
      return
    }
    this.#set({ state: 'starting' })
    const run = await this.#reset()
    try {
      const program = await this.#install(run, renew)
      if (run !== this.#run) return
      this.#set({ state: 'starting' })
      const child = await this.#launch(program)
      const expired = new Promise<never>((_, reject) => {
        child.on('error', reject)
        child.on('exit', (code) => reject(new Exit(code)))
      })
      // The exit is handled below while starting, and by #exited afterwards.
      expired.catch(() => {})
      const port = await Promise.race([this.#port(), expired])
      if (run !== this.#run) return
      child.on('exit', () => run === this.#run && this.#fail('Soloist stopped. Try starting it again.'))
      this.#connect(port, run)
    } catch (error) {
      if (run !== this.#run) return
      if (error instanceof Exit && error.code === BUILD_EXPIRED && !renew) return this.start(true)
      this.#fail(
        error instanceof Exit
          ? 'Soloist could not start. Check your key and that this computer has sound, then try again.'
          : messageOf(error),
      )
    }
  }

  /** Forget the key and the paired account. */
  async forget() {
    await this.#reset()
    await rm(this.#data, { recursive: true, force: true })
    if (this.#status.state !== 'unsupported') this.#set({ state: 'needs-key' })
  }

  stop() {
    this.#run++
    this.#socket?.close()
    this.#socket = null
    this.#child?.kill()
    this.#child = null
    this.#queue = []
    this.#setPlayback(NOTHING_PLAYING)
  }

  send(command: string, fields: Record<string, unknown> = {}) {
    if (this.#socket?.readyState !== WebSocket.OPEN) throw new AppError('This computer’s player is not running.')
    this.#socket.send(JSON.stringify({ type: 'command', command, ...fields }))
  }

  /** Stop the current run, wait for it to let go of its files, and claim a new one. */
  async #reset() {
    const child = this.#child
    this.stop()
    const run = this.#run
    if (child && child.exitCode === null && child.signalCode === null) {
      await new Promise((done) => child.once('exit', done))
    }
    return run
  }

  async #install(run: number, force = false) {
    if (env.soloist) return env.soloist
    return ensureInstalled(
      this.#root,
      (percent) => run === this.#run && this.#set({ state: 'downloading', percent }),
      force,
    )
  }

  async #launch(program: string) {
    await this.#killStray()
    await Promise.all(['ws.addr', 'ws.port'].map((name) => rm(join(this.#data, name), { force: true })))
    const child = spawn(
      program,
      [
        ['--device-name', this.deviceName],
        ['--data-dir', this.#data],
        ['--cache-dir', join(this.#root, 'cache')],
        ['--cache-size', '1024'],
        ['--ws', '127.0.0.1:0'],
      ].flat(),
      { stdio: 'ignore' },
    )
    this.#child = child
    if (child.pid) await writeFile(join(this.#root, 'pid'), String(child.pid))
    return child
  }

  /** A crash of this app leaves its player running, which blocks the next one. */
  async #killStray() {
    if (process.platform === 'win32') return
    const pid = Number(await readFile(join(this.#root, 'pid'), 'utf8').catch(() => ''))
    if (!pid) return
    try {
      const { stdout } = await promisify(execFile)('ps', ['-p', String(pid), '-o', 'args='])
      // The number may have been reused by an unrelated program.
      if (!stdout.includes(this.#data)) return
      process.kill(pid)
      for (let i = 0; i < 30; i++) {
        await sleep(100)
        process.kill(pid, 0)
      }
      process.kill(pid, 'SIGKILL')
    } catch {
      // Not running.
    }
  }

  async #port() {
    for (const started = Date.now(); Date.now() - started < START_TIMEOUT; ) {
      const port = Number(await readFile(join(this.#data, 'ws.port'), 'utf8').catch(() => ''))
      if (port) return port
      await sleep(50)
    }
    throw new AppError('Soloist took too long to start. Try again.')
  }

  #connect(port: number, run: number, retried = false) {
    const socket = new WebSocket(`ws://127.0.0.1:${port}`)
    let opened = 0
    socket.onopen = () => (opened = Date.now())
    socket.onmessage = ({ data }) => run === this.#run && this.#receive(JSON.parse(String(data)) as Message)
    socket.onclose = () => {
      if (run !== this.#run) return
      // One drop is a hiccup. Dropping straight away again is not.
      const steady = opened > 0 && Date.now() - opened > 30_000
      if (retried && !steady) this.#fail('Lost the connection to Soloist. Try starting it again.')
      else setTimeout(() => run === this.#run && this.#connect(port, run, true), 500)
    }
    this.#socket = socket
  }

  #receive(message: Message) {
    if (message.type === 'queue_changed') return this.#receiveQueue(message)
    if (message.type === 'auth_state') {
      this.#set({ state: message.logged_in ? 'ready' : 'pairing', deviceName: this.deviceName })
      if (message.logged_in) this.#askQueue()
    }
    this.#setPlayback(reduce(this.#playback, message, this.deviceName))
  }

  #askQueue() {
    this.#queueAsked = true
    this.send('get_queue', { limit: QUEUE_LENGTH })
  }

  /** An answer looks just like an announcement, which may leave songs out. */
  #receiveQueue({ upcoming = [] }: Message) {
    if (!this.#queueAsked && upcoming.length >= ANNOUNCED) return this.#askQueue()
    this.#queueAsked = false
    this.#queue = upcoming.map(({ item }) => entityToTrack(item)).filter((track) => track !== null)
    this.emit('queue', this.#queue)
  }

  #fail(message: string) {
    this.stop()
    this.#set({ state: 'failed', message })
  }

  #set(status: PlayerStatus) {
    this.#status = status
    this.emit('status', status)
  }

  #setPlayback(playback: Playback) {
    if (playback === this.#playback) return
    this.#playback = playback
    this.emit('playback', playback)
  }
}

class Exit extends Error {
  readonly code: number | null
  constructor(code: number | null) {
    super(`exited with ${code}`)
    this.code = code
  }
}

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms))
