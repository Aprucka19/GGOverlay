/**
 * Undo for looks, layout and timing. Camera sharing, game rules and connections are left out on
 * purpose, so undoing a resize can never turn a camera back on or change a game in progress.
 */
import type { Settings } from '../app/store'

const KEPT = ['cameras', 'game', 'relays', 'sources', 'ice']
const MAX_STEPS = 30
/** Changes to the same settings closer together than this are one step, such as a slider drag. */
const SAME_STEP_MS = 1500

export interface History {
  steps: Partial<Settings>[]
  /** What the latest step changed, and when it was last touched. */
  last: string
  at: number
}
export const NO_HISTORY: History = { steps: [], last: '', at: 0 }

const undoable = (s: Settings): Partial<Settings> => Object.fromEntries(Object.entries(s).filter(([k]) => !KEPT.includes(k)))

/** Which pieces of which layouts differ, so dragging one and then another are two steps. */
function movedPieces(before: Settings['layouts'] = {}, after: Settings['layouts']): string {
  return Object.entries(after)
    .flatMap(([game, spots]) =>
      Object.entries(spots)
        .filter(([piece, at]) => JSON.stringify(at) !== JSON.stringify((before[game] as Record<string, unknown> | undefined)?.[piece]))
        .map(([piece]) => `${game}.${piece}`),
    )
    .join()
}

export function record(history: History, before: Settings, patch: Partial<Settings>, now: number): History {
  const changed = (Object.keys(patch) as (keyof Settings)[]).filter((k) => !KEPT.includes(k) && patch[k] !== before[k])
  if (!changed.length) return history
  const last = changed.map((k) => (k === 'layouts' ? movedPieces(before.layouts, patch.layouts!) : k)).sort().join()
  if (last === history.last && now - history.at < SAME_STEP_MS) return { ...history, at: now }
  return { steps: [...history.steps, undoable(before)].slice(-MAX_STEPS), last, at: now }
}

export function undo(history: History, current: Settings): { history: History; settings: Settings } | null {
  const previous = history.steps.at(-1)
  if (!previous) return null
  return { settings: { ...current, ...previous }, history: { steps: history.steps.slice(0, -1), last: '', at: 0 } }
}
