/**
 * What must hold for every rule there is or could be: each event with each "who drinks", at tables of two
 * to four, and every ruleset in `rulesets/`. New events and rulesets are picked up by themselves.
 * docs/making-rules.md is the checklist this enforces.
 */
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { apply, newGame, upsertPlayer } from '../../src/core/engine'
import { eventOf, INTEGRATIONS, typesFor } from '../../src/core/integrations'
import { ruleProblems } from '../../src/core/ruleQuestions'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { GameState, RuleType, Ruleset } from '../../src/core/types'
import { toActions, type Detection } from '../../src/detect/autofire'
import { EXAMPLES } from './event-examples'

const NAMES = ['ann', 'ben', 'cat', 'dan']
const MINUTE = 60_000
const cases = INTEGRATIONS.flatMap((g) => g.events.flatMap((event) => typesFor(event).map((type) => ({ game: g.id, event, type, id: event.id }))))

function table(ruleset: Ruleset, size: number, strength = 1): GameState {
  return NAMES.slice(0, size).reduce((s, id) => {
    const seated = upsertPlayer(s, id, id, strength)
    return apply(seated, id, { type: 'link', link: { game: ruleset.game!, state: 'connected', screen: true, mates: false, name: `game_${id}` } }, 0)
  }, newGame(ruleset, 0))
}
const report = (s: GameState, me: string, found: Detection, now: number) => toActions(found, s, me).reduce((g, a) => apply(g, me, a, now), s)
const owed = (s: GameState) => Object.fromEntries(s.players.map((p) => [p.id, p.sips]))
/** Worked out from the words "one", "others" and "all", not from the engine. */
const expected = (type: RuleType, size: number, subjects: string[], sips: number) =>
  Object.fromEntries(NAMES.slice(0, size).map((id) => [id, sips * subjects.filter((s) => (type === 'one' ? s === id : type === 'others' ? s !== id : type === 'all')).length]))

describe.each(cases)('$game $id, "$type"', ({ game, event, type }) => {
  const SIPS = 4
  const ruleset = sanitizeRuleset({ name: 'One rule', game, rules: [{ id: 'r', type, trigger: 'It happens', event: event.id, sips: SIPS }] })
  const seen = (at: string): Detection => ({ game, type: event.id, who: event.table ? 'all' : 'me', at })
  const sizes = [2, 3, 4]

  it('charges the right players, whoever it happens to', () => {
    for (const size of sizes)
      for (const me of NAMES.slice(0, size)) {
        const s = report(table(ruleset, size), me, seen('1'), 1000)
        expect(owed(s)).toEqual(expected(type, size, [me], SIPS))
        if (type === 'meeting') expect(s.meeting).toMatchObject({ about: me, sips: SIPS })
      }
  })

  it('counts everyone it happens to at the same moment, and one shared moment once', () => {
    for (const size of sizes) {
      const all = NAMES.slice(0, size)
      const s = all.reduce((g, me, i) => report(g, me, seen('1'), 1000 + i), table(ruleset, size))
      expect(owed(s)).toEqual(expected(type, size, event.table || event.once ? [all[0]] : all, SIPS))
    }
  })

  it('counts a repeated report once, and the next time it happens again', () => {
    let s = report(table(ruleset, 2), 'ann', seen('1'), 1000)
    for (const later of [1001, 20_000, 4 * MINUTE]) s = report(s, 'ann', seen('1'), later)
    expect(owed(s)).toEqual(expected(type, 2, ['ann'], SIPS))
    s = report(s, 'ann', seen('2'), 4 * MINUTE + 1)
    expect(owed(s)).toEqual(expected(type, 2, ['ann', 'ann'], SIPS))
  })

  it('can be undone, and stays undone when another computer reports it late', () => {
    let s = report(table(ruleset, 2), 'ann', seen('1'), 1000)
    if (type === 'meeting') return
    s = apply(s, 'ben', { type: 'undo', seq: s.seq }, 2000)
    s = report(s, event.table ? 'ben' : 'ann', seen('1'), 30_000)
    expect(owed(s)).toEqual({ ann: 0, ben: 0 })
    expect(s.rounds ?? []).toEqual([])
  })

  it('still counts during a meeting, on a break, or with a drink waiting', () => {
    if (type === 'meeting') return
    const want = expected(type, 3, ['ann'], SIPS)
    const meeting = apply(table(ruleset, 3), 'ben', { type: 'meet' }, 500)
    expect(owed(report(meeting, 'ann', seen('1'), 1000))).toEqual(want)
    expect(owed(report({ ...table(ruleset, 3), pausedAt: 500 }, 'ann', seen('1'), 1000))).toEqual(want)
    let s = report(table(ruleset, 3), 'ann', seen('1'), 1000)
    for (const id of NAMES.slice(0, 3)) s = apply(s, id, { type: 'wait', seq: s.log.find((e) => e.auto)!.seq }, 2000)
    s = report(s, 'ann', seen('2'), 20_000)
    expect(owed(s)).toEqual(expected(type, 3, ['ann', 'ann'], SIPS))
  })

  it('never rounds a drink away for someone on weak drinks', () => {
    if (type === 'meeting') return
    const s = report(table(ruleset, 3, 0.1), 'ann', seen('1'), 1000)
    for (const [id, full] of Object.entries(expected(type, 3, ['ann'], SIPS))) expect(owed(s)[id] > 0).toBe(full > 0)
  })

  it('does nothing under rules for another game', () => {
    const other = sanitizeRuleset({ name: 'Other', game: 'something-else', rules: [{ id: 'r', type, trigger: 'It happens', event: event.id }] })
    expect(toActions(seen('1'), table(other, 2), 'ann')).toEqual([])
  })
})

describe('every event has real examples', () => {
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())
  const all = INTEGRATIONS.flatMap((g) => g.events.map((e) => ({ game: g.id, id: e.id })))

  it.each(all)('$game $id', async ({ game, id }) => {
    const example = EXAMPLES[game]?.[id]
    expect(example, `add ${game} ${id} to event-examples.ts: what the game writes, and what must not count`).toBeDefined()
    expect(Object.keys(example.happens).length).toBeGreaterThan(0)
    expect(Object.keys(example.not).length, 'name at least one look-alike').toBeGreaterThan(0)
    for (const [what, play] of Object.entries(example.happens)) expect((await play()).map((e) => e.type), what).toContain(id)
    for (const [what, play] of Object.entries(example.not)) expect((await play()).map((e) => e.type), `not: ${what}`).not.toContain(id)
  })
})

const root = path.join(__dirname, '../..')
const files = fs.readdirSync(path.join(root, 'rulesets')).filter((f) => f !== 'index.json')

describe('warnings for whoever writes a rule', () => {
  it('names each mistake that can be seen, and is quiet about a sound rule', () => {
    const rule = (more: object) => ({ id: Math.random().toString(36).slice(2), type: 'one', trigger: `T${Math.random()}`, message: '{player} drinks {drink}.', sips: 1, ...more })
    const set = (...rules: object[]) => ({ rules: rules.map(rule) }) as unknown as Ruleset
    expect(ruleProblems(set({}, {}), 0)).toEqual([])
    expect(ruleProblems(set({ message: '{name} drinks' }), 0)[0]).toContain('{name}')
    expect(ruleProblems(set({ type: 'all' }), 0)[0]).toContain('names nobody')
    expect(ruleProblems(set({ event: 'death' }, { event: 'death' }), 0)[0]).toContain('twice')
    expect(ruleProblems(set({ event: 'death' }, { event: 'death', type: 'others' }), 0)[0]).toContain('both will')
    expect(ruleProblems(set({ trigger: 'Dies' }, { trigger: 'dies ' }), 0)[0]).toContain('same name')
  })
})

describe.each(files)('rulesets/%s', (file) => {
  const raw = JSON.parse(fs.readFileSync(path.join(root, 'rulesets', file), 'utf8'))
  const ruleset = sanitizeRuleset(raw)

  it('loses nothing when it is loaded', () => {
    expect(ruleset.pace).toEqual(raw.pace ?? null)
    // Without an announcement the app writes one.
    expect(ruleset.rules).toEqual(raw.rules.map((r: any, i: number) => ({ ...r, message: r.message || ruleset.rules[i].message })))
  })

  it('names events that exist, and has nothing the editor would warn about', () => {
    for (const [i, r] of ruleset.rules.entries()) {
      if (r.event) expect(eventOf(ruleset.game, r.event), r.event).toBeDefined()
      expect(ruleProblems(ruleset, i).filter((p) => !p.endsWith('both will.')), r.trigger).toEqual([])
    }
  })

  it('comes through being submitted as a community ruleset unchanged', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-issue-'))
    try {
      fs.mkdirSync(path.join(dir, 'rulesets'))
      const name = execFileSync(process.execPath, [path.join(root, 'scripts/ruleset-from-issue.mjs')], { cwd: dir, env: { ...process.env, ISSUE_BODY: JSON.stringify(raw) }, encoding: 'utf8' }).trim()
      const back = sanitizeRuleset(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))
      const plain = (r: Ruleset) => ({ ...r, rules: r.rules.map((x) => ({ ...x, id: '' })) })
      expect(plain(back)).toEqual(plain(ruleset))
    } finally {
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})
