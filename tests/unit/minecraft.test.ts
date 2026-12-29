import { createRequire } from 'node:module'
import { headline, reason } from '../../src/core/format'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import winecraft from '../../rulesets/winecraft.json'
import { apply, newGame, tick, upsertPlayer } from '../../src/core/engine'
import { MEETING_MAX_MS } from '../../src/core/meetings'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { GameState } from '../../src/core/types'
import { automaticRules } from '../../src/core/integrations'
import { toActions, type Detection } from '../../src/detect/autofire'

const require = createRequire(import.meta.url)
const { createParser } = require('../../desktop/detect/minecraft-log.cjs')
const { createMinecraftSource } = require('../../desktop/detect/minecraft.cjs')

const line = (text: string) => `[13:25:23] [Render thread/INFO]: ${text}`
const chat = (text: string) => line(`[System] [CHAT] ${text}`)
const read = (...lines: string[]) => {
  const parser = createParser()
  return lines.flatMap((l) => parser.push(l))
}

describe('reading the chat log', () => {
  it('knows who is playing', () => {
    const parser = createParser()
    parser.push(line('Setting user: Ivy_1'))
    expect(parser.me).toBe('Ivy_1')
  })

  it.each([
    ['Ivy_1 was slain by Zombie', 'Zombie'],
    ['Ivy_1 was slain by Sam using [Bane of Ivy]', 'Sam'],
    ['Ivy_1 was shot by Skeleton', 'Skeleton'],
    ['Ivy_1 was impaled by Sam with [Old Faithful]', 'Sam'],
    ['Ivy_1 was smashed by Sam with [Mace]', 'Sam'],
    ['Ivy_1 went off with a bang due to a firework fired from [Crossbow] by Sam', 'Sam'],
    ['Ivy_1 fell too far and was finished by Sam using [Bow]', 'Sam'],
    ['Ivy_1 was killed by Sam using magic', 'Sam'],
    ["Actually, the message was too long to deliver fully. Sorry! Here's a stripped version: Ivy_1 was slain by Sam", 'Sam'],
    ['Ivy_1 was killed by magic while trying to escape Sam', 'magic while trying to escape Sam'],
    ['Ivy_1 was blown up by Creeper', 'Creeper'],
    ['Ivy_1 fell from a high place', undefined],
    ['Ivy_1 tried to swim in lava to escape Sam', undefined],
    ['Ivy_1 went up in flames', undefined],
    ['Ivy_1 was doomed to fall', undefined],
    ['Ivy_1 drowned', undefined],
    ['Ivy_1 withered away', undefined],
  ])('%s', (text, by) => {
    expect(read(chat(text))).toEqual([{ type: 'death', player: 'Ivy_1', ...(by && { by }) }])
  })

  it('reads achievements of every kind', () => {
    expect(read(chat('Sam has made the advancement [Stone Age]'), chat('Sam has completed the challenge [Return to Sender]'), chat("Sam has reached the goal [Isn't It Iron Pick]")).map((e) => e.title)).toEqual(['Stone Age', 'Return to Sender', "Isn't It Iron Pick"])
  })

  it('cannot be fooled by what players type', () => {
    expect(
      read(
        line('[CHAT] <Sam> Ivy_1 was slain by Zombie'),
        line('[Not Secure] [CHAT] <Sam> Ivy_1 drowned'),
        line('[Not Secure] [CHAT] [Winecraft] Ivy_1 died in the Nether'),
        chat('Sam joined the game'),
        chat('Sam left the game'),
        line('Ivy_1 was slain by Zombie'),
      ),
    ).toEqual([])
  })
})

describe('the source', () => {
  let dir: string
  let log: string
  let events: Detection[]
  let source: { close(): void }
  const say = (...lines: string[]) => fs.appendFileSync(log, lines.map((l) => l + '\n').join(''))
  const types = () => events.map((e) => e.type)
  beforeEach(() => {
    vi.useFakeTimers()
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-'))
    log = path.join(dir, 'logs', 'latest.log')
    fs.mkdirSync(path.dirname(log))
    fs.writeFileSync(log, [line('Setting user: Ivy_1'), chat('Ivy_1 drowned'), ''].join('\n'))
    events = []
    source = createMinecraftSource({ dirs: [dir], emit: (e: Detection) => events.push(e) })
  })
  afterEach(() => {
    source.close()
    vi.useRealTimers()
    fs.rmSync(dir, { recursive: true })
  })

  it('ignores what happened before it was switched on, and other players', () => {
    say(chat('Sam drowned'), chat('Sam has made the advancement [Stone Age]'))
    vi.advanceTimersByTime(5000)
    expect(events).toEqual([])
  })

  it('counts a death once, as a Nether death when the add-on says so', () => {
    say(chat('Ivy_1 was fireballed by Ghast'), chat('[Winecraft] Ivy_1 died in the Nether'))
    vi.advanceTimersByTime(5000)
    say(chat('Ivy_1 drowned'), chat('[Winecraft] Ivy_1 died outside the Nether'))
    vi.advanceTimersByTime(5000)
    say(chat('Ivy_1 drowned')) // a server without the add-on
    vi.advanceTimersByTime(5000)
    expect(types()).toEqual(['nether-death', 'death', 'death'])
    expect(new Set(events.map((e) => e.at)).size).toBe(3)
  })

  it('reports a murder from the murderer', () => {
    say(chat('Sam was slain by Ivy_1 using [Axe]'))
    vi.advanceTimersByTime(5000)
    expect(types()).toEqual(['murder'])
  })

  it('knows who is playing after midnight, when the game begins a new log without saying', () => {
    // Rolled over while we watch.
    const roll = (n: number) => {
      fs.writeFileSync(path.join(dir, 'logs', `2026-12-28-${n}.log.gz`), zlib.gzipSync(fs.readFileSync(log)))
      fs.rmSync(log)
      fs.writeFileSync(log, chat('Sam left the game') + '\n')
    }
    say(line('Connecting to example.org, 25565'), chat('Sam has made the advancement [Stone Age]'))
    roll(1)
    vi.advanceTimersByTime(1000)
    say(chat('Ivy_1 drowned'))
    vi.advanceTimersByTime(5000)
    expect(types()).toEqual(['death'])
    // Or before we were started, even twice.
    source.close()
    roll(2)
    const names: string[] = []
    events.length = 0
    source = createMinecraftSource({ dirs: [dir], emit: (e: Detection) => events.push(e), identity: (n: string) => names.push(n) })
    say(chat('Ivy_1 blew up'), chat('Ivy_1 has made the advancement [Stone Age]'), chat('Ivy_1 has made the advancement [Suit Up]'))
    vi.advanceTimersByTime(5000)
    expect(names).toEqual(['Ivy_1'])
    expect(types()).toEqual(['first-advancement', 'death'])
    expect(events[0].at).toBe('Suit Up') // Sam had the other one first, though not with GGOverlay
  })

  it('says so when the game is set up in a way that cannot be read', () => {
    const said: string[] = []
    source.close()
    fs.writeFileSync(path.join(dir, 'options.txt'), 'lang:de_de\nchatVisibility:0\n')
    source = createMinecraftSource({ dirs: [dir], emit: () => {}, status: (t: string) => said.push(t) })
    fs.writeFileSync(path.join(dir, 'options.txt'), 'lang:en_us\nchatVisibility:0\n')
    vi.advanceTimersByTime(5000)
    expect(said[0]).toContain('English')
    expect(said.at(-1)).toBe('')
  })

  it('follows the log into the next time the game is started', () => {
    fs.renameSync(log, log + '.old')
    fs.writeFileSync(log, line('Setting user: Ivy_2') + '\n')
    vi.advanceTimersByTime(1000)
    say(chat('Ivy_2 blew up'))
    vi.advanceTimersByTime(5000)
    expect(types()).toEqual(['death'])
  })
})

const rules = sanitizeRuleset(winecraft)
const table = (): GameState => {
  let state = newGame(rules, 0)
  for (const [id, name] of [['ivy', 'Ivy'], ['sam', 'Sam'], ['kit', 'Kit']]) {
    state = upsertPlayer(state, id, name, 1)
    state = apply(state, id, { type: 'link', link: { game: 'minecraft', state: 'connected', screen: false, mates: false, name: `mc_${id}` } }, 0)
  }
  return state
}
const found = (type: string, more: Partial<Detection> = {}): Detection => ({ game: 'minecraft', type, who: 'me', at: '1', ...more })
const fire = (state: GameState, me: string, d: Detection, now = 1000) => toActions(d, state, me).reduce((s, a) => apply(s, me, a, now), state)
const sips = (state: GameState) => Object.fromEntries(state.players.map((p) => [p.id, p.sips]))

describe('Winecraft rules', () => {
  it('keeps every automatic rule through the safety check', () => {
    expect(rules.rules).toHaveLength(winecraft.rules.length)
    expect(automaticRules(rules).map((r) => r.id)).toEqual(['death', 'murder', 'nether', 'first'])
  })

  it('a death is a whole drink, a Nether death half', () => {
    expect(sips(fire(table(), 'ivy', found('death', { by: 'Zombie' })))).toEqual({ ivy: 20, sam: 0, kit: 0 })
    expect(sips(fire(table(), 'ivy', found('nether-death')))).toEqual({ ivy: 10, sam: 0, kit: 0 })
  })

  it('in a murder only the murderer drinks', () => {
    let state = fire(table(), 'ivy', found('death', { by: 'mc_sam' }))
    state = fire(state, 'sam', found('murder'))
    expect(sips(state)).toEqual({ ivy: 0, sam: 20, kit: 0 })
  })

  it('a victim drinks after all when the murderer has no GGOverlay running to report it', () => {
    const death = found('death', { by: 'mc_sam' })
    expect(toActions(death, table(), 'ivy', ['ivy', 'sam', 'kit'])).toEqual([])
    expect(toActions(death, table(), 'ivy', ['ivy', 'kit'])).toMatchObject([{ ruleId: 'death', targetId: 'ivy' }])
    const waiting = apply(table(), 'sam', { type: 'link', link: { game: 'minecraft', state: 'waiting', screen: false, mates: false, name: 'mc_sam' } }, 0)
    expect(toActions(death, waiting, 'ivy')).toHaveLength(1)
  })

  it('a Nether death is an ordinary one for rulesets without a rule for it', () => {
    const state = table()
    state.ruleset = { ...rules, rules: rules.rules.filter((r) => r.id === 'death') }
    expect(sips(fire(state, 'ivy', found('nether-death')))).toMatchObject({ ivy: 20 })
  })

  it('only the first to an achievement is toasted, however much later the next one is', () => {
    let state = fire(table(), 'ivy', found('first-advancement', { at: 'Stone Age' }))
    state = fire(state, 'sam', found('first-advancement', { at: 'Stone Age' }), 3 * 3600_000)
    expect(sips(state)).toEqual({ ivy: 0, sam: 1, kit: 1 })
    state = fire(state, 'sam', found('first-advancement', { at: 'Suit Up' }), 3 * 3600_000 + 1)
    expect(sips(state)).toEqual({ ivy: 1, sam: 1, kit: 2 })
  })
})

describe('meetings', () => {
  const accuse = (ruleId: string) => apply(table(), 'ivy', { type: 'trigger', ruleId, targetId: 'sam' }, 1000)
  const vote = (s: GameState, id: string, yes: boolean, online?: string[]) => apply(s, id, { type: 'vote', yes, id: s.meeting?.id ?? 0 }, 2000, online)

  it('calling one makes nobody drink yet', () => {
    const state = accuse('slacker')
    expect(state.meeting).toMatchObject({ about: 'sam', sips: 10 })
    expect(sips(state)).toEqual({ ivy: 0, sam: 0, kit: 0 })
  })

  it('all the others have to agree, and the accused has no vote', () => {
    let state = vote(accuse('slacker'), 'sam', false)
    expect(state.meeting!.votes).toEqual({})
    state = vote(vote(state, 'ivy', true), 'kit', true)
    expect(state.meeting).toBeUndefined()
    expect(sips(state)).toEqual({ ivy: 0, sam: 10, kit: 0 })
    const undone = apply(state, 'ivy', { type: 'undo', seq: state.seq }, 3000)
    expect(sips(undone)).toEqual({ ivy: 0, sam: 0, kit: 0 })
  })

  it('a nay keeps the meeting open, to haggle and vote again', () => {
    let state = vote(vote(accuse('sober'), 'ivy', true), 'kit', false)
    expect(sips(state).sam).toBe(0)
    expect(state.meeting!.votes).toEqual({ ivy: true, kit: false })
    state = apply(state, 'ivy', { type: 'propose', about: 'sam', by: -3 }, 2000)
    state = vote(vote(state, 'ivy', true), 'kit', true)
    expect(sips(state).sam).toBe(7)
    // Ending it without agreement lets them off.
    const off = apply(vote(accuse('slacker'), 'kit', false), 'kit', { type: 'adjourn' }, 2000)
    expect([off.meeting, sips(off).sam, off.log.at(-1)!.message]).toEqual([undefined, 0, 'The team let Sam off.'])
  })

  it('goes ahead when the last one it waited for leaves', () => {
    const state = vote(accuse('slacker'), 'ivy', true)
    expect(tick(state, 2000, ['ivy', 'sam', 'kit']).meeting).toBeDefined()
    expect(sips(tick(state, 2000, ['ivy', 'sam'])).sam).toBe(10)
  })

  it('does not wait for players who have left', () => {
    expect(sips(vote(accuse('sober'), 'ivy', true, ['ivy', 'sam']))).toEqual({ ivy: 0, sam: 10, kit: 0 })
  })

  it('changing the question clears the votes, and a late vote for the last meeting is dropped', () => {
    let state = vote(accuse('slacker'), 'ivy', true)
    const old = state.meeting!.id
    state = apply(state, 'kit', { type: 'propose', about: 'sam', sips: 0 }, 2000)
    expect(state.meeting).toMatchObject({ sips: 1, votes: {} })
    state = apply(apply(state, 'kit', { type: 'adjourn' }, 2000), 'kit', { type: 'meet' }, 2001)
    state = apply(state, 'kit', { type: 'propose', about: 'sam', sips: 5 }, 2002)
    expect(apply(state, 'ivy', { type: 'vote', yes: true, id: old }, 2003).meeting!.votes).toEqual({})
  })

  it('the accused cannot change the punishment, pass it on or walk out', () => {
    const state = accuse('slacker')
    expect(apply(state, 'sam', { type: 'propose', about: 'sam', sips: 1 }, 2000)).toBe(state)
    expect(apply(state, 'sam', { type: 'propose', about: 'kit', sips: 10 }, 2000)).toBe(state)
    expect(apply(state, 'sam', { type: 'adjourn' }, 2000)).toBe(state)
    expect(apply(state, 'sam', { type: 'adjourn' }, 2000, ['sam']).meeting).toBeUndefined() // nobody left to judge
    expect(apply(state, 'kit', { type: 'adjourn' }, 2000).meeting).toBeUndefined()
  })

  it('the amount moves in fives and ones, and quick clicks add up', () => {
    let state = accuse('slacker')
    for (const by of [5, 1, 1, -5]) state = apply(state, 'kit', { type: 'propose', about: 'sam', by }, 2000)
    expect(state.meeting!.sips).toBe(12)
    expect(apply(state, 'kit', { type: 'propose', about: 'sam', by: -50 }, 2000).meeting!.sips).toBe(1)
  })

  it('cheating goes to a vote, starting at a full drink', () => {
    const state = accuse('cheat')
    expect(sips(state).sam).toBe(0)
    expect(state.meeting).toMatchObject({ about: 'sam', sips: 20 })
    expect(sips(vote(vote(state, 'ivy', true), 'kit', true)).sam).toBe(20)
  })

  it('an aye for 10 sips is not an aye for 15', () => {
    const state = apply(accuse('slacker'), 'kit', { type: 'propose', about: 'sam', sips: 15 }, 2000)
    const aye = (sips: number) => apply(state, 'ivy', { type: 'vote', yes: true, id: state.meeting!.id, about: 'sam', sips }, 2001).meeting!.votes
    expect([aye(10), aye(15)]).toEqual([{}, { ivy: true }])
  })

  it('ends by itself, so cameras are never left on', () => {
    const state = accuse('slacker')
    expect(tick(state, 1000 + MEETING_MAX_MS).meeting).toBeDefined()
    expect(tick(state, 1001 + MEETING_MAX_MS).meeting).toBeUndefined()
  })
})

describe('the empty glass every 30 minutes', () => {
  const half = 30 * 60_000
  /** The table with these totals already drunk. */
  const drunk = (ivy: number, sam: number, kit: number): GameState => {
    const state = table()
    const totals: Record<string, number> = { ivy, sam, kit }
    return { ...state, startedAt: 0, players: state.players.map((p) => ({ ...p, sips: totals[p.id] })) }
  }
  const last = (s: GameState) => s.log.at(-1)!

  it('counts sips towards the glass, and finishes one that was started', () => {
    // Nothing yet: a whole glass. 15 sips in: the last 5. A death and 5 sips: the second glass.
    const state = tick(drunk(0, 15, 25), half)
    expect(last(state)).toMatchObject({ kind: 'glass', sips: { ivy: 20, sam: 5, kit: 15 } })
    expect(sips(state)).toEqual({ ivy: 20, sam: 20, kit: 40 })
    expect(headline(last(state), state.players, 'sam')).toBe('Show your empty glass')
    expect(reason(last(state), 'sam')).toBe('30 minutes are up. 5 sips to go.')
    expect(headline(last(state), state.players, 'x')).toBe('Ivy, Sam & Kit show an empty glass')
  })

  it('asks for one glass, not eight, when the host was asleep or the game is picked up the next day', () => {
    const state = tick(drunk(0, 0, 0), 8 * half + 1000)
    expect(sips(state)).toEqual({ ivy: 20, sam: 20, kit: 20 })
    expect(tick(state, 8 * half + 2000)).toBe(state)
    expect(sips(tick(state, 9 * half))).toEqual({ ivy: 40, sam: 40, kit: 40 })
  })

  it('leaves out an empty glass, and starts fresh every half hour, however much came before', () => {
    let state = tick(drunk(20, 40, 20), half)
    expect(last(state)).toMatchObject({ kind: 'info', message: 'Glass check: every glass is empty.' })
    state = tick(state, 2 * half)
    expect(last(state).sips).toEqual({ ivy: 20, sam: 20, kit: 20 })
    expect(sips(tick(state, 3 * half))).toEqual({ ivy: 60, sam: 80, kit: 60 })
  })

  it('taking back a death from before the last check leaves nothing extra to drink', () => {
    let state = apply(drunk(0, 0, 0), 'ivy', { type: 'trigger', ruleId: 'death', targetId: 'ivy' }, 1000)
    const death = state.seq
    state = apply(tick(apply(state, 'ivy', { type: 'done' }, 1001), half), 'ivy', { type: 'undo', seq: death }, half + 1)
    expect(last(tick(state, 2 * half)).sips.ivy).toBe(20)
  })

  it('a break stops the clock by vote, and it goes on from where it was', () => {
    const vote = (s: GameState, id: string, yes: boolean, now: number) => apply(s, id, { type: 'vote', yes, id: s.meeting!.id }, now)
    let state = apply(drunk(0, 0, 0), 'ivy', { type: 'pause' }, half - 60_000)
    expect(state.meeting).toMatchObject({ clock: 'pause', votes: { ivy: true } })
    expect(state.pausedAt).toBeUndefined() // asking is not enough
    expect(apply(state, 'kit', { type: 'propose', about: 'sam', sips: 5 }, half - 60_000)).toBe(state)
    const no = vote(state, 'sam', false, half - 60_000)
    expect([no.meeting, no.pausedAt]).toEqual([undefined, undefined])
    state = vote(vote(state, 'kit', true, half - 60_000), 'sam', true, half - 60_000)
    expect(state.meeting).toBeUndefined()
    expect(sips(tick(state, 5 * half))).toEqual({ ivy: 0, sam: 0, kit: 0 })
    // An hour later: a minute was left, and still is.
    state = apply(tick(state, 3 * half), 'sam', { type: 'pause' }, 3 * half)
    expect(state.meeting!.clock).toBe('resume')
    state = vote(vote(state, 'ivy', true, 3 * half), 'kit', true, 3 * half)
    expect(state.pausedAt).toBeUndefined()
    expect(sips(tick(state, 3 * half + 59_000)).ivy).toBe(0)
    expect(sips(tick(state, 3 * half + 60_000)).ivy).toBe(20)
    expect(apply(drunk(0, 0, 0), 'ivy', { type: 'pause' }, 1000, ['ivy']).pausedAt).toBe(1000) // nobody else to ask
  })

  it('half strength is a glass every other time', () => {
    let state = drunk(0, 0, 0)
    state = { ...state, players: state.players.map((p) => ({ ...p, modifier: p.id === 'ivy' ? 0.5 : 1 })) }
    const seen = [1, 2, 3].map((n) => (state = tick(state, n * half)).players.find((p) => p.id === 'ivy')!.sips)
    expect(seen).toEqual([20, 20, 40])
  })

  it('a drink still waiting has to go too, and one Done covers it', () => {
    let state = apply({ ...drunk(0, 20, 20), startedAt: 0 }, 'ivy', { type: 'trigger', ruleId: 'death', targetId: 'ivy' }, 1000)
    state = apply(state, 'ivy', { type: 'wait', seq: state.seq }, 1001)
    state = tick(state, half)
    expect(last(state)).toMatchObject({ kind: 'glass', sips: { ivy: 0 }, left: { ivy: 20 } })
    expect(reason(last(state), 'ivy')).toBe('30 minutes are up. A full drink to go.')
    expect(sips(state).ivy).toBe(20) // not charged twice
    expect(apply(state, 'ivy', { type: 'wait', seq: state.seq }, half + 1)).toBe(state) // no putting it off
    expect(apply(state, 'ivy', { type: 'done', seq: state.seq }, half + 1).rounds).toEqual([])
    expect(apply(state, 'ivy', { type: 'done' }, half + 1).rounds).toEqual([])
  })
})
