import { useState } from 'preact/hooks'
import type { GameEvent } from '../core/types'
import { useNewEvents } from './controller'

export const ANNOUNCE_MS = 10_000

/** The events currently being announced. Every new one is, to every player; undone ones drop off. */
export function useAnnouncements(log: GameEvent[] | undefined, onNew: (e: GameEvent) => void) {
  const [showing, setShowing] = useState<number[]>([])
  const dismiss = (seq: number) => setShowing((all) => all.filter((x) => x !== seq))
  useNewEvents(log, (e) => {
    setShowing((all) => [...all, e.seq].slice(-3))
    setTimeout(() => dismiss(e.seq), ANNOUNCE_MS)
    onNew(e)
  })
  const events = (log ?? []).filter((e) => showing.includes(e.seq) && !e.undone)
  return { events, dismiss }
}
