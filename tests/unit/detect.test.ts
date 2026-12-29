import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply, newGame, upsertPlayer } from '../../src/core/engine'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { GameState } from '../../src/core/types'
import { automaticRules, coveredRules, INTEGRATIONS, suggestEvent } from '../../src/core/integrations'
import { coversMate, toActions } from '../../src/detect/autofire'

const require = createRequire(import.meta.url)
const { createParser } = require('../../desktop/detect/sts2-log.cjs')
const { readSave, newCurses, newHeals, flawless, contestLosers } = require('../../desktop/detect/sts2-save.cjs')
const { createHitWatcher, parseHp } = require('../../desktop/detect/hp.cjs')
const { tail } = require('../../desktop/detect/tail.cjs')
const { createSts2Source } = require('../../desktop/detect/sts2.cjs')

const ME = '76561190000000001'
const MATE = '76561190000000002'

// Line shapes copied from a real v0.111.1 co-op log, with made-up ids.
const HELLO = `[INFO] [SteamHost] Initializing Steam host. Our player id: ${ME}`
const move = (col: number, row: number) => `[DEBUG] [ActionExecutor] Executing action: MoveToMapCoordAction ${ME} MapCoord (${col}, ${row})`
const arrive = (col: number, row: number) =>
  `[DEBUG] [RunLocationTargetedMessageBuffer] Run location changed to act 0 coord (${col}, ${row}) room 0 (previously at: act 0 coord (0, 0) room 0), checking`
const vote = (who: string, col: number, row: number) => `[INFO] Player vote changed for ${who}: ->MapVote (gen: 1 coord: (${col}, ${row}))`
const potion = (who: string) => `[INFO] Player ${who} using potion WEAK_POTION (targeting Brute Raider (index 4))`
const rest = (who: string, option: string) =>
  `[DEBUG] [RestSiteSynchronizer] Rest site option index 0 chosen for player ${who} with success True. Option: ${option}`
const died = (who: string) => `[INFO] Player ${who} died, doing death handling`
const combat = (name: string) => `[INFO] Creating NCombatRoom with mode=ActiveCombat encounter=${name}.`
const won = (name: string) => `[INFO] CHARACTER.SILENT has won against encounter ENCOUNTER.${name}. That's 6 wins`
const pick = (who: string, i: number) => `[DEBUG] [ActionExecutor] Executing action: NetPickRelicAction for player ${who} index ${i}`
const picked = (i: number, relic: string) =>
  `[DEBUG] [TreasureRoomRelicSynchronizer] Player MegaCrit.Sts2.Core.Entities.Players.Player picked relic at index ${i}: ${relic} (123)`

const run = (lines: string[]) => {
  const parser = createParser()
  return lines.flatMap((l) => parser.push(l))
}

describe('Slay the Spire 2 log', () => {
  it('counts each potion, campfire heals only, and one death per room', () => {
    const events = run([HELLO, arrive(1, 1), potion(ME), potion(ME), rest(ME, 'SMITH'), rest(MATE, 'HEAL'), died(MATE), died(MATE)])
    expect(events).toEqual([
      { type: 'potion', player: ME, at: '0.1.1', n: 1 },
      { type: 'potion', player: ME, at: '0.1.1', n: 2 },
      { type: 'rest-heal', player: MATE, at: '0.1.1' },
      { type: 'death', player: MATE, at: '0.1.1' },
    ])
  })

  it('counts the last death of a lost run, which has no line of its own', () => {
    const lost = '[INFO] CHARACTER.SILENT has lost to encounter ENCOUNTER.PHROG_PARASITE_ELITE. That\'s 2 losses'
    expect(run([HELLO, arrive(1, 1), lost])).toEqual([{ type: 'death', player: ME, at: '0.1.1' }])
    expect(run([HELLO, arrive(1, 1), died(ME), lost])).toHaveLength(1)
  })

  it('does not count giving up as dying', () => {
    const lost = '[INFO] CHARACTER.SILENT has lost to encounter ENCOUNTER.TOADPOLES_WEAK. That\'s 1 losses'
    expect(run([HELLO, '[INFO] Abandoning an in-progress run (player-initiated)', lost])).toEqual([])
  })

  it('ignores an old run thrown away from the main menu, but not the next one', () => {
    const lost = '[INFO] CHARACTER.IRONCLAD has lost to encounter ENCOUNTER.SLUDGE_SPINNER_WEAK. That\'s 1 losses'
    const saved = '[INFO] Saved run history: 1798390940.run'
    expect(run([HELLO, '[INFO] Abandoning run from main menu', lost, saved])).toEqual([])
    const events = run([HELLO, '[INFO] Abandoning run from main menu', lost, saved, '[INFO] Embarking on a multiplayer run', arrive(1, 1), lost, saved])
    expect(events.map((e: any) => e.type)).toEqual(['run-start', 'death', 'run-end'])
  })

  it('does not carry a solo vote, or one from an unfinished move, into a co-op vote', () => {
    // As logged on a real night: a solo run, the game restarted, then a co-op run where both chose the same.
    expect(run([vote('1', 4, 1), HELLO, '[INFO] Embarking on a multiplayer run', vote(ME, 3, 1), vote(MATE, 3, 1), move(3, 1)]).map((e: any) => e.type)).toEqual(['run-start'])
    expect(run([vote('1', 4, 1), vote(ME, 3, 1), vote(MATE, 3, 1), move(3, 1)])).toEqual([])
    expect(run([vote('7', 5, 1), arrive(3, 1), vote(ME, 3, 2), vote(MATE, 3, 2), move(3, 2)])).toEqual([])
  })

  it('tracks the position of a single-player run by its moves', () => {
    const events = run([vote('1', 3, 1), rest('1', 'HEAL'), vote('1', 3, 2), rest('1', 'HEAL')])
    expect(events.map((e: any) => e.at)).toEqual(['s1.3.1', 's2.3.2'])
  })

  it('finds who was outvoted, using the last vote each made', () => {
    expect(run([vote(ME, 5, 1), vote(ME, 4, 1), vote(MATE, 4, 1), move(4, 1)])).toEqual([])
    expect(run([vote(ME, 5, 2), vote(MATE, 4, 2), move(4, 2)])).toEqual([{ type: 'outvoted', player: ME, at: '0.4.2' }])
  })

  it('tells elite and boss wins apart from ordinary ones', () => {
    const types = (name: string) => run([combat(name), won(name)]).map((e: any) => e.type)
    expect(types('NIBBITS_WEAK')).toEqual(['combat-start', 'combat-won'])
    expect(types('SKULKING_COLONY_ELITE')).toEqual(['combat-start', 'combat-won', 'elite-down'])
    expect(types('WATERFALL_GIANT_BOSS')).toEqual(['combat-start', 'combat-won', 'boss-down'])
  })

  it('spots two players wanting the same relic, once', () => {
    const lines = [arrive(4, 8), pick(ME, 0), picked(0, 'RELIC.LANTERN'), pick(MATE, 0), picked(0, 'RELIC.LANTERN')]
    expect(run(lines)).toEqual([{ type: 'relic-contest', relic: 'RELIC.LANTERN', players: [ME, MATE], at: '0.4.8' }])
    expect(run([pick(ME, 0), picked(0, 'RELIC.A'), pick(MATE, 1), picked(1, 'RELIC.B')])).toEqual([])
  })
})

const save = (mine: object, theirs: object = {}, start = 1) => {
  const player = (id: string, { deck = [] as string[], relics = [] as string[] }) =>
    `{"net_id":${id},"deck":[${deck.map((c) => `{"id":"${c}"}`)}],"relics":[${relics.map((r) => `{"id":"${r}"}`)}]}`
  const stats = (id: string, p: any) => `{"player_id":${id},"damage_taken":${p.damage ?? 3}}`
  return `{"start_time":${start},"players":[${player(ME, mine)},${player(MATE, theirs)}],
    "map_point_history":[[{"player_stats":[${stats(ME, mine)},${stats(MATE, theirs)}]}]]}`
}

describe('Slay the Spire 2 save', () => {
  it('keeps Steam ids exact', () => expect(readSave(save({})).players[0].id).toBe(ME))

  it('reports only curses added since the last look, ignoring the one every run starts with', () => {
    const before = readSave(save({ deck: ['CARD.ASCENDERS_BANE', 'CARD.INJURY'] }))
    const after = readSave(save({ deck: ['CARD.ASCENDERS_BANE', 'CARD.INJURY', 'CARD.INJURY', 'CARD.STRIKE'] }, { deck: ['CARD.DOUBT'] }))
    expect(newCurses(before, after).map((e: any) => [e.player, e.at])).toEqual([[ME, 'CARD.INJURY.2'], [MATE, 'CARD.DOUBT.1']])
    expect(newCurses(null, after)).toEqual([])
  })

  it('counts a curse from the opening room of a new run, but not those of an old run being continued', () => {
    const before = readSave(save({ deck: ['CARD.DOUBT'] }, {}, 5))
    const opening = readSave(save({}, { deck: ['CARD.ASCENDERS_BANE', 'CARD.INJURY'] }, 6))
    expect(newCurses(before, opening).map((e: any) => [e.player, e.at])).toEqual([[MATE, 'CARD.INJURY.1']])
    expect(newCurses(before, { ...opening, floors: 2 })).toEqual([])
    expect(newCurses(before, { ...opening, run: 4 })).toEqual([])
  })

  it('finds campfire rests added since the last look', () => {
    const at = (choice: string) =>
      readSave(`{"start_time":1,"players":[{"net_id":1}],"map_point_history":[[{"player_stats":[{"player_id":1,"rest_site_choices":["${choice}"]}]}]]}`)
    expect(newHeals(at('SMITH'), at('HEAL'))).toEqual([{ type: 'rest-heal', player: '1', at: 'floor0.0' }])
    expect(newHeals(at('HEAL'), at('HEAL'))).toEqual([])
  })

  it('knows who took no damage and who lost a contested relic', () => {
    const state = readSave(save({ damage: 0, relics: ['RELIC.LANTERN'] }))
    expect(flawless(state, 'x').map((e: any) => e.player)).toEqual([ME])
    const contest = { relic: 'RELIC.LANTERN', players: [ME, MATE], at: 'x' }
    expect(contestLosers(state, contest)).toEqual([{ type: 'rps-loss', player: MATE, at: 'x' }])
    expect(contestLosers(readSave(save({})), contest)).toBeNull()
  })
})

describe('HP from the screen', () => {
  it('reads current HP out of HUD text', () => {
    expect(parseHp('Silent  55/70  99  10')).toBe(55)
    expect(parseHp('3/3 energy, then 12 / 80')).toBe(12)
    expect(parseHp('99 gold')).toBeNull()
  })

  it('compares the last reading before the enemy moved with one after they stop', async () => {
    vi.useFakeTimers()
    let hp = 70
    const hits: number[] = []
    const watcher = createHitWatcher({ read: async () => hp, onHit: (h: any) => hits.push(h.lost) })
    watcher.start()
    for (const after of [50, 31, 31, 10]) {
      await vi.advanceTimersByTimeAsync(1100)
      watcher.enemyMove()
      hp = after
      await vi.advanceTimersByTimeAsync(1000)
      watcher.enemyMove()
      await vi.advanceTimersByTimeAsync(3000)
    }
    watcher.stop()
    vi.useRealTimers()
    expect(hits).toEqual([20, 21])
  })
})

describe('reading HP', () => {
  it('needs a big hit to be read twice, and carries on after a failed reading', async () => {
    vi.useFakeTimers()
    const hits: number[] = []
    let readings: (number | Error)[] = []
    let hp = 60
    const read = async () => {
      const next = readings.shift() ?? hp
      if (next instanceof Error) throw next
      return next
    }
    const watcher = createHitWatcher({ read, onHit: (h: any) => hits.push(h.lost) })
    watcher.start()
    readings = [new Error('no window')]
    await vi.advanceTimersByTimeAsync(2100)
    readings = [6, 60] // "60" misread once
    watcher.enemyMove()
    await vi.advanceTimersByTimeAsync(4500)
    expect(hits).toEqual([])
    hp = 30
    watcher.enemyMove()
    await vi.advanceTimersByTimeAsync(4500)
    expect(hits).toEqual([30])
    watcher.enemyMove()
    hp = 1
    watcher.close()
    await vi.advanceTimersByTimeAsync(4500)
    expect(hits).toEqual([30])
    vi.useRealTimers()
  })
})

describe('following the files', () => {
  const dirs: string[] = []
  const temp = () => dirs[dirs.push(fs.mkdtempSync(path.join(os.tmpdir(), 'gg-'))) - 1]
  afterEach(() => {
    vi.useRealTimers()
    for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true })
  })

  it('marks what was already there, waits for whole lines and survives rotation', () => {
    vi.useFakeTimers()
    const file = path.join(temp(), 'log')
    fs.writeFileSync(file, 'a\n')
    const seen: [string, boolean][] = []
    const t = tail(file, (line: string, old: boolean) => seen.push([line, old]))
    fs.appendFileSync(file, 'b\nhal')
    t.poll()
    fs.appendFileSync(file, 'f\n')
    t.poll()
    fs.rmSync(file)
    fs.writeFileSync(file, 'new\n')
    t.poll()
    expect(seen).toEqual([['a', true], ['b', false], ['half', false], ['new', false]])
    t.close()
  })

  it('is not stopped by a line that breaks its reader, and says when the game started a new log', () => {
    vi.useFakeTimers()
    const file = path.join(temp(), 'log')
    fs.writeFileSync(file, '')
    const seen: string[] = []
    const errors: unknown[] = []
    const t = tail(file, (line: string) => {
      if (line === 'bad') throw new Error('no')
      seen.push(line)
    }, { onRestart: () => seen.push('(new log)'), onError: (e: unknown) => errors.push(e) })
    fs.appendFileSync(file, 'a\nbad\nb\n')
    t.poll()
    fs.rmSync(file)
    fs.writeFileSync(file, 'c\n')
    t.poll()
    expect(seen).toEqual(['a', 'b', '(new log)', 'c'])
    expect(errors).toHaveLength(1)
    t.close()
  })

  it('emits from the log and the save, for the teammate only what their machine may not know', () => {
    vi.useFakeTimers()
    const dir = temp()
    const saves = path.join(dir, 'steam', ME, 'profile1', 'saves')
    fs.mkdirSync(path.join(dir, 'logs'), { recursive: true })
    fs.mkdirSync(saves, { recursive: true })
    const log = path.join(dir, 'logs', 'godot.log')
    const file = path.join(saves, 'current_run_mp.save')
    fs.writeFileSync(log, `${HELLO}\n${arrive(1, 1)}\n${potion(ME)}\n`)
    fs.writeFileSync(file, save({}))
    const found: string[] = []
    const source = createSts2Source({ dir, mates: true, emit: (e: any) => found.push(`${e.type} ${e.who}`) })
    fs.writeFileSync(file, save({ damage: 0 }, { deck: ['CARD.DOUBT'] }))
    fs.utimesSync(file, new Date(), new Date(Date.now() + 5000))
    fs.appendFileSync(log, `${potion(MATE)}\n${potion(ME)}\n${combat('X_ELITE')}\n${won('X_ELITE')}\n`)
    vi.advanceTimersByTime(1100)
    expect(found.sort()).toEqual(['curse mate', 'elite-down all', 'flawless me', 'potion me'])

    // Both untouched: both are named. A save from some other time says nothing about this fight.
    found.length = 0
    fs.writeFileSync(file, save({ damage: 0 }, { damage: 0, deck: ['CARD.DOUBT'] }).replace('[[{', '[[{},{'))
    fs.utimesSync(file, new Date(), new Date(Date.now() + 6000))
    fs.appendFileSync(log, `${arrive(1, 2)}\n${combat('X_WEAK')}\n${won('X_WEAK')}\n`)
    vi.advanceTimersByTime(1100)
    expect(found.sort()).toEqual(['flawless mate', 'flawless me'])
    found.length = 0
    fs.utimesSync(file, new Date(), new Date(Date.now() - 3600_000))
    fs.appendFileSync(log, `${arrive(1, 3)}\n${combat('X_WEAK')}\n${won('X_WEAK')}\n`)
    vi.advanceTimersByTime(1100)
    expect(found).toEqual([])
    source.close()
  })
})

const spire = sanitizeRuleset({
  name: 'Spire',
  game: 'sts2',
  rules: [
    { id: 'r3', type: 'one', trigger: 'Uses a potion', sips: 1, event: 'potion' },
    { id: 'r8', type: 'all', trigger: 'Elite defeated', sips: 1, event: 'elite-down' },
  ],
})
const table = (rules = spire) => upsertPlayer(upsertPlayer(newGame(rules, 0), 'a', 'Ann', 1), 'b', 'Ben', 1)
const sips = (s: GameState) => s.players.map((p) => p.sips)
const potionAt = (at: string, who: 'me' | 'mate' = 'me') => ({ game: 'sts2', type: 'potion', who, at })
const fireOn = (state: GameState, actor: string, found: Parameters<typeof toActions>[0], now: number) =>
  toActions(found, state, actor).reduce((s, action) => apply(s, actor, action, now), state)

describe('firing what was detected', () => {
  it('counts a shared event once however many machines report it, and keeps it undoable', () => {
    const found = { game: 'sts2', type: 'elite-down', who: 'all' as const, at: '0.1.1' }
    let state = fireOn(table(), 'a', found, 1000)
    state = fireOn(state, 'b', found, 40_000)
    expect(sips(state)).toEqual([1, 1])
    expect(state.log.at(-1)!.auto).toBe(true)
    state = apply(state, 'a', { type: 'undo', seq: state.seq }, 41_000)
    expect(sips(fireOn(state, 'b', found, 42_000))).toEqual([0, 0])
  })

  it('counts two potions in a row, but not one a person just reported', () => {
    let state = fireOn(table(), 'a', potionAt('1'), 1000)
    state = fireOn(state, 'a', potionAt('1#2'), 2000)
    expect(sips(state)).toEqual([2, 0])
    state = apply(state, 'b', { type: 'trigger', ruleId: 'r3', targetId: 'a' }, 60_000)
    expect(sips(fireOn(state, 'a', potionAt('2'), 62_000))).toEqual([3, 0])
  })

  it('counts each player when a personal moment makes everyone drink, once each', () => {
    const all = sanitizeRuleset({ game: 'sts2', rules: [{ id: 'p', type: 'all', trigger: 'Potion!', event: 'potion' }] })
    let state = fireOn(table(all), 'a', potionAt('1'), 1000)
    state = fireOn(state, 'b', potionAt('1'), 2000)
    expect(sips(state)).toEqual([2, 2])
    // The host's machine reporting Ben's same potion adds nothing.
    expect(sips(fireOn(state, 'a', potionAt('1', 'mate'), 3000))).toEqual([2, 2])
  })

  it('names the teammate only when there is exactly one', () => {
    expect(toActions(potionAt('1', 'mate'), table(), 'a')).toMatchObject([{ targetId: 'b' }])
    expect(toActions(potionAt('1', 'mate'), upsertPlayer(table(), 'c', 'Cat', 1), 'a')).toEqual([])
  })

  it('has each drink for the other when both come out untouched', () => {
    const rules = sanitizeRuleset({ game: 'sts2', rules: [{ id: 'r2', type: 'others', trigger: 'Untouched', sips: 1, event: 'flawless' }] })
    const found = (who: 'me' | 'mate') => ({ game: 'sts2', type: 'flawless', who, at: '0.6.5' })
    const state = fireOn(fireOn(table(rules), 'a', found('me'), 1000), 'a', found('mate'), 1001)
    expect(sips(state)).toEqual([1, 1])
    expect(state.log.filter((e) => e.kind === 'rule')).toHaveLength(2)
  })

  it('reports for the one other player once they have connected the same game', () => {
    const link = { game: 'sts2', state: 'connected' as const, screen: false, mates: false }
    const [a, b] = table().players
    expect(coversMate('sts2', false, [a, b], 'a')).toBe(false)
    expect(coversMate('sts2', true, [a, b], 'a')).toBe(true)
    expect(coversMate('sts2', false, [a, { ...b, link }], 'a')).toBe(true)
    expect(coversMate('sts2', false, [a, { ...b, link: { ...link, game: 'minecraft' } }], 'a')).toBe(false)
    expect(coversMate('sts2', true, [a, { ...b, link }, { ...b, id: 'c' }], 'a')).toBe(false)
  })

  it('never fires a manual ruleset, whatever its rules are called', () => {
    const manual = sanitizeRuleset({ rules: [{ id: 'r3', type: 'one', trigger: 'Uses a potion', event: 'potion' }] })
    expect(manual.rules[0].event).toBeUndefined()
    expect(toActions(potionAt('1'), table(manual), 'a')).toEqual([])
    expect(toActions({ ...potionAt('1'), game: 'other' }, table(), 'a')).toEqual([])
  })

  it('refuses a detection made against rules that have just been switched', () => {
    const [action] = toActions(potionAt('1'), table(), 'a')
    const manual = table(sanitizeRuleset({ rules: [{ id: 'r3', type: 'one', trigger: 'Something else' }] }))
    expect(apply(manual, 'a', action, 1000)).toBe(manual)
  })
})

describe('automatic rulesets', () => {
  const ruleset = (rule: object, game = 'sts2') => sanitizeRuleset({ game, rules: [{ id: 'x', trigger: 't', ...rule }] })

  it('drops events that could never fire as written', () => {
    expect(ruleset({ type: 'one', event: 'boss-down' }).rules[0].event).toBeUndefined()
    expect(ruleset({ type: 'pace', event: 'potion' }).rules[0].event).toBeUndefined()
  })

  it('keeps games and events from a newer version, without firing them here', () => {
    const future = ruleset({ type: 'one', event: 'goal' }, 'rocket-league')
    expect([future.game, future.rules[0].event]).toEqual(['rocket-league', 'goal'])
    expect(automaticRules(future)).toEqual([])
    expect(automaticRules(ruleset({ type: 'one', event: 'not-yet' }))).toEqual([])
  })

  it('knows what each connection can report', () => {
    const both = sanitizeRuleset({ game: 'sts2', rules: [{ trigger: 'a', event: 'potion' }, { trigger: 'b', event: 'big-hit' }] })
    const link = { game: 'sts2', state: 'connected' as const, screen: false, mates: false }
    expect(coveredRules(both, link)).toHaveLength(1)
    expect(coveredRules(both, { ...link, screen: true })).toHaveLength(2)
    expect(coveredRules(both, { ...link, game: 'other' })).toEqual([])
  })

  it('ships a Slay the Spire 2 set using every event, and can suggest the same from wording', () => {
    const set = sanitizeRuleset(JSON.parse(fs.readFileSync('rulesets/slay-the-spire-2.json', 'utf8')))
    const events = INTEGRATIONS[0].events.map((e) => e.id)
    expect(set.rules.map((r) => r.event)).toEqual(events)
    expect(set.rules.map((r) => suggestEvent('sts2', r))).toEqual(events)
  })
})

describe('connections', () => {
  const link = { game: 'sts2', state: 'connected' as const, screen: true, mates: false }
  const base = () => upsertPlayer(upsertPlayer(newGame(sanitizeRuleset({ name: 'x', rules: [{ id: 'r', type: 'all', trigger: 'x', message: 'x', sips: 1 }] }), 0), 'a', 'Al', 1), 'b', 'Bo', 1)

  it('records each player separately and survives a rename', () => {
    let state = apply(base(), 'a', { type: 'link', link }, 1)
    state = apply(state, 'b', { type: 'link', link: { ...link, state: 'waiting' } }, 2)
    state = upsertPlayer(state, 'a', 'Alex', 1)
    expect(state.players.map((p) => p.link?.state)).toEqual(['connected', 'waiting'])
    expect(apply(state, 'a', { type: 'link', link: null }, 3).players[0].link).toBeUndefined()
  })

  it('ignores repeats, strangers and junk from another device', () => {
    const state = apply(base(), 'a', { type: 'link', link }, 1)
    expect(apply(state, 'a', { type: 'link', link }, 2)).toBe(state)
    expect(apply(state, 'z', { type: 'link', link }, 2)).toBe(state)
    const junk = apply(state, 'b', { type: 'link', link: { game: 'g'.repeat(99), state: 'x', note: 'n'.repeat(999) } as never }, 2)
    expect(junk.players[1].link).toMatchObject({ state: 'waiting', screen: false })
    expect(junk.players[1].link!.game).toHaveLength(24)
    expect(junk.players[1].link!.note).toHaveLength(160)
  })

  it('finds the game process on each platform', () => {
    const { listed } = require('../../desktop/detect/running.cjs')
    const names = ['Slay the Spire 2', 'SlayTheSpire2', 'SlayTheSpire2.exe']
    expect(listed('launchd\nSlay the Spire 2\n', names, 'darwin')).toBe(true)
    expect(listed('"SlayTheSpire2.exe","12","Console","1","9 K"\r\n', names, 'win32')).toBe(true)
    expect(listed('Slay the Spire \n', names, 'linux')).toBe(true)
    expect(listed('steam\n', names, 'darwin')).toBe(false)
  })
})
