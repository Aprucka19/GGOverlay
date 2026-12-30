/**
 * For every event a rule can name: what the game writes when it happens, and the look-alikes that must
 * not count. `every-rule.test.ts` fails for an event with no entry here. Lines are copied from real logs,
 * with made-up names and ids. A bug report becomes a new entry first, and a fix second.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { vi } from 'vitest'
import type { Detection } from '../../src/detect/autofire'

const require = createRequire(import.meta.url)
const { createSts2Source } = require('../../desktop/detect/sts2.cjs')
const { createMinecraftSource } = require('../../desktop/detect/minecraft.cjs')
const { createMatch } = require('../../desktop/detect/were-all-in.cjs')

type Found = Omit<Detection, 'game'>
/** Plays a scene through the real detector and returns what this computer reported. Needs fake timers. */
type Scene = () => Promise<Found[]>
export interface Example {
  happens: Record<string, Scene>
  /** At least one: the situation most easily mistaken for it. */
  not: Record<string, Scene>
}

async function inFolder(play: (dir: string, found: Found[]) => Promise<{ close(): void }>) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gg-example-'))
  const found: Found[] = []
  try {
    ;(await play(dir, found)).close()
  } finally {
    fs.rmSync(dir, { recursive: true, force: true })
  }
  return found
}

// Slay the Spire 2

const ME = '76561190000000001'
const MATE = '76561190000000002'
const HELLO = `[INFO] [SteamHost] Initializing Steam host. Our player id: ${ME}`
const COOP = '[INFO] Embarking on a multiplayer run'
const at = (col: number, row: number) => `[DEBUG] [RunLocationTargetedMessageBuffer] Run location changed to act 0 coord (${col}, ${row}) room 0 (previously at: x), checking`
const move = (col: number, row: number) => `[DEBUG] [ActionExecutor] Executing action: MoveToMapCoordAction ${ME} MapCoord (${col}, ${row})`
const vote = (who: string, col: number, row: number) => `[INFO] Player vote changed for ${who}: ->MapVote (gen: ${row} coord: (${col}, ${row}))`
const potion = (who: string) => `[INFO] Player ${who} using potion WEAK_POTION (targeting Brute Raider (index 4))`
const rest = (who: string, option: string) => `[DEBUG] [RestSiteSynchronizer] Rest site option index 0 chosen for player ${who} with success True. Option: ${option}`
const died = (who: string) => `[INFO] Player ${who} died, doing death handling`
const fight = (name: string) => `[INFO] Creating NCombatRoom with mode=ActiveCombat encounter=${name}.`
const won = (name: string) => `[INFO] CHARACTER.SILENT has won against encounter ENCOUNTER.${name}. That's 6 wins`
const lost = (name: string) => `[INFO] CHARACTER.SILENT has lost to encounter ENCOUNTER.${name}. That's 2 losses`
const SAVED = '[INFO] Saved run history: 1798390940.run'
const pick = (who: string, i: number) => `[DEBUG] [ActionExecutor] Executing action: NetPickRelicAction for player ${who} index ${i}`
const LANTERN = '[DEBUG] [TreasureRoomRelicSynchronizer] Player MegaCrit.Sts2.Core.Entities.Players.Player picked relic at index 0: RELIC.LANTERN (123)'

interface Side { deck?: string[]; relics?: string[]; damage?: number }
const save = (mine: Side, theirs: Side = {}) => {
  const ids = (l: string[] = []) => l.map((id) => ({ id }))
  const player = (id: string, s: Side) => ({ net_id: id, deck: ids(s.deck), relics: ids(s.relics) })
  const stats = (id: string, s: Side) => ({ player_id: id, damage_taken: s.damage ?? 3 })
  return JSON.stringify({ start_time: 1, players: [player(ME, mine), player(MATE, theirs)], map_point_history: [[{ player_stats: [stats(ME, mine), stats(MATE, theirs)] }]] })
}

interface Spire { lines?: string[]; saved?: string; savedAgo?: number; hp?: number[] }
const spire = ({ lines = [], saved, savedAgo = 0, hp }: Spire): Scene => () =>
  inFolder(async (dir, found) => {
    const log = path.join(dir, 'logs', 'godot.log')
    const file = path.join(dir, 'steam', ME, 'profile1', 'saves', 'current_run_mp.save')
    fs.mkdirSync(path.dirname(log), { recursive: true })
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(log, [HELLO, COOP, at(1, 1), ''].join('\n'))
    fs.writeFileSync(file, save({}))
    fs.utimesSync(file, 1, 1)
    let now = hp?.[0]
    const screenReader = hp && { text: async () => `Silent ${now}/80`, close() {} }
    const source = createSts2Source({ dir, mates: true, screenReader, emit: (e: Found) => found.push(e) })
    if (saved) {
      fs.writeFileSync(file, saved)
      fs.utimesSync(file, new Date(), new Date(Date.now() - savedAgo))
    }
    fs.appendFileSync(log, lines.map((l) => l + '\n').join(''))
    await vi.advanceTimersByTimeAsync(2500)
    for (const next of hp?.slice(1) ?? []) {
      fs.appendFileSync(log, '[INFO] Monster TOADPOLE performing move BITE\n')
      await vi.advanceTimersByTimeAsync(600)
      now = next
      await vi.advanceTimersByTimeAsync(5000)
    }
    return source
  })

// Minecraft

const chat = (text: string) => `[13:25:23] [Render thread/INFO]: [System] [CHAT] ${text}`
const minecraft = (...lines: string[]): Scene => () =>
  inFolder(async (dir, found) => {
    const log = path.join(dir, 'logs', 'latest.log')
    fs.mkdirSync(path.dirname(log))
    fs.writeFileSync(log, '[13:25:20] [Render thread/INFO]: Setting user: Ivy_1\n')
    const source = createMinecraftSource({ dirs: [dir], emit: (e: Found) => found.push(e) })
    fs.appendFileSync(log, lines.map((l) => l + '\n').join(''))
    await vi.advanceTimersByTimeAsync(5000)
    return source
  })
const typed = minecraft('[13:25:23] [Render thread/INFO]: [CHAT] <Sam> Ivy_1 was slain by Sam', '[13:25:23] [Render thread/INFO]: [Not Secure] [CHAT] <Sam> Ivy_1 has made the advancement [Free the End]')

// WE'RE ALL IN! Text as Windows' recogniser reads it from the window.

const VS = { header: ['sunflower9k vs Pip', '3 - Jumping Through Hoops - 0'] }
const WON = { winner: ['WINNER', 'Pip'] }
const FFA = { header: ['Free For All!', 'Hot Potato'] }

/** One frame a second, as `[frame, seconds]`. */
const watched = (...scene: [object, number][]) => async () => {
  const found: Found[] = []
  const match = createMatch({ emit: (f: Found) => found.push(f), me: () => 'sunflower9k' })
  let now = 0
  for (const [frame, seconds] of scene) for (let i = 0; i < seconds; i++) match.feed(frame, (now += 1000))
  return found
}

export const EXAMPLES: Record<string, Record<string, Example>> = {
  'were-all-in': {
    'ffa-win': {
      happens: { 'a name on the winner screen of a free-for-all': watched([FFA, 10], [WON, 3], [{}, 20]) },
      not: {
        'the winner of a 1v1': watched([VS, 10], [WON, 3], [{}, 20]),
        'the loser screen': watched([FFA, 10], [{ winner: ['LOSER'] }, 3], [{}, 20]),
      },
    },
    'duel-loss': {
      happens: { 'the other player is on the last winner screen': watched([VS, 10], [WON, 3], [{}, 20]) },
      not: {
        'a round won, with the minigame still going': watched([VS, 10], [WON, 3], [VS, 30]),
        'a winner screen with no minigame before it': watched([WON, 3], [{}, 20]),
      },
    },
  },
  sts2: {
    death: {
      happens: {
        'falling in a fight': spire({ lines: [fight('X_WEAK'), died(ME)] }),
        'the last to fall, who gets no line of their own': spire({ lines: [fight('X_WEAK'), died(MATE), lost('X_WEAK')] }),
      },
      not: {
        'the teammate, whose own computer says so': spire({ lines: [died(MATE)] }),
        'giving up a run': spire({ lines: ['[INFO] Abandoning an in-progress run (player-initiated)', lost('X_WEAK')] }),
        'throwing an old run away from the menu': spire({ lines: ['[INFO] Abandoning run from main menu', lost('X_WEAK'), SAVED] }),
      },
    },
    'big-hit': {
      happens: { 'losing 20 at once': spire({ lines: [fight('X_WEAK')], hp: [70, 50] }) },
      not: {
        'losing 19': spire({ lines: [fight('X_WEAK')], hp: [70, 51] }),
        'losing 20 over two turns': spire({ lines: [fight('X_WEAK')], hp: [70, 60, 50] }),
      },
    },
    flawless: {
      happens: {
        'no damage in the fight just won': spire({ saved: save({ damage: 0 }), lines: [fight('X_WEAK'), won('X_WEAK')] }),
        'both of us': spire({ saved: save({ damage: 0 }, { damage: 0 }), lines: [fight('X_WEAK'), won('X_WEAK')] }),
      },
      not: {
        'one damage': spire({ saved: save({ damage: 1 }, { damage: 1 }), lines: [fight('X_WEAK'), won('X_WEAK')] }),
        'a save from some other time': spire({ saved: save({ damage: 0 }), savedAgo: 3_600_000, lines: [fight('X_WEAK'), won('X_WEAK')] }),
      },
    },
    potion: {
      happens: { 'drinking one': spire({ lines: [potion(ME)] }), 'two in one room': spire({ lines: [potion(ME), potion(ME)] }) },
      not: { 'the teammate, whose own computer says so': spire({ lines: [potion(MATE)] }) },
    },
    'rest-heal': {
      happens: { 'healing': spire({ lines: [rest(ME, 'HEAL')] }) },
      not: { 'upgrading instead': spire({ lines: [rest(ME, 'SMITH')] }), 'the teammate healing': spire({ lines: [rest(MATE, 'HEAL')] }) },
    },
    'rps-loss': {
      happens: { 'the other player ends up with it': spire({ saved: save({}, { relics: ['RELIC.LANTERN'] }), lines: [pick(ME, 0), LANTERN, pick(MATE, 0)] }) },
      not: { 'wanting different relics': spire({ saved: save({}, { relics: ['RELIC.LANTERN'] }), lines: [pick(ME, 1), LANTERN, pick(MATE, 0)] }) },
    },
    outvoted: {
      happens: { 'the map goes the other way': spire({ lines: [vote(ME, 5, 2), vote(MATE, 4, 2), move(4, 2)] }) },
      not: {
        'agreeing after changing my mind': spire({ lines: [vote(ME, 5, 2), vote(MATE, 4, 2), vote(ME, 4, 2), move(4, 2)] }),
        'winning the split': spire({ lines: [vote(ME, 5, 2), vote(MATE, 4, 2), move(5, 2)] }),
        'a vote left over from a solo run': spire({ lines: [vote('1', 5, 1), COOP, vote(ME, 4, 1), vote(MATE, 4, 1), move(4, 1)] }),
      },
    },
    curse: {
      happens: { 'a curse in the deck': spire({ saved: save({ deck: ['CARD.INJURY'] }) }) },
      not: { "an ordinary card, and the one every hard run starts with": spire({ saved: save({ deck: ['CARD.STRIKE', 'CARD.ASCENDERS_BANE'] }) }) },
    },
    'elite-down': {
      happens: { 'beating one': spire({ lines: [fight('EEL_ELITE'), won('EEL_ELITE')] }) },
      not: { 'an ordinary fight': spire({ lines: [fight('X_WEAK'), won('X_WEAK')] }), 'losing to one': spire({ lines: [fight('EEL_ELITE'), lost('EEL_ELITE')] }) },
    },
    'boss-down': {
      happens: { 'beating one': spire({ lines: [fight('GIANT_BOSS'), won('GIANT_BOSS')] }) },
      not: { 'an elite': spire({ lines: [fight('EEL_ELITE'), won('EEL_ELITE')] }), 'losing to one': spire({ lines: [fight('GIANT_BOSS'), lost('GIANT_BOSS')] }) },
    },
    'run-end': {
      happens: { 'the run is lost': spire({ lines: [lost('X_WEAK'), SAVED] }) },
      not: { 'throwing an old run away from the menu': spire({ lines: ['[INFO] Abandoning run from main menu', lost('X_WEAK'), SAVED] }) },
    },
  },
  minecraft: {
    death: {
      happens: { 'with the server add-on': minecraft(chat('Ivy_1 drowned'), chat('[Winecraft] Ivy_1 died outside the Nether')), 'without it': minecraft(chat('Ivy_1 was slain by Zombie')) },
      not: { 'someone else': minecraft(chat('Sam drowned')), 'a player typing it': typed, 'in the Nether, which has its own rule': minecraft(chat('Ivy_1 drowned'), chat('[Winecraft] Ivy_1 died in the Nether')) },
    },
    'nether-death': {
      happens: { 'in the Nether': minecraft(chat('Ivy_1 went up in flames'), chat('[Winecraft] Ivy_1 died in the Nether')) },
      not: { 'outside it': minecraft(chat('Ivy_1 went up in flames'), chat('[Winecraft] Ivy_1 died outside the Nether')) },
    },
    murder: {
      happens: { 'by hand': minecraft(chat('Sam was slain by Ivy_1')), 'with a named weapon': minecraft(chat('Sam was smashed by Ivy_1 with [Mace]')) },
      not: { 'being the victim': minecraft(chat('Ivy_1 was slain by Sam')), 'them dying while running from me': minecraft(chat('Sam tried to swim in lava to escape Ivy_1')), 'a player typing it': typed },
    },
    'first-advancement': {
      happens: { 'getting one': minecraft(chat('Ivy_1 has made the advancement [Stone Age]')) },
      not: { 'after someone else': minecraft(chat('Sam has made the advancement [Stone Age]'), chat('Ivy_1 has made the advancement [Stone Age]')), 'a player typing it': typed },
    },
    'dragon-down': {
      happens: { 'the achievement for it': minecraft(chat('Ivy_1 has made the advancement [Free the End]')) },
      not: { 'only reaching the End': minecraft(chat('Ivy_1 has made the advancement [The End?]')), 'a player typing it': typed },
    },
  },
}
