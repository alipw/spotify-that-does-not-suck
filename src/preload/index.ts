import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge, Events } from '@shared/ipc'

// Written as an object so that TypeScript asks for a missing one.
const EVENTS: Record<keyof Events, true> = { auth: true, player: true, playback: true, queue: true, skip: true }

const bridge: Bridge = {
  invoke: (command, ...args) => ipcRenderer.invoke('command', command, args),
  on: (event, listener) => {
    if (!Object.hasOwn(EVENTS, event)) throw new Error(`Unknown event ${event}`)
    const handler = (_: unknown, payload: unknown) => listener(payload)
    ipcRenderer.on(event, handler)
    return () => ipcRenderer.off(event, handler)
  },
}

contextBridge.exposeInMainWorld('bridge', bridge)
