/**
 * WE'RE ALL IN! is followed by reading its window. The text below is what Windows' recogniser made of real
 * frames (slips included), with made-up player names.
 */
import { createRequire } from 'node:module'
import { describe, expect, it } from 'vitest'
import { apply, newGame, upsertPlayer } from '../../src/core/engine'
import { sanitizeRuleset } from '../../src/core/rulesets'
import { toActions } from '../../src/detect/autofire'

const require = createRequire(import.meta.url)
const { createMatch, readHeader, sameSize } = require('../../desktop/detect/were-all-in.cjs')

interface Frame { header?: string[]; winner?: string[]; round?: string[] }
const playing: Frame = { header: ['sunflower9k vs Pip', '3 - Jumping Through Hoops - 0'], round: ['8/10'] }
const swapped: Frame = { header: ['Pip vs sunflower9k', '0 - Aim Trainer - 64'], round: ['10/20'] }
const winnerMe: Frame = { header: [], winner: ['WYNNER', '—sunflouer9kr'], round: ['8/10'] }
const winnerThem: Frame = { winner: ['WINNER', 'Pip'] }
const nothing: Frame = {}

/** One frame a second: `[frame, how many seconds]`. */
function play(me: string, ...scene: [Frame, number][]) {
  const found: any[] = []
  const match = createMatch({ emit: (f: any) => found.push(f), me: () => me })
  let now = 0
  for (const [frame, seconds] of scene) for (let i = 0; i < seconds; i++) match.feed(frame, (now += 1000))
  return found
}

describe('a 1v1 is over', () => {
  it('charges the loser once, after the header has stayed away', () => {
    expect(play('sunflower9k', [playing, 20], [winnerMe, 3], [nothing, 30])).toEqual([{ type: 'duel-loss', who: 'mate', player: 'Pip', at: '8:jumping-through-hoops' }])
  })
  it('says so when the loser is this player, whichever side of the header they are on', () => {
    expect(play('sunflower9k', [swapped, 20], [winnerThem, 3], [nothing, 30])).toEqual([{ type: 'duel-loss', who: 'me', player: 'sunflower9k', at: '10:aim-trainer' }])
  })
  it('names the loser to a computer that was only watching', () => {
    expect(play('someoneelse', [playing, 5], [winnerMe, 3], [nothing, 20])).toMatchObject([{ who: 'other', player: 'Pip' }])
  })
  it('takes the last winner of a first-to-three, not the earlier rounds', () => {
    const found = play('sunflower9k', [playing, 5], [winnerMe, 3], [playing, 8], [winnerThem, 3], [playing, 8], [winnerThem, 4], [nothing, 30])
    expect(found).toMatchObject([{ player: 'sunflower9k' }])
  })
  it('keeps the winner when the whole night ends on a standings screen', () => {
    expect(play('sunflower9k', [swapped, 9], [winnerThem, 2], [nothing, 8], [{ header: ['Standings'] }, 20])).toHaveLength(1)
  })
})

describe('what must not count', () => {
  const none = (...scene: [Frame, number][]) => expect(play('sunflower9k', ...scene)).toEqual([])
  it('a winner screen with no 1v1 before it (free-for-all, or watching started late)', () => none([winnerThem, 3], [nothing, 30]))
  it('a round won, with the minigame still going', () => none([playing, 5], [winnerThem, 3], [playing, 30]))
  it('a winner who is neither name, such as a team', () => none([playing, 5], [{ winner: ['WINNER', 'Yellow Team'] }, 3], [nothing, 30]))
  it('a team header', () => none([{ header: ['Yellow Team vs Red Team', '1 - Soccer - 0'] }, 5], [{ winner: ['WINNER', 'Red Team'] }, 3], [nothing, 30]))
  it('a winner screen long after the minigame, such as the night’s winner', () => none([playing, 5], [nothing, 60], [winnerThem, 3], [nothing, 30]))
  it('the betting screen and the WIN banner', () => none([playing, 5], [{ winner: ['96', 'On Win'], header: ['WIN WIN WIN'] }, 5], [nothing, 30]))
  it('a minigame nobody won', () => none([playing, 40], [nothing, 30]))
})

describe('at the table', () => {
  const ruleset = sanitizeRuleset({ name: 'r', game: 'were-all-in', rules: [{ id: 'loss', type: 'one', trigger: 'Loses a 1v1', event: 'duel-loss', sips: 2 }] })
  const table = (...ids: string[]) => ids.reduce((s, id) => upsertPlayer(s, id, id, 1), newGame(ruleset, 0))
  const found = { game: 'were-all-in', type: 'duel-loss', at: '8:hoops' }
  const owed = (ids: string[], me: string, extra: object) => {
    const state = table(...ids)
    return toActions({ ...found, ...extra } as any, state, me).reduce((g, a) => apply(g, me, a, 1000), state).players.filter((p) => p.sips).map((p) => p.id)
  }

  it('finds the loser by their name in the game or at the table', () => {
    expect(owed(['ann', 'Pip', 'cat'], 'ann', { who: 'other', player: 'pip' })).toEqual(['Pip'])
  })
  it('takes the only other player when the names do not match and this player won', () => {
    expect(owed(['ann', 'ben'], 'ann', { who: 'mate', player: 'Pip' })).toEqual(['ben'])
  })
  it('does not guess between others', () => {
    expect(owed(['ann', 'ben', 'cat'], 'ann', { who: 'mate', player: 'Pip' })).toEqual([])
    expect(owed(['ann', 'ben'], 'ann', { who: 'other', player: 'Pip' })).toEqual([])
  })
})

describe('slips seen in the recording', () => {
  it('does not take a garbled copy of the names for the title', () => {
    expect(readHeader(['sunflower9k vs Pip', 'sunflower V VS', '3 - Jumping Through Hoops - 0']).title).toBe('Jumping Through Hoops')
    expect(readHeader(['sunflower V VS', 'sunflower9k vs Pip', 'Sniper Battle']).title).toBe('Sniper Battle')
  })
  it('leaves out a name tag floating behind the winner screen', () => {
    const words = [{ t: 'WINNER', l: 0, h: 90 }, { t: 'al', l: 1, h: 18 }, { t: 'sunflower9k', l: 2, h: 104 }]
    expect(sameSize(words).map((w: any) => w.t)).toEqual(['WINNER', 'sunflower9k'])
  })
})
