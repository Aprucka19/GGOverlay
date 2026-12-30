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

describe('a free-for-all', () => {
  const ffa: Frame = { header: ['Free For All!', 'Hot Potato'], round: ['7/20'] }
  const won = (name: string, ...more: string[]): Frame => ({ winner: ['WINNER', name, ...more] })
  const run = (roster: string[], ...scene: [Frame, number][]) => {
    const found: any[] = []
    const match = createMatch({ emit: (f: any) => found.push(f), me: () => 'sunflower9k', roster: () => roster })
    let now = 0
    for (const [frame, seconds] of scene) for (let i = 0; i < seconds; i++) match.feed(frame, (now += 1000))
    return found
  }

  it('counts the winner once, by their name in the game', () => {
    expect(run(['sunflower9k', 'Pumpkin'], [ffa, 20], [won('Punpkin'), 3], [nothing, 30])).toEqual([{ type: 'ffa-win', who: 'mate', player: 'Pumpkin', at: '7:hot-potato' }])
    expect(run(['sunflower9k', 'Pumpkin'], [ffa, 20], [won('sunflouer9kr'), 3], [nothing, 30])).toMatchObject([{ who: 'me', player: 'sunflower9k' }])
  })
  it('is not fooled by the line about the bet', () => {
    expect(run(['sunflower9k', 'Pumpkin', 'Pip'], [ffa, 9], [won('Pip', 'You bet on Pumpkin!'), 3], [nothing, 20])).toMatchObject([{ who: 'other', player: 'Pip' }])
  })
  it('does not call a third player “the teammate”', () => {
    expect(run(['sunflower9k', 'Pumpkin', 'Pip'], [ffa, 9], [won('Pumpkin'), 3], [nothing, 20])).toMatchObject([{ who: 'other' }])
  })
  it('ignores the LOSER screen, a round won with play going on, and a team', () => {
    expect(run(['sunflower9k'], [ffa, 9], [{ winner: ['LOSER'] }, 3], [nothing, 30])).toEqual([])
    expect(run(['sunflower9k'], [ffa, 9], [won('Pip'), 3], [ffa, 30])).toEqual([])
    expect(run(['sunflower9k'], [ffa, 9], [won('Orange Team'), 3], [nothing, 30])).toEqual([])
  })
})

describe('the WINNER banner, misread', () => {
  it.each(['WNNER', 'wrNNEk', 'MNNER', 'WYNNER', 'wfNNER'])('still counts as %s', (banner) => {
    expect(play('sunflower9k', [playing, 9], [{ winner: [banner, 'sunflower9k'] }, 3], [nothing, 30])).toHaveLength(1)
  })
  it('is not the betting screen', () => {
    expect(play('sunflower9k', [playing, 9], [{ winner: ['On Win', 'On Loss', 'Pip'] }, 3], [nothing, 30])).toEqual([])
  })
})

describe('the two teams at the top', () => {
  it('are read from pieces, as the game’s header comes out', () => {
    expect(readHeader(['vs.—Cyan Team', 'Soccer', 'vseCyan Team', 'Soccer', 'Red Team véan Team Sdceer'])).toMatchObject({ kind: 'team', names: ['red', 'cyan'], title: 'Soccer' })
    expect(readHeader(['Blue Team vs Orange Team', 'Golf'])).toMatchObject({ kind: 'team', names: ['blue', 'orange'], title: 'Golf' })
  })
  it('are not read from a screen that names one team', () => {
    expect(readHeader(['You are on the Red Team!'])).toBeNull()
    expect(readHeader(['Red Team', 'Deliver tokens'])).toBeNull()
  })
})

describe('a team minigame', () => {
  const roster = ['sunflower9k', 'Pip', 'Pumpkin', 'Moss', 'Bramble']
  const at = (t: string, x: number, y: number) => ({ t, x, y })
  const box = (t: string, x: number, y: number) => ({ t, x, y, boxed: true })
  const header: Frame = { header: ['Red Team vs Cyan Team', 'Soccer'], round: ['7/20'] }
  const won = (team: string): Frame => ({ winner: ['WINNER', team] })
  /** The line-up screen once it has stopped spinning: left of VS is the left team of the header. */
  const lineUp = { screen: [box('sunflower9k', 0.3, 0.37), box('Pip', 0.3, 0.62), box('Pumpkin', 0.68, 0.37), box('Moss', 0.68, 0.62)] }
  const betting = (team: string, mine: string, ...names: string[]) => ({
    screen: [at('On Win', 0.5, 0.45), ...(mine ? [at(`You are on the ${mine} Team!`, 0.5, 0.22)] : []), at(`${team} Team`, 0.5, 0.93), ...names.map((n, i) => at(n, 0.1, 0.28 + i * 0.05))],
  })
  /** Each reading of a spinning box shows another name in it. */
  const spinning: [object, number][] = ['Pip', 'Pumpkin', 'Moss'].map((name, i) => [{ screen: [box(name, 0.3, 0.37), box(['Moss', 'Pip', 'Pumpkin'][i], 0.68, 0.37)] }, 1])
  const run = (...scene: [object, number][]) => {
    const found: any[] = []
    const match = createMatch({ emit: (f: any) => found.push(f), me: () => 'sunflower9k', roster: () => roster })
    let now = 0
    for (const [frame, seconds] of scene) for (let i = 0; i < seconds; i++) match.feed(frame, (now += 1000))
    return found.map((f) => `${f.who}:${f.player}`).sort()
  }

  it('charges everyone the line-up put on the losing side, and nobody sitting out', () => {
    expect(run([lineUp, 2], [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k', 'other:Pip'])
    expect(run([lineUp, 2], [header, 20], [won('Red Team'), 3], [nothing, 30])).toEqual(['other:Moss', 'other:Pumpkin'])
  })
  it('turns the line-up round when the betting screen shows the left of VS is the right team', () => {
    expect(run([betting('Cyan', '', 'sunflower9k', 'Pip'), 3], [lineUp, 2], [header, 20], [won('Red Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k', 'other:Pip'])
  })
  it('takes a team from the betting screen', () => {
    expect(run([betting('Cyan', '', 'Pumpkin', 'Moss'), 5], [header, 20], [won('Red Team'), 3], [nothing, 30])).toEqual(['other:Moss', 'other:Pumpkin'])
  })
  it('knows this player’s own side from the betting screen', () => {
    expect(run([betting('Red', 'Red', 'sunflower9k'), 5], [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k'])
    expect(run([betting('Red', 'Red', 'sunflower9k'), 5], [header, 20], [won('Red Team'), 3], [nothing, 30])).toEqual([])
  })
  it('charges nobody it cannot place: a spectator, or a line-up still spinning', () => {
    expect(run(...spinning, [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual([])
    // Names floating over players in the world are not boxed, so they are nobody's line-up.
    const tags = { screen: [at('Pip', 0.3, 0.3), at('Moss', 0.68, 0.3)] }
    expect(run([tags, 4], [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual([])
    expect(run([header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual([])
  })
  it('does not carry one minigame’s teams into the next', () => {
    expect(run([lineUp, 2], [header, 9], [won('Cyan Team'), 3], [nothing, 30], [header, 9], [won('Cyan Team'), 3], [nothing, 30])).toHaveLength(2)
  })
  it('knows names through the slips boxed names are really read with', () => {
    const real: Frame & { screen: object[] } = { screen: [box('Pumkittg', 0.32, 0.39), box('traubeUa', 0.32, 0.69), box('Ready" 4', 0.17, 0.32), box('Fonkg', 0.69, 0.41), box('Driad', 0.69, 0.68)] }
    const found: any[] = []
    const match = createMatch({ emit: (f: any) => found.push(f), me: () => 'ReadyJP', roster: () => ['ReadyJP', 'Pumkitty', 'XEEN', 'troubella', 'Riki', 'Driad', 'Fonky'] })
    let now = 0
    for (const [frame, seconds] of [[real, 3], [header, 20], [won('Cyan Team'), 3], [nothing, 30]] as [Frame, number][])
      for (let i = 0; i < seconds; i++) match.feed(frame, (now += 1000))
    expect(found.map((f) => f.player).sort()).toEqual(['Pumkitty', 'ReadyJP', 'troubella'])
  })
  it('counts a box that was missed in the reading just before', () => {
    const without = { screen: lineUp.screen.filter((p) => p.t !== 'Pip') }
    expect(run([lineUp, 1], [without, 1], [lineUp, 1], [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k', 'other:Pip'])
  })
  it('takes a box read twice as one box, not a spinning stack', () => {
    const twice = { screen: [...lineUp.screen, box('sunflower9k <', 0.305, 0.372)] }
    expect(run([twice, 2], [header, 20], [won('Cyan Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k', 'other:Pip'])
  })
  it('counts only the last winner of a first-to-three', () => {
    expect(run([lineUp, 2], [header, 9], [won('Red Team'), 3], [header, 9], [won('Cyan Team'), 3], [nothing, 30])).toEqual(['me:sunflower9k', 'other:Pip'])
  })
})
