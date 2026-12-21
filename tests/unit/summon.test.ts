import { describe, expect, it } from 'vitest'
// @ts-expect-error plain CommonJS used by the Electron main process
import { createSummoner } from '../../desktop/summon.cjs'

const panel = [{ x: 1000, y: 20, width: 300, height: 200 }]

/** Feeds cursor positions 30 ms apart and returns the last answer. */
function drive(s: any, points: [number, number][], from = 0) {
  let state = { awake: false, accept: false }
  points.forEach(([x, y], i) => (state = s.step({ x, y }, from + i * 30, panel)))
  return state
}
const wiggle: [number, number][] = [1100, 1150, 1200, 1150, 1100, 1150, 1200, 1150, 1100].map((x) => [x, 100])

describe('wiggle to wake', () => {
  it('wakes on a wiggle over the panel', () => {
    expect(drive(createSummoner(), wiggle)).toEqual({ awake: true, accept: true })
  })

  it('ignores ordinary movement, slow sweeps and wiggles elsewhere', () => {
    expect(drive(createSummoner(), [1000, 1060, 1120, 1180, 1240].map((x) => [x, 100])).awake).toBe(false)
    expect(drive(createSummoner(), wiggle.map(([x]) => [x - 800, 600])).awake).toBe(false)
    const s = createSummoner()
    let state: any
    wiggle.forEach(([x, y], i) => (state = s.step({ x, y }, i * 500, panel)))
    expect(state.awake).toBe(false)
  })

  it('lets clicks through beside the panel, then sleeps after moving away', () => {
    const s = createSummoner()
    drive(s, wiggle)
    expect(s.step({ x: 500, y: 500 }, 1000, panel)).toEqual({ awake: true, accept: false })
    expect(s.step({ x: 510, y: 500 }, 2300, panel).awake).toBe(false)
  })

  it('stays awake if you come straight back, and sleeps when left idle', () => {
    const s = createSummoner()
    drive(s, wiggle)
    s.step({ x: 500, y: 500 }, 1000, panel)
    expect(s.step({ x: 1100, y: 100 }, 1600, panel).accept).toBe(true)
    expect(s.step({ x: 1100, y: 100 }, 9000, panel).awake).toBe(true)
    expect(s.step({ x: 1100, y: 100 }, 9700, panel).awake).toBe(false)
  })
})
