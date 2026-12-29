import { describe, expect, it } from 'vitest'
import { CLIP_US, clipStart, trim, type Piece } from '../../src/clips/buffer'
import { cardBoxes, drinksLabel, noteSips, sipsAt, type Tally } from '../../src/clips/cards'

/** A picture every half second for `seconds`, with a key frame each whole second. */
const recorded = (seconds: number): Piece[] => Array.from({ length: seconds * 2 }, (_, i) => ({ t: i * 500_000, key: i % 2 === 0 }))
const s = 1_000_000

describe('clip buffer', () => {
  it('starts a clip on a key frame at least 30 seconds back', () => {
    expect(clipStart(recorded(40), 39.7 * s)).toBe(9 * s)
  })

  it('takes everything when there is less than 30 seconds', () => {
    expect(clipStart(recorded(10), 9.7 * s)).toBe(0)
  })

  it('has no clip before the first key frame', () => {
    expect(clipStart([{ t: 0, key: false }], s)).toBeNull()
  })

  it('forgets what is too old, keeping enough for a whole clip', () => {
    const pieces = recorded(100)
    trim(pieces, 99.5 * s)
    expect(pieces.length).toBeLessThan(70)
    expect(99.5 * s - pieces[0].t).toBeGreaterThan(CLIP_US)
  })
})

describe('camera cards on a clip', () => {
  it('stacks them down the left side, inside the picture and apart', () => {
    for (const count of [1, 2, 4, 8, 12]) {
      const boxes = cardBoxes(1728, 1080, count)
      expect(boxes).toHaveLength(count)
      for (const [i, b] of boxes.entries()) {
        expect(b.x).toBeGreaterThan(0)
        expect(b.x + b.w).toBeLessThan(1728 * 0.2)
        expect(b.y).toBeGreaterThanOrEqual(0)
        expect(b.y + b.h).toBeLessThanOrEqual(1080)
        if (i) expect(b.y).toBeGreaterThan(boxes[i - 1].y + boxes[i - 1].h)
      }
    }
  })

  it('says how many drinks each had at that moment', () => {
    const history: Tally[] = []
    noteSips(history, 1000, { a: 0 })
    noteSips(history, 2000, { a: 0 })
    noteSips(history, 5000, { a: 30 })
    expect(history).toHaveLength(2)
    expect(sipsAt(history, 4999, 'a')).toBe(0)
    expect(sipsAt(history, 5000, 'a')).toBe(30)
    expect(sipsAt(history, 0, 'a')).toBe(0)
    expect(sipsAt(history, 5000, 'nobody')).toBe(0)
    expect([drinksLabel(0), drinksLabel(20), drinksLabel(30)]).toEqual(['0 drinks', '1 drink', '1.5 drinks'])
  })

  it('remembers the counts a clip started with, however long ago they changed', () => {
    const history: Tally[] = []
    noteSips(history, 0, { a: 20 })
    noteSips(history, 500_000, { a: 40 })
    expect(sipsAt(history, 480_000, 'a')).toBe(20)
  })
})
