/**
 * Whole evenings of Winecraft: one server's chat, written to every player's own log as the game does,
 * read by every player's own detector, and played by the real rules. What each player should owe is
 * worked out separately, straight from the rulebook, and has to match to the sip.
 */
import { createRequire } from 'node:module'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import zlib from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import winecraft from '../../rulesets/winecraft.json'
import { apply, newGame, upsertPlayer } from '../../src/core/engine'
import { sanitizeRuleset } from '../../src/core/rulesets'
import type { GameState } from '../../src/core/types'
import { toActions, type Detection } from '../../src/detect/autofire'

const { createMinecraftSource } = createRequire(import.meta.url)('../../desktop/detect/minecraft.cjs')
const NAMES = ['Ivy_1', 'Sam', 'Kit_', '__Dot']
const rules = sanitizeRuleset(winecraft)
const stamp = '[21:25:23] [Render thread/INFO]: '
const chat = (text: string) => `${stamp}[System] [CHAT] ${text}`

function dice(seed: number) {
  const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647
  return { below: (n: number) => Math.floor(next() * n), chance: (p: number) => next() < p, pick: <T>(l: readonly T[]) => l[Math.floor(next() * l.length)] }
}

describe('an evening on the server', () => {
  let root: string
  beforeEach(() => {
    vi.useFakeTimers()
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mc-night-'))
  })
  afterEach(() => {
    vi.useRealTimers()
    fs.rmSync(root, { recursive: true })
  })

  it('charges exactly what the rulebook says, to the right player, on every computer', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const d = dice(seed * 7919)
      const addon = d.chance(0.8)
      let state: GameState = newGame(rules, Date.now())
      const dirs = NAMES.map((name) => path.join(root, `${seed}`, name))
      const logs = dirs.map((dir) => path.join(dir, 'logs', 'latest.log'))
      const everyone = (...texts: string[]) => logs.forEach((log) => fs.appendFileSync(log, texts.map((t) => chat(t) + '\n').join('')))
      const watch = (i: number) =>
        createMinecraftSource({
          dirs: [dirs[i]],
          emit: (e: Omit<Detection, 'game'>) => {
            for (const a of toActions({ game: 'minecraft', ...e }, state, NAMES[i])) state = apply(state, NAMES[i], a, Date.now())
          },
        })
      NAMES.forEach((name, i) => {
        fs.mkdirSync(path.dirname(logs[i]), { recursive: true })
        fs.writeFileSync(logs[i], `${stamp}Setting user: ${name}\n${stamp}Connecting to example.org, 25565\n`)
        state = upsertPlayer(state, name, name, 1)
        state = apply(state, name, { type: 'link', link: { game: 'minecraft', state: 'connected', screen: false, mates: false, name } }, 0)
      })
      const sources = NAMES.map((_, i) => watch(i))

      const owed: Record<string, number> = Object.fromEntries(NAMES.map((n) => [n, 0]))
      const had = new Set<string>()
      let restarts = 0
      for (let step = 0; step < 40; step++) {
        const who = d.pick(NAMES)
        const other = d.pick(NAMES.filter((n) => n !== who))
        const nether = d.chance(0.4)
        const die = (how: string) => everyone(`${who} ${how}`, ...(addon ? [`[Winecraft] ${who} died ${nether ? 'in' : 'outside'} the Nether`] : []))
        const kind = d.below(8)
        if (kind <= 1) {
          die(d.pick(['drowned', 'was slain by Zombie', 'fell from a high place', 'tried to swim in lava', `tried to swim in lava to escape ${other}`, 'was blown up by Creeper']))
          owed[who] += addon && nether ? 10 : 20
        } else if (kind === 2) {
          die(d.pick([`was slain by ${other}`, `was shot by ${other} using [Bow]`, `was impaled by ${other} with [Trident]`, `was doomed to fall by ${other}`]))
          owed[other] += 20
        } else if (kind <= 4) {
          // Two can get the same one in the same moment: the chat says who was first.
          const title = d.pick(['Stone Age', 'Suit Up', "Isn't It Iron Pick", 'We Need to Go Deeper', 'Diamonds!'])
          everyone(`${who} has made the advancement [${title}]`, ...(d.chance(0.3) ? [`${other} has made the advancement [${title}]`] : []))
          if (!had.has(title)) for (const n of NAMES) if (n !== who) owed[n] += 1
          had.add(title)
        } else if (kind === 5) {
          // Talk is only talk.
          logs.forEach((log) => fs.appendFileSync(log, `${stamp}[CHAT] <${who}> ${other} was slain by ${who}\n${stamp}[Not Secure] [CHAT] <${who}> ${who} drowned\n`))
        } else if (kind === 6) {
          // Midnight on one computer.
          const i = d.below(NAMES.length)
          fs.writeFileSync(path.join(dirs[i], 'logs', `2026-12-28-${step + 1}.log.gz`), zlib.gzipSync(fs.readFileSync(logs[i])))
          fs.utimesSync(path.join(dirs[i], 'logs', `2026-12-28-${step + 1}.log.gz`), step, step)
          fs.rmSync(logs[i])
          fs.writeFileSync(logs[i], chat('A new day') + '\n')
        } else {
          // GGOverlay restarted on one computer, between events.
          const i = d.below(NAMES.length)
          sources[i].close()
          vi.advanceTimersByTime(10)
          sources[i] = watch(i)
          restarts++
        }
        vi.advanceTimersByTime(d.pick([2000, 2000, 12_000]))
      }
      sources.forEach((s) => s.close())
      expect({ seed, restarts, ...Object.fromEntries(state.players.map((p) => [p.name, p.sips])) }).toEqual({ seed, restarts, ...owed })
    }
  }, 20_000)
})
