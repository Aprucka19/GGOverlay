import { describe, expect, it } from 'vitest'
import { BAR_HEIGHT, gameArea, moved, place, placement, reset, spotAt, toolbarTop } from '../../src/overlay/layout'

const own = { corner: 'tr' as const, offsetX: 16, offsetY: 16, width: 300, height: 0, compact: false, layouts: {} }
/** A notched MacBook: the window starts under the notch and the game is letterboxed below that. */
const mac = { display: { x: 0, y: 0, width: 2056, height: 1290 }, view: { width: 2056, height: 1250 } }
const wide = { display: { x: 0, y: 0, width: 1920, height: 1080 }, view: { width: 1920, height: 1040 } }

describe('overlay layouts', () => {
  it('rests as a wide strip inside the empty band above a letterboxed game', () => {
    const spot = placement(own, 'sts2', mac.display, mac.view)
    const area = gameArea(mac.display, 16 / 9)
    const at = place(spot.bar!, area, { width: spot.barWidth, height: BAR_HEIGHT }, mac.view)
    expect(at.left).toBe(1028)
    expect(at.top).toBeGreaterThanOrEqual(0)
    expect(at.top + BAR_HEIGHT).toBeLessThanOrEqual(area.y)
    expect(spot.barWidth).toBeGreaterThan(8 * BAR_HEIGHT)
  })

  it('uses an empty stretch of the game top bar when there is no band', () => {
    const spot = placement(own, 'sts2', wide.display, wide.view)
    const area = gameArea(wide.display, 16 / 9)
    const at = place(spot.bar!, area, { width: spot.barWidth, height: BAR_HEIGHT }, wide.view)
    // Right of the potions and floor counter, left of the map button.
    expect(at.left - spot.barWidth / 2).toBeGreaterThan(0.47 * 1920)
    expect(at.left + spot.barWidth / 2).toBeLessThan(0.87 * 1920)
    expect(at.top).toBeLessThan(0.02 * 1080)
  })

  it('leaves manual rulesets on the player’s own corner panel', () => {
    expect(placement(own, undefined, mac.display, mac.view)).toMatchObject({ corner: 'tr', width: 300, bar: null, videos: null })
    expect(placement(own, 'not-yet', mac.display, mac.view).bar).toBeNull()
  })

  it('remembers each game apart from the manual set, and resets one at a time', () => {
    let layouts = moved({}, 'sts2', { videos: { x: 0.2, y: 0.3 } }).layouts!
    layouts = moved(layouts, undefined, { videos: { x: 0.9, y: 0.9 } }).layouts!
    expect(placement({ ...own, layouts }, 'sts2', mac.display, mac.view).videos).toEqual({ x: 0.2, y: 0.3 })
    expect(placement({ ...own, layouts }, undefined, mac.display, mac.view).videos).toEqual({ x: 0.9, y: 0.9 })
    expect(moved(layouts, undefined, { offsetX: 40 })).toEqual({ offsetX: 40 })
    expect(Object.keys(reset(layouts, 'sts2', own).layouts)).toEqual(['manual'])
    expect(reset(layouts, undefined, own)).toMatchObject({ offsetX: 16, width: 300 })
  })

  it('lets a dragged piece go up into the band, but not off the screen', () => {
    const area = gameArea(mac.display, 16 / 9)
    expect(spotAt(1028, 0, area).y).toBeLessThan(0)
    expect(spotAt(-50, -900, area)).toEqual({ x: 0, y: -area.y / area.height })
  })
})

describe('arrange toolbar', () => {
  const bar = { x: 582, y: 719, width: 756, height: 62 }

  it('stays put while it covers nothing', () => {
    expect(toolbarTop(bar, [{ x: 0, y: 0, width: 300, height: 300 }], 1160)).toBe(719)
  })

  it('moves off a box dropped under it', () => {
    const cams = { x: 639, y: 714, width: 242, height: 234 }
    const top = toolbarTop(bar, [cams], 1160)
    expect(top + bar.height <= cams.y || top >= cams.y + cams.height).toBe(true)
  })

  it('covers as little as it can when there is no clear height', () => {
    const tall = { x: 0, y: 0, width: 1920, height: 1160 }
    const extra = { x: 582, y: 700, width: 756, height: 100 }
    expect(toolbarTop(bar, [tall, extra], 1160)).not.toBe(719)
  })
})
