import { describe, expect, it } from 'vitest'
import { apply, newGame, tick, upsertPlayer } from '../../src/core/engine'
import { describeSips, headline, logLine, reason } from '../../src/core/format'
import { sanitizeRuleset } from '../../src/core/rulesets'
import { decodeRuleset, encodeRuleset } from '../../src/core/share'
import { AI_PROMPT } from '../../src/app/aiPrompt'
import { importText, rawUrl } from '../../src/app/sources'
import legacyArray from './legacy-array.json'
import legacy from './legacy-broforce.json'

const rules = sanitizeRuleset({
  name: 'T',
  rules: [
    { id: 'one', type: 'one', trigger: 'dies', sips: 2 },
    { id: 'all', type: 'all', trigger: 'wipe', sips: 3 },
    { id: 'others', type: 'others', trigger: 'clutch', sips: 4 },
    { id: 'pace', type: 'pace', trigger: 'match over', sips: 20 },
  ],
})

function game() {
  let g = newGame(rules, 0)
  g = upsertPlayer(g, 'a', 'Ann', 1)
  return upsertPlayer(g, 'b', 'Bo', 0.5)
}
const sips = (g: ReturnType<typeof game>) => g.players.map((p) => p.sips)

describe('engine', () => {
  it('scales penalties by drinking strength', () => {
    expect(sips(apply(game(), 'a', { type: 'trigger', ruleId: 'one', targetId: 'b' }, 1))).toEqual([0, 1])
    expect(sips(apply(game(), 'a', { type: 'trigger', ruleId: 'all' }, 1))).toEqual([3, 2])
    expect(sips(apply(game(), 'a', { type: 'trigger', ruleId: 'others', targetId: 'b' }, 1))).toEqual([4, 0])
  })

  it('ignores the same report twice within ten seconds, but not another player', () => {
    const report = { type: 'trigger', ruleId: 'one', targetId: 'a' } as const
    let g = apply(game(), 'a', report, 1000)
    expect(apply(g, 'b', report, 5000)).toBe(g)
    g = apply(g, 'b', { ...report, targetId: 'b' }, 5000)
    expect(sips(apply(g, 'b', report, 12_000))).toEqual([4, 1])
  })

  it('needs a real target', () => {
    const g = game()
    expect(apply(g, 'a', { type: 'trigger', ruleId: 'one', targetId: 'nobody' }, 1)).toBe(g)
  })

  it('makes only the players who are behind catch up', () => {
    let g = apply(game(), 'a', { type: 'finish' }, 0)
    g = apply(g, 'a', { type: 'trigger', ruleId: 'pace' }, 1)
    expect(sips(g)).toEqual([20, 10])
    expect(g.log.at(-1)!.sips).toEqual({ b: 10 })
  })

  it('does not make latecomers catch up on earlier rounds', () => {
    let g = apply(game(), 'a', { type: 'trigger', ruleId: 'pace' }, 0)
    g = upsertPlayer(g, 'c', 'Cy', 1)
    g = apply(g, 'a', { type: 'trigger', ruleId: 'pace' }, 20_000)
    expect(sips(g)).toEqual([40, 20, 20])
  })

  it('runs the timed pace once per interval', () => {
    let g = game()
    g = { ...g, ruleset: { ...rules, pace: { minutes: 30, sips: 20 } } }
    expect(tick(g, 29 * 60_000)).toBe(g)
    const after = tick(g, 30 * 60_000)
    expect(sips(after)).toEqual([20, 10])
    expect(tick(after, 31 * 60_000)).toBe(after)
  })

  it('finishes the current drink', () => {
    let g = apply(game(), 'a', { type: 'trigger', ruleId: 'all' }, 0)
    g = apply(g, 'a', { type: 'finish' }, 1)
    expect(sips(g)[0]).toBe(20)
  })

  it('undoes an event once', () => {
    let g = apply(game(), 'a', { type: 'trigger', ruleId: 'all' }, 0)
    g = apply(g, 'a', { type: 'undo', seq: g.seq }, 1)
    expect(sips(g)).toEqual([0, 0])
    expect(apply(g, 'a', { type: 'undo', seq: g.seq }, 2)).toBe(g)
  })
})

describe('rulesets', () => {
  it('imports 1.x files, including the oldest array form', () => {
    const r = sanitizeRuleset(legacy)
    expect(r.rules).toHaveLength(8)
    expect(r.rules.map((x) => x.type)).toContain('pace')
    expect(r.rules[0].message).toContain('{player}')
    expect(r.pace).toEqual({ minutes: 30, sips: 20 })
    expect(sanitizeRuleset(legacyArray).rules[0].sips).toBe(4)
  })

  it('rejects things that are not rulesets', () => {
    expect(() => sanitizeRuleset({ hello: 1 })).toThrow()
    expect(() => sanitizeRuleset({ rules: [{}] })).toThrow()
  })

  it('round-trips through a share link', async () => {
    expect(await decodeRuleset(await encodeRuleset(rules))).toEqual(rules)
  })

  it('understands the links people copy from GitHub', () => {
    expect(rawUrl('https://github.com/a/b')).toBe('https://raw.githubusercontent.com/a/b/HEAD/rulesets/index.json')
    expect(rawUrl('https://github.com/a/b/blob/main/x.json')).toBe('https://raw.githubusercontent.com/a/b/main/x.json')
    expect(() => rawUrl('http://example.com/x.json')).toThrow()
  })

  it('reads a chatbot reply, using the example the prompt gives', async () => {
    const block = AI_PROMPT.match(/```json[\s\S]*?```/)![0]
    const r = await importText(`Here you go!\n\n${block}\n\nHave fun {everyone}.`)
    expect(r.name).toBe('Kart Chaos')
    expect(r.rules.map((x) => x.type)).toEqual(['one', 'others', 'all', 'pace'])
    expect((await importText(`Sure: ${block.slice(7, -3)} Enjoy.`)).rules).toHaveLength(4)
    await expect(importText('```json\n{ "rules": [, }\n```')).rejects.toThrow('formatting mistake')
  })

  it('says the amount once: in the headline, and in the history only if the message leaves it out', () => {
    const players = [{ id: 'a', name: 'Ann' }, { id: 'b', name: 'Bo' }]
    const event = { seq: 1, at: 0, kind: 'rule' as const, message: 'Ann died.', sips: { a: 20 } as Record<string, number> }
    expect([headline(event, players, 'b'), reason(event, 'b')]).toEqual(['Ann drinks a full drink', 'Ann died.'])
    expect(logLine(event, players)).toBe('Ann died. Ann drinks a full drink.')
    expect(logLine({ ...event, message: 'Ann died and drinks a full drink' }, players)).toBe('Ann died and drinks a full drink')
    expect(logLine({ ...event, message: 'A toast!', sips: { a: 1, b: 2 } }, players)).toBe('A toast! Ann: 1 sip, Bo: 2 sips.')
    const back = { ...event, kind: 'resume' as const, by: 'a', reason: 'Ann died.', message: 'Ann is resuming a full drink.', sips: {} }
    expect([headline(back, players, 'b'), reason(back, 'b'), logLine(back, players)]).toEqual(['Ann is resuming a full drink', 'Ann died.', 'Ann is resuming a full drink.'])
  })

  it('words large penalties as drinks', () => {
    expect([1, 5, 20, 45].map(describeSips)).toEqual(['1 sip', '5 sips', 'a full drink', '2 full drinks and 5 sips'])
  })
})
