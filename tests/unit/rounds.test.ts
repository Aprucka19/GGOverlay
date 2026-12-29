import { describe, expect, it } from 'vitest'
import { apply, newGame, tick, upsertPlayer } from '../../src/core/engine'
import { drinking, patienceMs } from '../../src/core/rounds'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { Action, GameState } from '../../src/core/types'

const rules = sanitizeRuleset({
  name: 'T',
  rules: [
    { id: 'one', type: 'one', trigger: 'dies', sips: 2 },
    { id: 'all', type: 'all', trigger: 'wipe', sips: 3 },
    { id: 'others', type: 'others', trigger: 'clutch', sips: 4 },
  ],
})
const ids = ['a', 'b', 'c', 'd']
const game = () => ids.reduce((g, id) => upsertPlayer(g, id, id, 1), newGame(rules, 0))
const act = (g: GameState, actor: string, action: Action, now = 1000) => apply(g, actor, action, now)
const all = (g: GameState) => act(g, 'a', { type: 'trigger', ruleId: 'all' })
const one = (g: GameState, targetId: string, now = 1000) => act(g, 'a', { type: 'trigger', ruleId: 'one', targetId }, now)
const up = (g: GameState) => Object.fromEntries(drinking(g.rounds ?? []))

describe('pending drinks', () => {
  it('shows one drinker until they press Done', () => {
    let g = one(game(), 'b')
    expect(up(g)).toEqual({ b: true })
    expect(act(g, 'a', { type: 'done' })).toBe(g) // not theirs to press
    g = act(g, 'b', { type: 'done' })
    expect(up(g)).toEqual({})
    expect(act(g, 'b', { type: 'done' })).toBe(g)
  })

  it('keeps every camera up until everyone has pressed Done', () => {
    let g = all(game())
    for (const id of ['a', 'b', 'c']) g = act(g, id, { type: 'done' })
    expect(up(g)).toEqual({ a: false, b: false, c: false, d: true })
    g = act(g, 'd', { type: 'done' })
    expect(up(g)).toEqual({})
  })

  it('spares the chosen player of an "others" rule', () => {
    expect(up(act(game(), 'a', { type: 'trigger', ruleId: 'others', targetId: 'b' }))).toEqual({ a: true, c: true, d: true })
  })

  it('resuming a drink tells everyone, and brings back nobody who already finished', () => {
    let g = act(game(), 'a', { type: 'trigger', ruleId: 'all' })
    const seq = g.seq
    g = act(g, 'b', { type: 'wait', seq })
    for (const id of ['a', 'c', 'd']) g = act(g, id, { type: 'done' })
    expect(drinking(g.rounds!).size).toBe(0)
    expect(act(g, 'a', { type: 'resume', seq })).toBe(g) // not theirs to resume
    const before = g.players.map((p) => p.sips)
    g = act(g, 'b', { type: 'resume', seq }, 500_000)
    expect([...drinking(g.rounds!)]).toEqual([['b', true]])
    expect(g.rounds![0].until).toBeGreaterThan(500_000)
    expect(g.players.map((p) => p.sips)).toEqual(before) // nobody is charged again
    expect(g.log.at(-1)).toMatchObject({ kind: 'resume', by: 'b', sips: {} })
    expect(act(g, 'b', { type: 'resume', seq })).toBe(g)
    expect(act(g, 'b', { type: 'done', seq }).rounds).toEqual([])
  })

  it('Done leaves what was set aside still waiting', () => {
    let g = one(all(game()), 'b')
    const [toast, death] = g.rounds!.map((r) => r.seq)
    g = act(act(g, 'b', { type: 'wait', seq: death }), 'b', { type: 'done' })
    expect(g.rounds!.find((r) => r.seq === toast)!.done).toEqual(['b'])
    expect(g.rounds!.find((r) => r.seq === death)!.done).toEqual([])
  })

  it('one Done covers everything owed, but a later drink needs another', () => {
    let g = one(all(game()), 'b')
    g = act(g, 'b', { type: 'done' })
    expect(up(g).b).toBe(false)
    g = one(g, 'b', 60_000)
    expect(up(g).b).toBe(true)
  })

  it('stops waiting for someone who never answers or has gone', () => {
    const g = all(game())
    expect(tick(g, 1000 + patienceMs(3) - 1, ids)).toBe(g)
    const late = tick(g, 1000 + patienceMs(3), ids)
    expect(up(late)).toEqual({}) // cameras come down
    expect(late.rounds).toHaveLength(1) // but it is still owed
    const without = tick(g, 2000, ['a', 'b', 'c'])
    expect(up(without)).toEqual({ a: true, b: true, c: true })
    expect(without.rounds![0]).toMatchObject({ later: ['d'], done: [] }) // a dropped connection settles nothing
    expect(up(tick(g, 2000, []))).toEqual({})
  })

  it('takes each penalty on its own: Done for one, Wait for another', () => {
    let g = one(all(game()), 'b')
    const [first, second] = g.rounds!.map((r) => r.seq)
    g = act(g, 'b', { type: 'wait', seq: first })
    expect(g.rounds![0].later).toEqual(['b'])
    expect(up(g).b).toBe(true) // the other is still up
    g = act(g, 'b', { type: 'done', seq: second })
    expect(g.rounds!.map((r) => r.seq)).toEqual([first])
    expect(up(g).b).toBeUndefined() // only a waiting drink left: no camera
    expect(act(g, 'b', { type: 'wait', seq: first })).toBe(g)
    g = act(g, 'b', { type: 'done', seq: first })
    expect(g.rounds![0].done).toContain('b')
  })

  it('clears everything lined up when the drink is finished', () => {
    let g = one(one(game(), 'b'), 'b', 60_000)
    g = act(g, 'b', { type: 'finish' })
    expect(g.rounds).toEqual([])
  })

  it('follows undo, removal and reset', () => {
    const g = one(game(), 'b')
    expect(up(act(g, 'a', { type: 'undo', seq: g.seq }))).toEqual({})
    expect(up(act(g, 'a', { type: 'remove', playerId: 'b' }))).toEqual({})
    expect(up(act(g, 'a', { type: 'reset' }))).toEqual({})
  })

  it('does not open a round for finishing a drink', () => {
    expect(up(act(game(), 'a', { type: 'finish' }))).toEqual({})
  })
})

describe("the host's drink rules", () => {
  const set = (drinkCheck: boolean, waitSeconds: number) => (g: GameState) => act(g, 'a', { type: 'options', options: { drinkCheck, waitSeconds } })

  it('uses a chosen wait, within limits', () => {
    expect(all(set(true, 30)(game())).rounds![0].until).toBe(31_000)
    expect(set(true, 5)(game()).options!.waitSeconds).toBe(15)
    expect(set(true, 9999)(game()).options!.waitSeconds).toBe(600)
    expect(set(true, NaN)(game()).options!.waitSeconds).toBe(0)
  })

  it('opens no rounds when turned off, and closes the running ones', () => {
    const off = set(false, 0)(all(game()))
    expect(off.rounds).toEqual([])
    expect(all(set(false, 0)(game())).rounds ?? []).toEqual([])
  })
})
