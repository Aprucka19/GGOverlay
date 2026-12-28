/**
 * Who is still drinking. Each penalty opens a round, which lasts until all its drinkers have pressed
 * Done or gone offline. A drinker can set one aside with Wait, and is set aside for them if they never
 * answer: it is still owed, but no camera stays up for it. Pure, and owned by the host.
 */

export interface Round {
  /** The log event that opened it, so undoing the event closes it. */
  seq: number
  /** Host clock time after which we stop waiting with the camera up. */
  until: number
  drinkers: string[]
  done: string[]
  /** Drinkers who will get to it later. */
  later?: string[]
}

/** How this game handles drinks. The host sets it, so every screen agrees on who is still drinking. */
export interface GameOptions {
  /** Track who is still drinking, with cameras and a Done button. */
  drinkCheck: boolean
  /** How long to wait for Done; 0 is automatic, longer for bigger drinks. */
  waitSeconds: number
}
export const DEFAULT_OPTIONS: GameOptions = { drinkCheck: true, waitSeconds: 0 }

export function sanitizeOptions(o: Partial<GameOptions> | undefined): GameOptions {
  const wait = Math.round(Number(o?.waitSeconds))
  return { drinkCheck: o?.drinkCheck !== false, waitSeconds: wait > 0 ? Math.min(600, Math.max(15, wait)) : 0 }
}

const MAX_ROUNDS = 30
/** A minute, plus a few seconds a sip, but never more than three minutes. */
export const patienceMs = (sips: number) => Math.min(180, 60 + 3 * sips) * 1000

const open = (rounds: Round[]) => rounds.filter((r) => r.drinkers.some((id) => !r.done.includes(id)))
/** Still owed, and being drunk now. */
const active = (r: Round, id: string) => !r.done.includes(id) && !r.later?.includes(id)

export function openRound(
  rounds: Round[],
  seq: number,
  now: number,
  sips: Record<string, number>,
  options: GameOptions = DEFAULT_OPTIONS,
): Round[] {
  const drinkers = Object.keys(sips)
  if (!drinkers.length || !options.drinkCheck) return rounds
  const until = now + (options.waitSeconds * 1000 || patienceMs(Math.max(...Object.values(sips))))
  return [...rounds, { seq, until, drinkers, done: [] }].slice(-MAX_ROUNDS)
}

/** Marks these players as finished, in one round or in all of them. Returns the same list when nothing changed. */
export function finishDrinking(rounds: Round[], ids: string[], seq?: number): Round[] {
  let changed = false
  const next = rounds.map((r) => {
    if (seq !== undefined && r.seq !== seq) return r
    const more = ids.filter((id) => r.drinkers.includes(id) && !r.done.includes(id))
    if (!more.length) return r
    changed = true
    return { ...r, done: [...r.done, ...more] }
  })
  return changed ? open(next) : rounds
}

/** Sets one penalty aside for later. */
export function deferDrinking(rounds: Round[], id: string, seq: number): Round[] {
  const found = rounds.find((r) => r.seq === seq && r.drinkers.includes(id) && active(r, id))
  return found ? rounds.map((r) => (r === found ? { ...r, later: [...(r.later ?? []), id] } : r)) : rounds
}

export function removeDrinker(rounds: Round[], id: string): Round[] {
  return open(rounds.map((r) => ({ ...r, drinkers: r.drinkers.filter((d) => d !== id) })))
}

/** Sets aside whoever ran out of time, and stops waiting for anyone not in `online`. */
export function expireRounds(rounds: Round[], now: number, online?: string[]): Round[] {
  const late = (r: Round) => r.until <= now && r.drinkers.some((id) => active(r, id))
  const live = rounds.some(late) ? rounds.map((r) => (late(r) ? { ...r, later: [...(r.later ?? []), ...r.drinkers.filter((id) => active(r, id))] } : r)) : rounds
  if (!online) return live
  const gone = live.flatMap((r) => r.drinkers.filter((id) => !online.includes(id)))
  return finishDrinking(live, gone)
}

/** Everyone whose camera should be up, and whether they still owe a Done. */
export function drinking(rounds: Round[]): Map<string, boolean> {
  const out = new Map<string, boolean>()
  for (const r of rounds) {
    if (!r.drinkers.some((id) => active(r, id))) continue
    for (const id of r.drinkers) if (active(r, id) || r.done.includes(id)) out.set(id, out.get(id) === true || active(r, id))
  }
  return out
}
