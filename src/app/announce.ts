import { useState } from 'preact/hooks'
import type { GameEvent } from '../core/types'
import { useApp, useNewEvents } from './controller'

/** The events currently being announced. Every new one is, to every player; undone ones drop off. */
export function useAnnouncements(log: GameEvent[] | undefined, onNew: (e: GameEvent) => void) {
  const [showing, setShowing] = useState<number[]>([])
  const ms = useApp().settings.popupSeconds * 1000
  const dismiss = (seq: number) => setShowing((all) => all.filter((x) => x !== seq))
  useNewEvents(log, (e) => {
    setShowing((all) => [...all, e.seq].slice(-3))
    setTimeout(() => dismiss(e.seq), ms)
    onNew(e)
  })
  const events = (log ?? []).filter((e) => showing.includes(e.seq) && !e.undone)
  return { events, dismiss }
}
