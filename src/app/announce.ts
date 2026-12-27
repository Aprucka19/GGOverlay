import { useRef, useState } from 'preact/hooks'
import type { GameEvent } from '../core/types'
import { useNewEvents } from './controller'

export const ANNOUNCE_MS = 10_000

/**
 * The events currently being announced. Every new one is, to every player; undone ones drop off.
 * A new event restarts the clock for all of them, so a run of penalties stays up together.
 */
export function useAnnouncements(log: GameEvent[] | undefined, onNew: (e: GameEvent) => void, keep = 3) {
  const [showing, setShowing] = useState<number[]>([])
  const clock = useRef(0)
  const dismiss = (seq: number) => setShowing((all) => all.filter((x) => x !== seq))
  const clear = () => setShowing([])
  useNewEvents(log, (e) => {
    setShowing((all) => [...all, e.seq].slice(-keep))
    clearTimeout(clock.current)
    clock.current = window.setTimeout(clear, ANNOUNCE_MS)
    onNew(e)
  })
  const events = (log ?? []).filter((e) => showing.includes(e.seq) && !e.undone)
  return { events, dismiss, clear }
}
