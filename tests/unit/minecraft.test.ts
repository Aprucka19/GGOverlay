import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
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
    expect(automaticRules(rules).map((r) => r.id)).toEqual(['death', 'murder', 'nether', 'first', 'alone'])
    expect(rules.rules.find((r) => r.id === 'sober')!.unanimous).toBe(true)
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
    expect(state.meeting).toMatchObject({ about: 'sam', sips: 10, unanimous: false })
    expect(sips(state)).toEqual({ ivy: 0, sam: 0, kit: 0 })
  })

  it('most of the others decide, and the accused has no vote', () => {
    let state = vote(accuse('slacker'), 'sam', false)
    expect(state.meeting!.votes).toEqual({})
    state = vote(vote(state, 'ivy', true), 'kit', true)
    expect(state.meeting).toBeUndefined()
    expect(sips(state)).toEqual({ ivy: 0, sam: 10, kit: 0 })
    const undone = apply(state, 'ivy', { type: 'undo', seq: state.seq }, 3000)
    expect(sips(undone)).toEqual({ ivy: 0, sam: 0, kit: 0 })
  })

  it('one nay saves the most sober player', () => {
    const state = vote(vote(accuse('sober'), 'ivy', true), 'kit', false)
    expect(state.meeting).toBeUndefined()
    expect(sips(state)).toEqual({ ivy: 0, sam: 0, kit: 0 })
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

  it('ends by itself, so cameras are never left on', () => {
    const state = accuse('slacker')
    expect(tick(state, 1000 + MEETING_MAX_MS).meeting).toBeDefined()
    expect(tick(state, 1001 + MEETING_MAX_MS).meeting).toBeUndefined()
  })
})
