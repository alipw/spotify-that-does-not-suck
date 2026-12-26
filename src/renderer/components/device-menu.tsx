import { useQuery } from '@tanstack/react-query'
import { Check } from 'lucide-react'
import { type ReactNode, useState } from 'react'
import { call } from '../lib/bridge'
import { player, showError } from '../lib/state'
import { PlayerSetup, usePlayerSummary } from './player-setup'

/** Where the music comes out, and the way into setting up this computer. */
export function DeviceMenu({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        popoverTarget="devices"
        aria-label="Devices"
        title="Devices"
        className="flex h-9 min-w-9 items-center justify-center gap-2 rounded-full px-2 text-[13px] text-muted hover:text-fg"
      >
        {children}
      </button>
      <div
        id="devices"
        popover="auto"
        onToggle={(event) => setOpen(event.newState === 'open')}
        className="fixed inset-auto right-4 bottom-24 w-72 rounded-xl border border-line bg-panel p-2 text-fg shadow-xl"
      >
        {open && <Devices />}
      </div>
    </>
  )
}

function Devices() {
  const devices = useQuery({ queryKey: ['devices'], queryFn: () => call('playback.devices'), staleTime: 0, gcTime: 0 })
  const ready = player.use()?.state === 'ready'
  const summary = usePlayerSummary()
  const [setup, setSetup] = useState(false)
  const row = 'flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left hover:bg-raised'

  const choose = (id: string) => {
    document.getElementById('devices')?.hidePopover()
    call('playback.transfer', id).catch(showError)
  }

  return (
    <>
      {!ready && (
        <button type="button" className={row} onClick={() => setSetup(true)}>
          <span className="min-w-0 flex-1">
            This computer
            <span className="block text-[13px] text-muted">{summary}</span>
          </span>
        </button>
      )}
      {devices.data?.map((device) => (
        <button key={device.id} type="button" className={row} onClick={() => choose(device.id)}>
          <span className="min-w-0 flex-1 truncate">{device.local ? 'This computer' : device.name}</span>
          {device.active && <Check size={16} aria-label="Active" className="text-accent" />}
        </button>
      ))}
      {devices.isPending && <p className="px-3 py-2.5 text-muted">Looking for devices…</p>}
      {devices.error && <p className="px-3 py-2.5 text-muted">{devices.error.message}</p>}
      {devices.data?.length === 0 && <p className="px-3 py-2.5 text-muted">No other devices are on.</p>}
      {setup && <PlayerSetup onClose={() => setSetup(false)} />}
    </>
  )
}
