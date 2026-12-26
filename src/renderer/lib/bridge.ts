import type { Bridge, Commands, Events } from '@shared/ipc'

declare global {
  interface Window {
    bridge: Bridge
  }
}

export class CommandError extends Error {
  readonly status: number
  constructor(message: string, status: number) {
    super(message)
    this.status = status
  }
}

/** Ask the main process to do something. Rejects with a message fit to show. */
export async function call<K extends keyof Commands>(
  command: K,
  ...args: Parameters<Commands[K]>
): Promise<ReturnType<Commands[K]>> {
  const reply = await window.bridge.invoke(command, ...args)
  if (!reply.ok) throw new CommandError(reply.message, reply.status)
  return reply.value as ReturnType<Commands[K]>
}

export const on = <E extends keyof Events>(event: E, listener: (payload: Events[E]) => void) =>
  window.bridge.on(event, listener as (payload: unknown) => void)
