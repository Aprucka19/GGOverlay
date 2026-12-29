/**
 * Random situations against rules that must always hold, for the mistakes nobody thinks to write a
 * test for. Seeded, so a failure names a seed that fails again every time.
 */
import { createRequire } from 'node:module'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, newGame, tick, upsertPlayer } from '../../src/core/engine'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { Action, GameState } from '../../src/core/types'
import type { RoomKeys } from '../../src/net/crypto'
import { createSession, type Session, type SessionOptions } from '../../src/net/session'

const { createParser } = createRequire(import.meta.url)('../../desktop/detect/sts2-log.cjs')

function dice(seed: number) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  const below = (n: number) => Math.floor(next() * n)
  return { below, chance: (p: number) => next() < p, pick: <T>(list: readonly T[]) => list[below(list.length)] }
}
type Dice = ReturnType<typeof dice>
const seeds = (n: number) => Array.from({ length: n }, (_, i) => i + 1)
const during = (seed: number, step: number | string, check: () => void) => {
  try {
    check()
  } catch (error) {
    ;(error as Error).message = `seed ${seed}, ${step}: ${(error as Error).message}`
    throw error
  }
}

const ruleset = sanitizeRuleset({
  name: 'All sorts',
  game: 'sts2',
  pace: { minutes: 30, sips: 20, glass: true },
  rules: [
    { id: 'one', type: 'one', trigger: 'Dies', sips: 4, event: 'death' },
    { id: 'others', type: 'others', trigger: 'Untouched', sips: 1, event: 'flawless' },
    { id: 'all', type: 'all', trigger: 'Run ends', sips: 6, event: 'run-end' },
    { id: 'meeting', type: 'meeting', trigger: 'Cheats', sips: 10 },
  ],
})
const IDS = ['a', 'b', 'c', 'd', 'ghost']

function anyAction(d: Dice, g: GameState): Action {
  const id = d.pick(IDS)
  const seq = d.pick(g.log)?.seq ?? 0
  return d.pick<() => Action>([
    () => ({ type: 'trigger', ruleId: d.pick(['one', 'others', 'all', 'meeting', 'none']), targetId: id }),
    () => ({ type: 'trigger', ruleId: d.pick(['one', 'others', 'all']), targetId: id, key: `sts2:0.${d.below(4)}.1:${id}` }),
    () => ({ type: 'done' }),
    () => ({ type: 'done', seq }),
    () => ({ type: 'wait', seq }),
    () => ({ type: 'wait', seq: g.seq }),
    () => ({ type: 'resume', seq }),
    () => ({ type: 'undo', seq }),
    () => ({ type: 'finish' }),
    () => ({ type: 'meet' }),
    () => ({ type: 'pause' }),
    () => ({ type: 'propose', about: id, by: d.pick([-5, -1, 1, 5]) }),
    () => ({ type: 'vote', id: g.meeting?.id ?? 0, yes: d.chance(0.8) }),
    () => ({ type: 'adjourn' }),
    () => ({ type: 'profile', name: `N${d.below(3)}`, modifier: d.pick([0.1, 0.5, 1, 3, NaN]) }),
    () => ({ type: 'strength', playerId: id, modifier: d.pick([null, 0.5, 2]) }),
    ...(d.chance(0.05) ? [() => ({ type: 'remove', playerId: id }) as const, () => ({ type: 'reset' }) as const] : []),
  ])()
}

/** Plain checks: `expect` is slow when called a million times. */
function must(ok: unknown, what: string) {
  if (!ok) throw new Error(what)
}
function sound(g: GameState) {
  const players = new Set(g.players.map((p) => p.id))
  for (const p of g.players) must(Number.isInteger(p.sips) && p.sips >= 0, `${p.id} has ${p.sips} sips`)
  for (const r of g.rounds ?? []) {
    const event = g.log.find((e) => e.seq === r.seq)
    must(event, `the drink behind round ${r.seq} is gone`)
    must(!event!.undone, 'an undone drink is still owed')
    must(new Set(r.drinkers).size === r.drinkers.length, 'someone drinks twice in a round')
    for (const id of r.drinkers) {
      must(players.has(id), `${id} owes but is not here`)
      // An empty glass can add nothing new: what is left of it was counted by an earlier drink.
      must((event!.left?.[id] ?? event!.sips[id]) > 0, `${id} owes nothing in an open round`)
    }
    must(r.drinkers.some((id) => !r.done.includes(id)), 'a finished round is still open')
  }
  must(!g.meeting?.about || players.has(g.meeting.about), 'a meeting about nobody')
  must(new Set(g.log.map((e) => e.seq)).size === g.log.length, 'an event is logged twice')
}

describe('the game', () => {
  it('stays sound whatever anyone presses, in any order', () => {
    for (const seed of seeds(150)) {
      const d = dice(seed)
      let now = 1_000_000
      let g = ['a', 'b', 'c', 'd'].reduce((s, id) => upsertPlayer(s, id, id, d.pick([0.5, 1, 2])), newGame(ruleset, now))
      for (let step = 0; step < 150; step++) {
        now += d.pick([50, 2000, 15_000, 200_000, 1_800_000])
        const online = g.players.map((p) => p.id).filter(() => d.chance(0.9))
        const before = g
        const action = anyAction(d, g)
        during(seed, `step ${step} ${JSON.stringify(action)}`, () => {
          g = apply(g, d.pick(IDS), action, now, online)
          g = tick(g, now, online)
          sound(g)
          must(g.seq >= before.seq, 'the log went backwards')
        })
      }
    }
  })

  it('never lets go of a drink that is only waiting', () => {
    let g = upsertPlayer(upsertPlayer(newGame(ruleset, 0), 'a', 'A', 1), 'b', 'B', 1)
    g = apply(g, 'a', { type: 'trigger', ruleId: 'one', targetId: 'b' }, 1000)
    const { seq } = g.log.at(-1)!
    g = apply(g, 'b', { type: 'wait', seq }, 2000)
    for (let i = 1; i <= 80; i++) {
      g = apply(g, 'a', { type: 'trigger', ruleId: 'one', targetId: 'a' }, i * 60_000)
      g = apply(g, 'a', { type: 'done' }, i * 60_000 + 1)
      g = tick(g, i * 60_000 + 2, i % 3 ? ['a', 'b'] : ['a'])
    }
    g = apply(g, 'b', { type: 'resume', seq }, 81 * 60_000)
    expect(g.log.at(-1)!.message).toBe('B is resuming 4 sips.')
    expect(g.log.length).toBeLessThan(40)
  })
})

const ME = '76561190000000001'
const MATE = '76561190000000002'
const HELLO = `[INFO] [SteamHost] Initializing Steam host. Our player id: ${ME}`

/** A run as the game logs it, and how often each of us should be told we were outvoted. */
function anyRun(d: Dice, solo: boolean) {
  const lines = [`[INFO] Embarking on a ${solo ? 'singleplayer IRONCLAD' : 'multiplayer'} run`]
  let split = 0
  let deaths = 0
  for (let row = 1; row <= 2 + d.below(6); row++) {
    const spots = [d.below(6), d.below(6)]
    if (solo) lines.push(`[INFO] Player vote changed for 1: ->MapVote (gen: 1 coord: (${spots[0]}, ${row}))`)
    else {
      const vote = (who: string, col: number) => `[INFO] Player vote changed for ${who}: ->MapVote (gen: ${row} coord: (${col}, ${row}))`
      // People change their minds before settling.
      if (d.chance(0.3)) lines.push(vote(ME, d.below(6)))
      if (d.chance(0.5)) spots[1] = spots[0]
      lines.push(...(d.chance(0.5) ? [vote(ME, spots[0]), vote(MATE, spots[1])] : [vote(MATE, spots[1]), vote(ME, spots[0])]))
      const to = d.pick(spots)
      if (spots[0] !== spots[1]) split++
      lines.push(`[DEBUG] [ActionExecutor] Executing action: MoveToMapCoordAction ${ME} MapCoord (${to}, ${row})`)
      lines.push(`[DEBUG] [RunLocationTargetedMessageBuffer] Run location changed to act 0 coord (${to}, ${row}) room 0 (previously at: x), checking`)
    }
    if (d.chance(0.6)) lines.push('[INFO] Creating NCombatRoom with mode=ActiveCombat encounter=TOADPOLES_WEAK.', "[INFO] CHARACTER.SILENT has won against encounter ENCOUNTER.TOADPOLES_WEAK. That's 6 wins")
    // A vote for a move that never comes.
    if (d.chance(0.2)) lines.push(`[INFO] Player vote changed for ${solo ? '1' : MATE}: ->MapVote (gen: ${solo ? 1 : row + 1} coord: (${d.below(6)}, ${row + 1}))`)
    if (!solo && d.chance(0.2)) lines.push(`[INFO] Player ${ME} using potion WEAK_POTION (targeting X)`)
  }
  const end = d.pick(['quit', 'lost', 'gave up'])
  if (end === 'gave up') lines.push('[INFO] Abandoning an in-progress run (player-initiated)')
  if (end !== 'quit') lines.push("[INFO] CHARACTER.SILENT has lost to encounter ENCOUNTER.TOADPOLES_WEAK. That's 1 losses", '[INFO] Saved run history: 1.run')
  if (end === 'lost') deaths++
  return { lines, split, deaths, quit: end === 'quit' }
}

describe('reading the Slay the Spire 2 log', () => {
  it('sees each run the same whatever was played before it, and never blames an agreed vote', () => {
    for (const seed of seeds(400)) {
      const d = dice(seed)
      const parser = createParser()
      parser.push(HELLO)
      for (let i = 0; i < 4; i++) {
        const run = anyRun(d, d.chance(0.4))
        const fresh = createParser()
        fresh.push(HELLO)
        const events = run.lines.flatMap((l) => parser.push(l))
        during(seed, `run ${i}`, () => {
          expect(events).toEqual(run.lines.flatMap((l) => fresh.push(l)))
          expect(events.filter((e: any) => e.type === 'outvoted')).toHaveLength(run.split)
          expect(events.filter((e: any) => e.type === 'death')).toHaveLength(run.deaths)
        })
        // An unfinished run may be thrown away from the menu later on; that is nobody's death.
        if (run.quit && d.chance(0.6)) {
          const old = ['[INFO] Abandoning run from main menu', "[INFO] CHARACTER.SILENT has lost to encounter ENCOUNTER.X_WEAK. That's 1 losses", '[INFO] Saved run history: 2.run']
          during(seed, `after run ${i}`, () => expect(old.flatMap((l) => parser.push(l))).toEqual([]))
        }
      }
    }
  })

  it('survives lines cut short or garbled', () => {
    for (const seed of seeds(100)) {
      const d = dice(seed)
      const parser = createParser()
      for (const line of anyRun(d, d.chance(0.5)).lines) {
        const cut = d.below(line.length)
        during(seed, line, () => void [line.slice(0, cut), line.slice(cut), '', '\u0000\uffff'].forEach((l) => parser.push(l)))
      }
    }
  })
})

describe('the room', () => {
  afterEach(() => void vi.useRealTimers())

  it('has everyone agree again after lost messages, restarts and takeovers', async () => {
    for (const seed of seeds(25)) {
      vi.useFakeTimers()
      const d = dice(seed)
      let loss = 0
      const peers = new Set<(s: string) => void>()
      const connect: SessionOptions['connect'] = (onData, onStatus) => {
        peers.add(onData)
        queueMicrotask(() => onStatus(1, 1))
        return { send: (s) => peers.forEach((p) => d.chance(loss) || p(s)), close: () => void peers.delete(onData) }
      }
      const keys: RoomKeys = { topic: 't', seal: async (v) => JSON.stringify(v), open: async (s) => JSON.parse(s) }
      const join = (id: string, host?: SessionOptions['host']) => createSession({ keys, connect, host, profile: { id, name: id, modifier: 1 }, onChange: () => {} })
      const all = new Map<string, Session>([['a', join('a', { ruleset })], ['b', join('b')], ['c', join('c')]])
      await vi.advanceTimersByTimeAsync(3000)
      for (let step = 0; step < 25; step++) {
        loss = d.pick([0, 0, 0.3])
        const [id, s] = d.pick([...all])
        const snap = s.view().snap
        if (d.chance(0.15)) {
          const saved = s.view().isHost && snap ? JSON.parse(JSON.stringify(snap)) : null
          await s.close()
          await vi.advanceTimersByTimeAsync(d.pick([500, 8000]))
          if (!saved && d.chance(0.2)) [...all.values()].find((x) => x !== s)!.takeOver()
          all.set(id, join(id, saved ? { resume: saved } : undefined))
        } else if (snap) s.act(anyAction(d, snap.game))
        await vi.advanceTimersByTimeAsync(d.pick([100, 3000, 12_000]))
      }
      loss = 0
      await vi.advanceTimersByTimeAsync(60_000)
      during(seed, 'at the end', () => {
        const views = [...all.values()].map((s) => s.view())
        expect(views.filter((v) => v.isHost)).toHaveLength(1)
        expect(views.map((v) => v.pending)).toEqual([0, 0, 0])
        const [first, ...rest] = views.map((v) => JSON.parse(JSON.stringify(v.snap!.game)))
        for (const other of rest) expect(other).toEqual(first)
        sound(views[0].snap!.game)
      })
      await Promise.all([...all.values()].map((s) => s.close()))
      vi.useRealTimers()
    }
  })
})
