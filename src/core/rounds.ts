/**
 * Who is still drinking. Each penalty opens a round; the round (and every camera in it) stays until
 * all its drinkers have pressed Done, gone offline, or run out of time. Pure, and owned by the host.
 */

export interface Round {
  /** The log event that opened it, so undoing the event closes it. */
  seq: number
  /** Host clock time after which we stop waiting. */
  until: number
  drinkers: string[]
  done: string[]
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

const MAX_ROUNDS = 10
/** A minute, plus a few seconds a sip, but never more than three minutes. */
export const patienceMs = (sips: number) => Math.min(180, 60 + 3 * sips) * 1000

const open = (rounds: Round[]) => rounds.filter((r) => r.drinkers.some((id) => !r.done.includes(id)))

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

/** Marks these players as finished in every round they are in. Returns the same list when nothing changed. */
export function finishDrinking(rounds: Round[], ids: string[]): Round[] {
  let changed = false
  const next = rounds.map((r) => {
    const more = ids.filter((id) => r.drinkers.includes(id) && !r.done.includes(id))
    if (!more.length) return r
    changed = true
    return { ...r, done: [...r.done, ...more] }
  })
  return changed ? open(next) : rounds
}

export function removeDrinker(rounds: Round[], id: string): Round[] {
  return open(rounds.map((r) => ({ ...r, drinkers: r.drinkers.filter((d) => d !== id) })))
}

/** Drops rounds that ran out of time, and stops waiting for anyone not in `online`. */
export function expireRounds(rounds: Round[], now: number, online?: string[]): Round[] {
  const live = rounds.some((r) => r.until <= now) ? rounds.filter((r) => r.until > now) : rounds
  if (!online) return live
  const gone = live.flatMap((r) => r.drinkers.filter((id) => !online.includes(id)))
  return finishDrinking(live, gone)
}

/** Everyone whose camera should be up, and whether they still owe a Done. */
export function drinking(rounds: Round[]): Map<string, boolean> {
  const out = new Map<string, boolean>()
  for (const r of rounds) for (const id of r.drinkers) out.set(id, out.get(id) === true || !r.done.includes(id))
  return out
}
