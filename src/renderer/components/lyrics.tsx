import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type LyricLine, type Lyrics as LyricsType, type Playback, positionAt } from '@shared/types'
import { transport } from '../lib/controls'
import { playback } from '../lib/state'

/** After scrolling by hand, leave the lyrics where they are for this long. */
const BROWSING = 4000

/** Lyrics that follow the song `uri`. Choosing a line plays from there. */
export function Lyrics({ uri, lyrics: { lines, synced } }: { uri: string; lyrics: LyricsType }) {
  const latest = playback.use()
  // They stay up for a moment once another song plays, and should not follow that one.
  const [state, setState] = useState(latest)
  if (latest !== state && latest.track?.uri === uri) setState(latest)
  const current = useCurrentLine(state, synced ? lines : NONE)
  const box = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLButtonElement>(null)
  const browsedAt = useRef(0)

  const [follow] = useState(() => (behavior: ScrollBehavior) => {
    // The observer below can still report once after the lyrics have gone.
    if (!box.current || Date.now() - browsedAt.current < BROWSING) return
    const top = active.current ? active.current.offsetTop - box.current.clientHeight * 0.3 : 0
    box.current.scrollTo({ top, behavior })
  })
  useLayoutEffect(() => {
    if (synced) follow(matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth')
  }, [current, synced, follow])
  // Lines wrap differently at another size. This also places the first one, without a scroll.
  useEffect(() => {
    if (!synced) return
    const observer = new ResizeObserver(() => follow('instant'))
    observer.observe(box.current!)
    return () => observer.disconnect()
  }, [synced, follow])

  const browse = () => (browsedAt.current = Date.now())

  return (
    <div
      ref={box}
      onWheel={browse}
      onTouchMove={browse}
      className="relative size-full overflow-y-auto mask-y-from-85% text-[clamp(18px,1.7cqw,30px)] leading-tight font-semibold tracking-tight [scrollbar-width:none]"
    >
      {/* Room for the first and last lines to reach the reading position. */}
      <div className={synced ? 'pt-[30cqh] pb-[60cqh]' : 'py-[15cqh]'}>
        {lines.map((line, i) =>
          synced ? (
            <button
              key={i}
              ref={i === current ? active : undefined}
              type="button"
              aria-current={i === current || undefined}
              onClick={() => {
                browsedAt.current = 0
                void transport({ type: 'seek', positionMs: line.atMs })
              }}
              className={`block w-[88%] origin-left py-[0.55em] text-left text-balance transition duration-300 motion-reduce:transition-none ${i === current ? 'scale-112 text-accent' : 'text-fg/50 hover:text-fg'}`}
            >
              {line.text || '♪'}
            </button>
          ) : (
            <p key={i} className="min-h-[1em] py-[0.3em] text-fg/85">
              {line.text}
            </p>
          ),
        )}
      </div>
    </div>
  )
}

const NONE: LyricLine[] = []

/** Index of the line being sung, or -1 before the first. */
function useCurrentLine(state: Playback, lines: LyricLine[]) {
  const [, wake] = useState(0)
  const position = positionAt(state)
  const current = lines.findLastIndex((line) => line.atMs <= position)
  const next = lines[current + 1]?.atMs

  // Sleep until the next line instead of checking all the time.
  useEffect(() => {
    if (!state.playing || next === undefined) return
    const timer = setTimeout(() => wake((n) => n + 1), Math.max(next - positionAt(state), 0) + 10)
    return () => clearTimeout(timer)
  })
  return current
}
