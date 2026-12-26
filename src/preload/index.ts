import { contextBridge, ipcRenderer } from 'electron'
import type { Bridge } from '@shared/ipc'

const EVENTS = ['auth', 'player', 'playback']

const bridge: Bridge = {
  invoke: (command, ...args) => ipcRenderer.invoke('command', command, args),
  on: (event, listener) => {
    if (!EVENTS.includes(event)) throw new Error(`Unknown event ${event}`)
    const handler = (_: unknown, payload: unknown) => listener(payload)
    ipcRenderer.on(event, handler)
    return () => ipcRenderer.off(event, handler)
  },
}

contextBridge.exposeInMainWorld('bridge', bridge)
