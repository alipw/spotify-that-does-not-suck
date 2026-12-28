import type { ButtonHTMLAttributes, ReactNode } from 'react'
import type { Cover as CoverType } from '@shared/types'
import { Music2, Pause, Play } from 'lucide-react'
import { play, toggle } from '../lib/controls'
import { playback } from '../lib/state'

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement>

export function Button({ primary, className = '', ...props }: ButtonProps & { primary?: boolean }) {
  const look = primary ? 'bg-accent text-on-accent hover:brightness-110' : 'bg-raised hover:bg-line'
  return (
    <button
      type="button"
      className={`inline-flex h-9 shrink-0 items-center gap-2 rounded-full px-4 font-medium disabled:opacity-50 ${look} ${className}`}
      {...props}
    />
  )
}

export function IconButton({ label, on, className = '', ...props }: ButtonProps & { label: string; on?: boolean }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={on}
      className={`grid size-9 shrink-0 place-items-center rounded-full disabled:opacity-40 ${on ? 'text-accent' : 'text-muted hover:text-fg'} ${className}`}
      {...props}
    />
  )
}

/** Play for a whole album or playlist. Becomes pause while it is what's playing. */
export function PlayContext({ uri }: { uri: string }) {
  const { contextUri, playing } = playback.use()
  const current = contextUri === uri
  return (
    <Button primary onClick={() => (current ? toggle() : play({ contextUri: uri }))}>
      {current && playing ? <Pause size={16} fill="currentColor" /> : <Play size={16} fill="currentColor" />}
      {current && playing ? 'Pause' : 'Play'}
    </Button>
  )
}

export function Cover(props: { cover?: CoverType | null; size?: keyof CoverType; className?: string }) {
  const { cover, size = 'small', className = '' } = props
  const shape = `shrink-0 bg-raised object-cover ${className}`
  if (cover) {
    // The small one is already loaded, so it stands in while the full one arrives.
    const style = size === 'full' ? { background: `url("${cover.small}") center / cover` } : undefined
    return <img src={cover[size]} alt="" loading={size === 'full' ? 'eager' : 'lazy'} className={shape} style={style} />
  }
  return (
    <div className={`grid place-items-center text-muted ${shape}`}>
      <Music2 size={size === 'small' ? 16 : 32} />
    </div>
  )
}

export function PageHeader(props: {
  title: string
  detail?: ReactNode
  cover?: CoverType | null
  showCover?: boolean
  children?: ReactNode
}) {
  return (
    <header className="mb-7 flex items-end gap-6">
      {props.showCover && <Cover cover={props.cover} size="large" className="size-44 rounded-lg shadow-lg" />}
      <div className="min-w-0">
        <h1 className="line-clamp-2 text-4xl font-semibold tracking-tight text-balance">{props.title}</h1>
        {props.detail && <p className="mt-2 text-muted">{props.detail}</p>}
        {props.children && <div className="mt-5 flex gap-2">{props.children}</div>}
      </div>
    </header>
  )
}

export const SectionTitle = ({ children }: { children: ReactNode }) => (
  <h2 className="mb-3 text-lg font-semibold tracking-tight">{children}</h2>
)

export const Note = ({ children }: { children: ReactNode }) => <p className="max-w-prose py-3 text-muted">{children}</p>

export function Failure({ error, retry }: { error: Error; retry: () => void }) {
  return (
    <div className="flex items-center gap-4 py-3">
      <p className="text-muted">{error.message}</p>
      <Button onClick={retry}>Try again</Button>
    </div>
  )
}
