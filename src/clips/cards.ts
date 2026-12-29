import { drinksFromSips } from '../core/format'

/** Where the camera cards go on a clip, and what they say. */

export interface Box {
  x: number
  y: number
  w: number
  h: number
}

/** A column of 4:3 cards down the left side, smaller when more people need to fit. */
export function cardBoxes(width: number, height: number, count: number): Box[] {
  if (!count) return []
  const margin = Math.round(height * 0.02)
  const gap = Math.round(margin / 2)
  const tallest = (height - 2 * margin - gap * (count - 1)) / count
  const w = Math.floor(Math.min(width * 0.17, (tallest * 4) / 3))
  const h = Math.floor((w * 3) / 4)
  const top = Math.round((height - count * h - (count - 1) * gap) / 2)
  return Array.from({ length: count }, (_, i) => ({ x: margin, y: top + i * (h + gap), w, h }))
}

export interface Tally {
  /** performance.now() when the counts became these. */
  at: number
  sips: Record<string, number>
}

/** Keeps the counts as they change, going back far enough to cover a whole clip. */
export function noteSips(history: Tally[], at: number, sips: Record<string, number>, keepMs = 60_000) {
  if (JSON.stringify(history.at(-1)?.sips) !== JSON.stringify(sips)) history.push({ at, sips })
  // The newest of the old ones still says what the counts were when the clip began.
  while (history.length > 1 && history[1].at < at - keepMs) history.shift()
}

export function sipsAt(history: Tally[], at: number, player: string): number {
  const then = history.filter((t) => t.at <= at).at(-1) ?? history[0]
  return then?.sips[player] ?? 0
}

export function drinksLabel(sips: number) {
  const drinks = drinksFromSips(sips)
  return `${drinks} drink${drinks === '1' ? '' : 's'}`
}
